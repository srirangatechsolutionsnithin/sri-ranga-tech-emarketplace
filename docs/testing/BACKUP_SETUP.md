# Backup setup (off-VM copy, encryption, schedule, restore drill)

The backup scripts already exist; this guide only configures them. No code change is needed and **no secret goes into GitHub**.

What a backup holds: database dump, uploaded data, environment files (`secrets.tar.gz`). Defaults: stored in `/var/backups/sri-ranga-emarket`, kept 14 days (newest 3 always kept), daily at about 02:30, health check fails if the last good backup is older than 36 h.

## 1. Check the timer

```bash
sudo bash deploy/linux/install.sh --install-backup-timer
systemctl list-timers | grep sri-ranga
sudo bash deploy/linux/backup.sh          # one manual run; must end with OK
```

## 2. Encryption key (GPG), created OFF the VM

On your own laptop (not the VM):

```bash
gpg --full-generate-key               # RSA 4096 or ed25519, no expiry or a long one
gpg --list-keys                       # note the key id or email
gpg --export --armor you@example.com > backup-public.asc
gpg --export-secret-keys --armor you@example.com > backup-PRIVATE.asc   # store offline, 2 copies
```

Keep `backup-PRIVATE.asc` in a password manager or offline drive. **If it is lost, encrypted backups cannot be restored.** Copy only `backup-public.asc` to the VM:

```bash
sudo apt-get install -y gnupg
sudo gpg --import backup-public.asc
gpg --list-keys                       # confirm the id
```

## 3. Off-VM destination (pick one)

**A. rclone (Google Drive, S3, R2, etc.)**

```bash
sudo apt-get install -y rclone
sudo rclone config                    # as root: create a remote named e.g. offsite
sudo rclone lsd offsite:              # must list without error
```
Use a dedicated folder/bucket and a credential limited to it. Config lives in root's `~/.config/rclone/`, not in the repo.

**B. rsync over SSH to another machine**

```bash
sudo ssh-keygen -t ed25519 -f /root/.ssh/backup_ed25519 -N ''
# add /root/.ssh/backup_ed25519.pub to the remote user's authorized_keys
sudo ssh -i /root/.ssh/backup_ed25519 user@host true
```
Note: the script runs `ssh -o BatchMode=yes`; add `Host` with `IdentityFile` to `/root/.ssh/config` so that key is used.

## 4. Edit the configuration

```bash
sudo nano /etc/sri-ranga-emarket/install.conf
```
Set (examples; use your own values):

```
BACKUP_KEEP_DAYS=14
BACKUP_REMOTE="rclone:offsite:sri-ranga-emarket-backups"    # or rsync:user@host:/srv/backups
BACKUP_GPG_RECIPIENT="you@example.com"
```
Then run `sudo bash deploy/linux/backup.sh`. Expected: the DB dump and `secrets.tar.gz` end in `.gpg`, and the log says "copied to ... and verified". If `BACKUP_GPG_RECIPIENT` is set but gpg is missing, the backup is deliberately discarded (fail-safe). The deploy warnings about unencrypted dumps and missing BACKUP_REMOTE disappear.

## 5. Verify

```bash
ls -la /var/backups/sri-ranga-emarket/*/        # .gpg files present
sudo bash deploy/linux/healthcheck.sh           # last backup age OK
journalctl -u sri-ranga-emarket-backup.service -n 50
```
Also open the remote (Drive/bucket/host) and confirm the newest folder is there.

## 6. Restore drill (monthly, on a scratch database)

1. Create an empty scratch Postgres database (never the live one).
2. On a machine with the private key: `gpg --import backup-PRIVATE.asc`.
3. `sudo RESTORE_DATABASE_URL='postgres://...scratch...' bash deploy/linux/restore.sh --from /path/to/backup-folder --what db`
4. Query a table (for example `select count(*) from users;`) and compare with production. Record the date in your ops notes.

A backup never restored is not proven.

## Do not

Do not commit keys, rclone config or `.env` files; do not run `docker compose down -v`; do not delete `/var/backups` by hand while a backup runs; do not lose the private key.
