# Product photos: how it all works (start here)

The photo system turns a picture dropped into Google Drive into a fast, safe product photo on the website. This page is the map. The step-by-step guides are linked at the end.

## 1. The whole path

```
 staff ── upload to Drive folder ──────────────────────────────┐
                                                               ▼
 Google Cloud VM  (systemd timer every 15 min → assets worker, runs in Docker)
   1 sync      Drive → originals/       checks size, type, checksum; unknown names are never used
   2 process   originals → 320/640/960/1280 px WebP + PNG master (background clean-up, centred, padded, QA flags)
   3 review    staging/review.html and Admin > Catalogue > Photos
   4 approve   a NAMED PERSON approves each exact file            ← manual, by design
   5 publish   new release in published/ (website serves it at once); previous release kept for rollback
   6 mirror    release copied to Cloud Storage bucket (automatic after publish)
                                                               │
 Cloud Storage bucket ─ Cloudflare Worker ─ assets.sri-ranga.com ┘
                                                               ▼
 website (emarket.sri-ranga.com): loads photos from the CDN; if an image fails there it is retried from the website's own copy;
 if the CDN switch is off, or the release is not fully copied, the website serves everything itself.
```

What is automatic: sync, process, report, mirror, the CDN switch for a fully copied release, the browser fallback.
What is deliberately manual: **approval** (and accepting a replacement of an already verified photo). Nothing reaches customers without a named person approving that exact file.

## 2. Where things live

| What | Where |
|---|---|
| Worker code (zero npm dependencies, Node + Python/Pillow) | `assets-worker/` |
| Worker commands | `node assets-worker/cli.js help` (inside the container: `docker compose … run --rm assets-worker <command>`) |
| Product catalogue (product ids, names) | `db/catalogue.json` |
| Photo records and checksums (committed, verified) | `db/product-images.json` |
| Photos approved from files bundled in the repo | `db/product-image-approvals.json` (normally empty) |
| Worker data on the VM | `/var/lib/sri-ranga-emarket/assets/` (`originals`, `staging`, `state`, `quarantine`, `published`) |
| State files (not in git) | `state/ledger.json` (jobs, Drive files), `approvals.json` (who approved what), `extras.json`, `drive-items.json`, `overrides.json` |
| What the website serves | `published/manifest.json` + `published/files/` |
| Cloud Storage bucket | `sri-ranga-tech-solutions-assets`, prefix `product-images/` |
| CDN | `https://assets.sri-ranga.com/product-images/` via Cloudflare Worker `deploy/cloudflare/assets-proxy/` |
| Admin screen | Admin > Catalogue > Photos (view; approve/reject/accept/publish buttons for product managers: [ADMIN_APPROVALS.md](ADMIN_APPROVALS.md)) |
| Timers | `deploy/assets-schedule.sh` (systemd `sri-ranga-assets-sync.timer` every 15 min; `sri-ranga-assets-requests.timer` every minute applies portal button presses) |

## 3. Security model (what protects customers and credentials)

- **Approval gate.** A photo is served only when an approval names the exact product id, file and SHA-256 and who approved it. Changing a file invalidates its approval. The website's image route serves only files listed by the live manifest.
- **Integrity.** Catalogue checksums are authoritative. A file with different bytes is quarantined and waits for `accept` (named, recorded, old original kept); it never replaces a verified photo silently. Downloads are verified against Drive's MD5 and the size limit.
- **Unknown or unsafe input is ignored.** Names that are not a product id or a catalogue name, wrong content types and path tricks are never mapped or published.
- **No secrets in git.** The Drive key is a file on the VM mounted read-only into the worker (or the VM's own identity). The worker cannot change Drive, and only the one bucket.
- **Least privilege containers.** The worker runs as an unprivileged user with a read-only root filesystem, no Linux capabilities, resource limits and no Docker socket. The website container sees the worker's `published/`, `state/` and `staging/` folders **read-only** and may write only the small `requests/` queue; the admin Photos buttons queue requests that the worker re-checks (exact file fingerprint, not flagged, not held back) before applying them, so the website still cannot change approvals or releases itself (see `ADMIN_APPROVALS.md`, including the trade-off that `product:write` can now approve).
- **Public bucket, limited contents.** The bucket is public-read, so it holds only approved, published photos (never originals or staging). The Cloudflare Worker answers only `GET`/`HEAD` for image files and `manifest.json`, forwards no cookies or query strings, and cannot list the bucket.
- **Content-Security-Policy.** The storefront allows images only from itself and `https://assets.sri-ranga.com` (the latter is added in the app only when `ASSET_CDN_BASE` is valid https; nginx allows it statically).
- **Resilience.** A failed publish keeps the previous release. A failed or partial Cloud Storage copy never changes the website (it switches to the CDN only for a release that is fully copied) and never fails a publish. The website never needs Drive, the worker or the CDN to display photos.

## 4. Settings reference

Worker (set in the env file the Compose command reads, e.g. `/etc/sri-ranga-emarket/.env.production`; defaults in brackets):

| Setting | Meaning |
|---|---|
| `ASSET_HOST_DIR` | Host folder for worker data [`/var/lib/sri-ranga-emarket/assets`] |
| `ASSET_ORIGINALS_HOST_DIR` | Originals folder; read-only unless the Drive overlay is used |
| `ASSET_DRIVE_ORIGINALS_HOST_DIR` | Writable originals folder for the Drive overlay [`…/assets/originals`] |
| `ASSET_SYNC_ENABLED`, `ASSET_DRIVE_AUTH_MODE`, `ASSET_DRIVE_CREDENTIALS_FILE`, `ASSET_DRIVE_FOLDER_ID` | Drive sync ([DRIVE_WORKFLOW.md](DRIVE_WORKFLOW.md)) |
| `ASSET_DRIVE_CREDENTIALS_HOST_FILE` | Host path of the service-account key [`/etc/sri-ranga-emarket/drive-service-account.json`] |
| `ASSET_SYNC_FULL_RECONCILE_HOURS` | Full Drive listing at least this often [24] |
| `ASSET_BG_PROVIDER` | Background removal: `none`, `edge-flood`, `rembg` [`none`] |
| `ASSET_AUTO_PUBLISH` | Auto-approve UNFLAGGED processed photos [`false`; keep off] |
| `ASSET_VARIANT_SIZES`, `ASSET_PADDING_PERCENT`, `ASSET_WEBP_QUALITY` | Output sizes [320,640,960,1280], padding [8 %], quality [86] |
| `ASSET_MAX_FILE_SIZE_MB`, `ASSET_MAX_IMAGE_PIXELS`, `ASSET_MIN_FREE_MB` | Safety limits [25, 50 million, 512] |
| `ASSET_RETAIN_RELEASES`, `ASSET_RETENTION_DAYS` | Release history kept for rollback [10, 30] |
| `ASSET_GCS_BUCKET`, `ASSET_GCS_PREFIX`, `ASSET_GCS_AUTH_MODE`, `ASSET_GCS_CREDENTIALS_FILE` | Cloud Storage copy ([CLOUD_STORAGE.md](CLOUD_STORAGE.md)) |

Website (api container):

| Setting | Meaning |
|---|---|
| `ASSET_PUBLISHED_DIR`, `ASSET_STATE_DIR`, `ASSET_STAGING_DIR`, `ASSET_REQUESTS_DIR` | Set by the Compose files (published, state, staging read-only; requests is the one writable queue folder) |
| `ASSET_CDN_BASE` | `https://assets.sri-ranga.com/product-images/` switches the storefront to the CDN. Unset = everything stays on the website |

## 5. Command reference (worker)

| Command | Use |
|---|---|
| `doctor [--online]` | Self-check: folders, Python, release integrity; with `--online` also Drive, bucket and CDN |
| `run [--full]` | One automatic pass: sync → process → report (what the timer runs) |
| `sync [--dry-run] [--full]` | Drive → originals |
| `process [--sku ID] [--dry-run]` | Make the website images |
| `status` | Counts, flagged photos, replacements waiting, unrecognised uploads, last jobs |
| `report` | Writes `staging/review.html` |
| `approve --by NAME --sku ID` / `--all-reviewed` | Approve processed images (bulk skips every flagged one); `--original` approves the verified original |
| `accept --by NAME --sku ID` | Accept a replacement photo waiting in quarantine (not an approval) |
| `reject --sku ID` | Withdraw approvals for a product |
| `publish [--dry-run]` | Make the approved set live (then copies to Cloud Storage) |
| `rollback [--release ID]` | Go back to the previous (or a named) release |
| `mirror [--dry-run] [--full]` | Copy the live release to the bucket again |
| `extras [--write]` | Find gallery photos named `<main file>__2` … in the originals folder |
| `gc [--apply]` | List (or remove) old releases and unreferenced files beyond retention |

`$C` in the guides is `docker compose --env-file <env file> -f deploy/docker-compose.prod.yml -f deploy/docker-compose.assets.yml [-f deploy/docker-compose.assets-drive.yml] --profile assets run --rm assets-worker`.

## 6. Day-to-day and recovery

- **Daily:** open Admin > Catalogue > Photos (it starts on "Needs attention"). Approve what is waiting, accept replacements, publish.
- **Health:** `sudo bash deploy/assets-schedule.sh status`; `$C doctor --online`; `journalctl -u sri-ranga-assets-sync.service -n 50`.
- **A bad photo went live:** `$C reject --sku ID` then `$C publish` (or `$C rollback`). If it was copied to the bucket and must be withdrawn completely, also `gcloud storage rm gs://sri-ranga-tech-solutions-assets/product-images/<file>`.
- **CDN problem:** unset `ASSET_CDN_BASE`, recreate `api` (the website then serves its own copies). Fix, check with `doctor --online`, set it again.
- **Rebuild the VM:** the repo, the Drive folder and the bucket are enough to rebuild: restore the stack from git, recreate the folders with `deploy/assets-setup.sh`, run `sync` (downloads originals again, checks checksums), `process`, approve, publish. Approvals and ledger live in `state/`; include `/var/lib/sri-ranga-emarket/assets/state` in your VM backups, otherwise approvals must be repeated. Restoring published files from the bucket instead of re-processing is possible by hand but has not been tested.

## 7. Not built / known limits

Database tables for asset records (state is in JSON files); Terraform for the bucket, IAM and Cloudflare; AVIF with transparency; image CDN resizing (sizes are pre-generated). The bucket and CDN were designed and unit-tested with mocks; the Google Cloud and Cloudflare parts were set up by you and not verified from here.

## 8. Guides

- [DRIVE_WORKFLOW.md](DRIVE_WORKFLOW.md): staff upload rules, one-time Drive setup, daily steps, troubleshooting
- [DEPLOYMENT.md](DEPLOYMENT.md): worker deployment, approval workflow, background removal providers, rollback, scheduled sync
- [CLOUD_STORAGE.md](CLOUD_STORAGE.md): bucket, permissions, Cloudflare Worker, CDN switch and rollback
