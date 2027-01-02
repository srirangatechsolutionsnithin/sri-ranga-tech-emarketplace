# Backup setup: automatic off-VM copy to Google Cloud Storage (or Google Drive) and restore

Nothing here puts a secret in GitHub. Backups run daily by the systemd timer; you restore with one command.

## Which Google option?

| | Google Cloud Storage bucket (**recommended**) | Google Drive |
|---|---|---|
| Login on the VM | none: the VM's own service account is used (no key file) | an OAuth token saved on the VM (`rclone.conf`) |
| Private by default | yes, with "uniform access" and "public access prevention" | yes, but easy to share by mistake |
| Retention | bucket lifecycle rule deletes old copies | manual |
| Cost | cents per month for this size | free quota of the account |

Use a **new private bucket dedicated to backups** (not the assets bucket). Drive works identically through rclone, with the caveats above.

## 1. One-time setup (about 20 minutes)

### 1a. Encryption key (on your laptop, not the VM)

```bash
gpg --full-generate-key
gpg --export --armor you@example.com > backup-public.asc
gpg --export-secret-keys --armor you@example.com > backup-PRIVATE.asc   # keep offline, two copies
```
Lose the private key and encrypted backups can never be restored. Copy only `backup-public.asc` to the VM:

```bash
sudo apt-get install -y gnupg rclone
sudo gpg --import backup-public.asc
```

### 1b. Google Cloud Storage (recommended)

Run from Cloud Shell or any machine with `gcloud` (you run these; the installer never changes Google Cloud):

```bash
PROJECT=<your-project>  REGION=asia-south1  BUCKET=sri-ranga-emarket-backups-<unique-suffix>
gcloud storage buckets create gs://$BUCKET --project=$PROJECT --location=$REGION \
  --uniform-bucket-level-access --public-access-prevention
# delete copies older than 35 days (the VM keeps 14 days locally)
echo '{"rule":[{"action":{"type":"Delete"},"condition":{"age":35}}]}' > lifecycle.json
gcloud storage buckets update gs://$BUCKET --lifecycle-file=lifecycle.json
# let the VM's service account write and read this bucket only
SA=$(gcloud compute instances describe sri-ranga-tech-emarket-prod --zone=<zone> --format='value(serviceAccounts[0].email)')
gcloud storage buckets add-iam-policy-binding gs://$BUCKET --member=serviceAccount:$SA --role=roles/storage.objectAdmin
```
The VM also needs the access scope "Storage Read/Write" (`devstorage.read_write`). If the VM was created without it, stop the VM, change the scope in the console (Edit, Security and access), and start it again. Alternative without scopes: create a dedicated service account, but then a key file would live on the VM; prefer the scope route.

Then on the VM:

```bash
sudo rclone config create gcs "google cloud storage" env_auth true bucket_policy_only true
sudo rclone lsd gcs:                       # should not error
```
Use remote path `rclone:gcs:<BUCKET>/prod`.

### 1c. Google Drive instead (optional)

```bash
sudo rclone config       # n) new remote, name: gdrive, type: drive, scope: drive.file
                         # on a headless VM answer "n" to auto config and run `rclone authorize "drive"` on your laptop, paste the token
sudo rclone mkdir gdrive:sri-ranga-emarket-backups
```
Use remote path `rclone:gdrive:sri-ranga-emarket-backups`. The OAuth token is stored only in `/root/.config/rclone/rclone.conf` (keep it mode 600). Never commit it.

### 1d. Tell the installer

```bash
sudo nano /etc/sri-ranga-emarket/install.conf
```
```
BACKUP_REMOTE="rclone:gcs:<BUCKET>/prod"        # or rclone:gdrive:sri-ranga-emarket-backups
BACKUP_GPG_RECIPIENT="you@example.com"
BACKUP_KEEP_DAYS=14
```

### 1e. Install the timer and prove it works

```bash
cd ~/sri-ranga-tech-emarketplace && git pull
sudo bash deploy/linux/install.sh --install-backup-timer
sudo bash deploy/linux/backup.sh                 # first backup, encrypted, copied and verified
sudo bash deploy/linux/backup-check.sh           # every line should say ok
```
`backup-check.sh` writes, reads back and deletes a small test object on the destination, checks the GPG public key (and warns if the private key is on the VM), the timer, the age of the last backup, and the newest off-site backup. It exits non-zero on any failure, so you can alert on it.

## 2. Every day (automatic)

The timer runs at about 02:30: dump, data archive, encrypted environment files, checksums, copy to the bucket/Drive, verification (`rclone check`), pruning. The deploy health check fails if the last good backup is over 36 hours old. Weekly, run `backup-check.sh` (or watch for the health-check failure).

## 3. Restore

Restore never overwrites production: the database goes into an **empty** target and files go into a new side folder.

On a machine or VM that has the **private key** (`gpg --import backup-PRIVATE.asc`) and the same `install.conf` remote settings:

```bash
# newest backup from Google (downloads, verifies checksums, then restores)
sudo RESTORE_DATABASE_URL='postgres://...EMPTY database...' bash deploy/linux/restore.sh --from remote --what db
# a specific date
sudo RESTORE_DATABASE_URL='postgres://...' bash deploy/linux/restore.sh --from remote:20270102-023000 --what all
# newest backup that is still on this VM
sudo RESTORE_DATABASE_URL='postgres://...' bash deploy/linux/restore.sh --from latest --what db
```
You type `RESTORE` to confirm. With the local Postgres (`DB_MODE=local`) and no `RESTORE_DATABASE_URL`, it restores into a new database `emarket_restore_<time>` next to the live one and prints the exact switch-over commands. Files land in `<DATA_DIR>.restore-<time>`; check them, then move across.

Downloaded copies sit in `/var/backups/sri-ranga-emarket/remote-restore/` (not counted as backups, not pruned); delete them when done.

## 4. Disaster recovery (VM lost)

1. Build a new VM and run the normal install and deploy steps (`install.sh`, `deploy.sh`).
2. Import the private key, set `BACKUP_REMOTE` and the GPG recipient in `install.conf`.
3. `restore.sh --from remote --what all` into an empty database; decrypt the environment files if needed: `gpg -d secrets.tar.gz.gpg | tar -xz -C /tmp/secrets` from the downloaded folder, then copy what you need into `/etc/sri-ranga-emarket/` yourself.
4. Switch `DATABASE_URL` deliberately, start the stack, run `healthcheck.sh` and `docs/testing/PRODUCTION_CHECKS.md` section A.

## 5. Monthly drill (proves it works)

Run the restore command above into a scratch database, then `select count(*) from users;` and compare with production. Record the date.

## Do not

Do not commit keys, `rclone.conf` or `.env` files; do not make the bucket public or share the Drive folder; do not keep the GPG private key on the VM; do not run `docker compose down -v`; do not restore over the production database.
