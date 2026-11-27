# Deploying on Google Cloud (Compute Engine, Ubuntu 24.04)

The installer is the same as everywhere else (`README.md`); this page covers only what is specific to Google Cloud. Nothing here
is run by the scripts: you run the `gcloud` commands (or use the console), and the installer never changes Google Cloud settings.
Replace `PROJECT`, `REGION`, `ZONE`, `YOUR.IP.ADDR.ESS`. Google Cloud facts below were checked against Google's documentation on 2026-11-24;
prices and free-tier limits change, so confirm them in the console / pricing calculator before you create anything.

## Decide first: cost and region
| Fact (Google documentation) | What it means here |
|---|---|
| Free Tier: one non-preemptible `e2-micro` per month in **us-west1, us-central1 or us-east1**, 30 GB standard persistent disk, 1 GB/month egress from North America | The free machine has **1 GB RAM** and is in the US. |
| External IPv4 address: **$0.005/hour while in use** (about $3.65/month); a reserved address that is *not* attached costs $0.01/hour. The pricing page lists no Free Tier exemption | Even a "free" VM with a public IPv4 is expected to cost a few dollars a month. Check Billing after one day. Set a budget alert. |
| Outbound **port 25 is blocked**; SMTP over TLS on **587 and 465 is exempt** | The app's existing SMTP settings (587, STARTTLS) work. Never use port 25. |

Two consequences:
1. **Latency (Neon only).** If you use Neon, your database is in Singapore (`aws-ap-southeast-1`). A free-tier VM in the US adds roughly 200 ms to *every* database query, and
   pages make several. With a database on the VM itself this problem disappears. For a snappy site use a Compute Engine region near Singapore (`asia-southeast1`) or Mumbai (`asia-south1`); those are paid,
   so use a small paid machine type (e2-small, 2 GB RAM, is the smallest comfortable size) and check the price in the calculator.
2. **1 GB RAM is tight.** It works only with swap (below) and a slow first build; or build the image elsewhere and push it
   (`deploy.sh --multiplatform-push`). Prefer 2 GB.

The $300 new-customer trial credit (if your account is eligible) covers these costs for its duration; you remain responsible for charges after it ends.

## Database choice: PostgreSQL on the VM (recommended on Google Cloud) or Neon
Yes: you can run PostgreSQL on the same Compute Engine VM and skip Neon. The installer supports both; `DB_MODE` in `install.conf` selects one
(`install.sh --db-mode local`). New installs from `install.conf.example` use `local`; existing configs that already say `neon` are not changed.

| | PostgreSQL on the VM (`local`) | Neon (`neon`) |
|---|---|---|
| Query latency | Same machine: well under 1 ms | Network hop: tens of ms (same region) to ~200 ms (US VM -> Singapore) per query |
| Idle behaviour | Always on | Compute suspends after about 5 minutes idle; the next request waits for it to wake |
| Monthly cost | No separate bill (uses VM disk/RAM) | Plan or credits |
| RAM | The database container is limited to 768 MB on top of the app | None on your VM |
| Backups | **You** own them: the data lives on the VM disk | Provider keeps history (default 1 day) plus your dumps |
| Server loss | Data is lost unless an **off-VM backup** exists | Data survives the VM |
| Upgrades / patching | You (`docker pull postgres:16`; a major upgrade is dump and restore) | Provider |
| Point-in-time restore | Not provided by this installer (daily dumps only) | Built in |

So local mode removes latency and one external dependency, but you take over backups, disk space and patching. That is acceptable for a small
business if you configure `BACKUP_REMOTE` and test a restore. Size the VM for it: 2 GB RAM is the bare minimum (with swap); 4 GB is comfortable.
The 1 GB free-tier `e2-micro` is too small for the app plus a database.

How local mode is built (same least-privilege model as the Neon setup, verified against real PostgreSQL 16 with all migrations):
- The `postgres:16` container publishes **no port**; only the app containers reach it over the private Docker network. Password auth is SCRAM.
- `emarket_owner` (not a superuser) owns the database and runs migrations; `srs_emarket_app` is what the running app uses: normal reads/writes only,
  no schema changes, no deleting or editing `audit_events` / `consent_records`, no writes to `schema_migrations`.
- Passwords are generated on the server (openssl) into `/etc/sri-ranga-emarket/.env.db` (mode 600); you never type or see them. The app and migration
  files are filled in from them. Nothing is committed or printed.
- Data lives in `DB_DATA_DIR` (`/var/lib/sri-ranga-emarket-db`, uid 999, mode 700), which can be a separate attached disk.
- After every migration run the installer re-applies the app-role grants (new tables belong to the owner).

```bash
sudo bash deploy/linux/install.sh --db-mode local     # generates passwords and env files, saves DB_MODE=local
sudo nano /etc/sri-ranga-emarket/.env.production      # fill the remaining CHANGE_ME values (database values are already set)
sudo bash deploy/linux/validate.sh
sudo bash deploy/linux/deploy.sh --dry-run
sudo bash deploy/linux/deploy.sh --migrate            # starts PostgreSQL, shows pending migrations, asks you to type MIGRATE
```
Backups in local mode: `sudo bash deploy/linux/backup.sh` dumps the database from the container (plus uploads and configuration) and copies it to
`BACKUP_REMOTE`. Restore never overwrites: `sudo bash deploy/linux/restore.sh --from <backup-dir>` creates a **new** database `emarket_restore_<time>` on
the server, verifies checksums first and prints the rename steps to switch over. Also consider scheduled Compute Engine disk snapshots as an extra layer.
Moving to Neon later (or back) is a dump and restore: take a backup, restore into the new database, change `DB_MODE` and the env files, deploy.

## 1. Create the network pieces (run once)
```bash
gcloud config set project PROJECT
# A reserved address so the IP never changes (billed at the in-use rate while attached to the VM)
gcloud compute addresses create srs-emarket-ip --region=REGION
# Web traffic only to VMs carrying the tag
gcloud compute firewall-rules create srs-emarket-web --network=default --direction=INGRESS --action=ALLOW \
  --rules=tcp:80,tcp:443 --source-ranges=0.0.0.0/0 --target-tags=srs-emarket
# The default network allows SSH from the whole internet (default-allow-ssh, 0.0.0.0/0). Restrict it to your IP:
gcloud compute firewall-rules update default-allow-ssh --source-ranges=YOUR.IP.ADDR.ESS/32
```
Do not open 4000 (Node), 5432 or 6379. Better still: allow 80/443 only from Cloudflare (two ways: this firewall rule with the Cloudflare ranges as `--source-ranges`, or set `CLOUDFLARE_ONLY=1` in the config and run `install.sh --configure-ufw`, which writes one UFW rule per range; use ONE of them, and only once the DNS record is proxied) (the ranges at https://www.cloudflare.com/ips, replacing
`--source-ranges=0.0.0.0/0`), so nobody can bypass Cloudflare. Check that your current SSH session survives before you close it.
To avoid a public SSH port entirely, use Identity-Aware Proxy: allow `tcp:22` from `35.235.240.0/20` (Google's IAP range; confirm it in Google's IAP
documentation) and connect with `gcloud compute ssh srs-emarket --zone=ZONE --tunnel-through-iap`.

## 2. Create the VM
```bash
gcloud compute instances create srs-emarket --zone=ZONE --machine-type=e2-small \
  --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-size=30GB --boot-disk-type=pd-balanced --tags=srs-emarket --address=srs-emarket-ip \
  --shielded-secure-boot
```
(Confirm the image family with `gcloud compute images list --filter="name~ubuntu-2404" --no-standard-images` if the command reports it missing.
`e2-micro` is the free-tier size; use it only with the swap step. This is an x86_64/amd64 VM, so there is no ARM compatibility question; the installer
detects the architecture either way.) Optional: a separate data disk; if you attach one, format it yourself and put its UUID in `DATA_VOLUME_UUID`.

## 3. On the VM (after `gcloud compute ssh srs-emarket --zone=ZONE`)
```bash
sudo apt-get update && sudo apt-get install -y git
# 1 GB machines only: 2 GB swap (the installer does not create swap for you)
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
git clone https://github.com/srirangatechsolutionsnithin/sri-ranga-tech-emarketplace.git && cd sri-ranga-tech-emarketplace
git checkout feature/completion-ui-v1.0.17      # the branch you intend to run
sudo bash deploy/linux/install.sh --check-only   # read-only; then run install.sh (add --db-mode local for PostgreSQL on this VM)
```
Then follow the database steps above (local) or "First deployment" in `README.md` (Neon): env files, Cloudflare Origin Certificate, `validate.sh`, `deploy.sh --dry-run`, `deploy.sh`.
The installer's memory check accepts RAM + swap together (minimum 1500 MB combined and 900 MB physical), so a 1 GB VM with 2 GB swap passes with a warning.

## 4. DNS and TLS (Cloudflare account that holds sri-ranga.com)
`A emarket -> <the reserved address>`, Proxied; Full (strict) with a Cloudflare Origin Certificate on the VM. The reserved address:
`gcloud compute addresses describe srs-emarket-ip --region=REGION --format='value(address)'`. No other DNS record is touched.

## 5. Backups outside the VM
`BACKUP_REMOTE=rclone:<remote>:<path>` with an rclone remote for a Google Cloud Storage bucket or Google Drive, or `rsync:` to another machine.
Disk snapshots are an extra, not a substitute for the database dump (Neon is the database; the VM holds only uploads and configuration).

## Not done by me
No Google Cloud resources were created (no credentials in my environment, and some steps cost money). Nothing was changed in Cloudflare or Neon.
