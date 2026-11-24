# Linux installer and deployment (Sri Ranga Tech eMarketplace)

Portable Bash tooling to run the existing application on a Linux server with Docker. It is **not tied to Oracle Cloud**; Oracle
Cloud (Ubuntu 24.04, ARM64 Ampere A1) is simply the first target it has been written for.

```
Internet -> Cloudflare -> Nginx (TLS, rate limits) -> Node container (127.0.0.1:4000) -> Neon PostgreSQL
                                                    \-> mail worker container (SMTP, same image)
```
One hostname, one origin: `https://emarket.sri-ranga.com` serves the storefront at `/`, the customer portal at `/account/`,
the admin dashboard at `/admin/` and the API at `/api/`. There is **no local PostgreSQL and no Redis** (the app does not use Redis).

## Commands

| Command | What it does | Changes the system? |
|---|---|---|
| `sudo bash deploy/linux/install.sh` | Checks the host, installs Docker + Compose v2 only if missing, creates the data directory and env templates | yes (asks before anything risky) |
| `bash deploy/linux/validate.sh` | OS, architecture, resources, Docker, env files, Nginx | no |
| `sudo bash deploy/linux/deploy.sh` | Build for the target architecture, argon2 check, Neon TLS test, start, storefront, Nginx block, health check | yes |
| `sudo bash deploy/linux/update.sh` | Same as deploy for a new checkout; keeps `:previous` image | yes |
| `sudo bash deploy/linux/rollback.sh` | Back to the previous image (migrations are not undone) | yes |
| `sudo bash deploy/linux/configure.sh` | Env files, storefront, Cloudflare IP list, Nginx block only | yes |
| `bash deploy/linux/healthcheck.sh` | Containers, API/DB, Nginx, disk, RAM, backup age; exit 0 = healthy | no |
| `sudo bash deploy/linux/backup.sh` / `restore.sh` | Neon dump + data + config; verified restore into an *empty* target | backup writes files |
| `bash deploy/linux/diagnostics.sh` | Redacted support report | no |
| `sudo bash deploy/linux/uninstall.sh` | Stops containers, removes installer units/Nginx block; keeps data and Neon | yes (confirms) |

Common options: `--help --dry-run --verbose --check-only --architecture amd64|arm64 --environment NAME --config FILE --yes --allow-experimental`.
`deploy.sh` also takes `--no-build`, `--migrate`, `--verify-native`, `--multiplatform-push REGISTRY/IMAGE:TAG`.
`install.sh` also takes `--skip-docker --configure-ufw --install-service --install-backup-timer`.
`--yes` never answers destructive prompts; those need a typed word (`MIGRATE`, `RESTORE`, `ENABLE-UFW`, `DELETE-APP-DATA`).

Google Cloud (Compute Engine, Ubuntu 24.04): see [`GCP.md`](GCP.md) for costs, region/latency, firewall, swap and the exact `gcloud` commands.

## Supported systems

| System | Docker source | Status |
|---|---|---|
| Ubuntu 22.04+ (amd64, arm64) | Docker's official apt repository, used only if it publishes your exact codename | supported |
| Debian 11+ (amd64, arm64) | same | supported |
| Kali Linux (amd64, arm64) | Kali's own `docker.io` + compose v2 packages (Docker's repo does not publish Kali) | supported |
| Oracle Linux / RHEL family | Docker CE RHEL repository | best-effort, needs `--allow-experimental` |
| Derivatives (Mint, Pop!_OS ...), Alpine, others | none | stops safely with an explanation |

Architectures: `x86_64` -> `linux/amd64`, `aarch64` -> `linux/arm64`. `--architecture` selects the **target**; a foreign target is
built with Buildx and never executed on the host (the argon2 check then must be run on a machine of that architecture:
`deploy.sh --verify-native`). Multi-platform registry image:
`sudo bash deploy/linux/deploy.sh --multiplatform-push registry.example.com/srs-emarket:1.0.17` (runs
`docker buildx build --platform linux/amd64,linux/arm64 ... --push`).

## First deployment (any supported server)

1. `git clone` the repository and check out the branch you intend to run.
2. `sudo bash deploy/linux/install.sh`, then edit `/etc/sri-ranga-emarket/install.conf` if needed.
3. Fill `/etc/sri-ranga-emarket/.env.production` (app, pooled Neon string for role `srs_emarket_app`, `sslmode=verify-full`) and
   `/etc/sri-ranga-emarket/.env.migrate` (owner, **direct** Neon string). Mode 600. The app containers never receive the owner file.
4. Cloudflare Origin Certificate for `emarket.sri-ranga.com` -> `/etc/ssl/cloudflare/emarket.sri-ranga.com.pem` and `.key` (mode 600).
5. `bash deploy/linux/validate.sh`, then `sudo bash deploy/linux/deploy.sh --dry-run`, then `sudo bash deploy/linux/deploy.sh`.
   Pending migrations are shown and applied only with `--migrate` and typed approval.
6. Create the first staff user (prints a one-time password, TOTP link and backup codes - keep them out of chat and Git):
   `sudo docker exec -it sri-ranga-emarket-api-1 node scripts/create-staff.js you@example.com super_admin`

## Cloudflare (existing zone, manual and unchanged by the scripts)
In the account that holds `sri-ranga.com`: one record `A emarket -> <server public IPv4>` (Proxied). SSL/TLS mode **Full (strict)** for
that hostname (use a Configuration Rule if you do not want to change the zone-wide mode). Existing records (root, www, sentinel,
MX, SPF, DKIM, DMARC, Workspace, Email Routing) are not touched. `api-emarket` and `admin-emarket` are **not** used.
Register with the providers: Razorpay webhook `https://emarket.sri-ranga.com/api/v1/payments/webhook`; DigiLocker redirect
`https://emarket.sri-ranga.com/api/v1/digilocker/callback` (these come from the routes in `src/`).

## Security notes
- Containers: non-root `node` user, read-only root filesystem, `cap_drop: ALL`, `no-new-privileges`, memory/CPU/pid limits, JSON log rotation (10 MB x 5), restart `unless-stopped`.
- Only Nginx is reachable; the app binds `127.0.0.1`. PostgreSQL is external (Neon) and nothing opens 5432/6379.
- The installer does not add users to the `docker` group (root-equivalent), does not change OCI security lists/NSGs, never formats a disk
  (a data volume is mounted by **UUID** only if it already has a filesystem), and enables UFW only with `--configure-ufw`, an explicit
  `SSH_ALLOW_CIDR` and typed confirmation. On Oracle Cloud prefer OCI Bastion for SSH.
- Nginx sets `X-Forwarded-For` from the Cloudflare-restored address so per-visitor rate limits work (`trust proxy 1` in the app is then correct).
- Idle sessions expire after 2 h (customers) / 30 min (staff); cookies are HttpOnly, SameSite=Lax, Secure in production.

## Backups and recovery
`backup.sh` writes `database.sql.gz`, `app-data.tar.gz`, `config.tar.gz` and `SHA256SUMS` under `BACKUP_DIR/<timestamp>/`, verifies them, keeps
`BACKUP_KEEP_DAYS` (newest three always) and copies off-site when `BACKUP_REMOTE` is `rclone:<remote>:<path>` or `rsync:<user@host>:<path>`.
**Without `BACKUP_REMOTE` a backup lives on the same VM and does not survive losing it.** Env files (secrets) are included only,
GPG-encrypted, when `BACKUP_GPG_RECIPIENT` is set; otherwise store them in a password manager. Neon also keeps its own point-in-time history
(default 1 day; consider 7).
Restore: `sudo RESTORE_DATABASE_URL='<empty database/branch>' bash deploy/linux/restore.sh --from /var/backups/sri-ranga-emarket/<timestamp>`.
It verifies checksums, needs typed `RESTORE`, refuses a non-empty or production target, restores in one transaction and extracts files beside
(not over) the live data. Test a restore into a scratch Neon branch regularly.

## Monitoring
`healthcheck.sh` is cron/timer friendly. Point an external uptime monitor at `https://emarket.sri-ranga.com/api/v1/catalogue`
(public) or use `healthcheck.sh` from cron with mail-on-failure. `docker stats`, `docker logs sri-ranga-emarket-api-1` and
`diagnostics.sh` cover CPU/RAM and error logs. `install.sh --install-backup-timer` schedules the daily backup.

## Upgrade path
`git pull` -> `sudo bash deploy/linux/update.sh --dry-run` -> `update.sh` (add `--migrate` when new migrations exist, after reading them) ->
`healthcheck.sh`. If unhealthy: `rollback.sh`. Migrations are forward-only; `migrations/down/` holds reviewed manual reversals.

## Tests
`bash deploy/linux/test/run-tests.sh` runs offline (no root/Docker daemon/network): OS classification from fixture `os-release` files
(Ubuntu, Debian, Kali, Oracle Linux, Alpine, Mint), architecture mapping, env validation (no secret printed), redaction, idempotence,
refusals (UFW, restore, volume, typed confirmation) and `--help` for every command. What it cannot prove is listed in
`docs/audit/INTEGRATION_AND_INSTALLER_REPORT.md`.
