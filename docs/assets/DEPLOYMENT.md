# Product photo assets: deployment and operations

> Overview and map of the whole photo system: [README.md](README.md). Staff upload rules and Drive setup: [DRIVE_WORKFLOW.md](DRIVE_WORKFLOW.md).

The website container stays **read-only**. A separate one-shot **assets worker** container verifies the original photos, makes tight, consistent copies, and publishes a release into a host folder. The website mounts that folder **read-only** and reads the release manifest from it. Routine photo updates need no `docker cp`, no rebuild and no website restart.

```
Google Drive (originals, private)  ->  [worker: sync]  ->  originals/ (read-only for everything else)
originals/ -> [worker: process] -> staging/ -> approve -> [worker: publish] -> published/{files,releases,manifest.json}
published/ -> mounted read-only into the api -> /assets/store/product-images/...   (bundled photos remain the fallback)
```

Commands marked **VM** run on the Google Cloud VM in `~/sri-ranga-tech-emarketplace`. Nothing below runs `docker compose down -v`, replaces a Compose file or touches the database.

## Google Cloud VM with deploy/linux (important)

If you deploy with `sudo bash deploy/linux/deploy.sh` or `update.sh`, the live
Compose project is `sri-ranga-emarket`, NOT the legacy `deploy` project.
Run the one-shot asset worker with the legacy asset overlay, but do **not**
run its `up api` command on this VM. Use the root-owned production env
file for the worker:

```bash
cd ~/sri-ranga-tech-emarketplace
C="docker compose --env-file /etc/sri-ranga-emarket/.env.production -f deploy/docker-compose.prod.yml -f deploy/docker-compose.assets.yml"
sudo $C run --rm assets-worker doctor
sudo $C run --rm assets-worker publish --dry-run
# After reviewing and approving the photos, publish (if not already published):
sudo $C run --rm assets-worker publish
# One-time API mount + Nginx configuration update:
sudo bash deploy/linux/update.sh --no-build
```

Use `--no-build` only if the running application image already includes
the image-approval implementation (otherwise omit it). No database
migration or reseed is needed for this setup.
The Linux stack mounts the worker's persistent `published/` folder
read-only (honouring `ASSET_HOST_DIR` in the same production env file)
and Nginx proxies the product image URLs to the API's allowlist. The
static checkout manifest is not used by Nginx for these requests.
Future publishes take effect without redeploying. If a worker has never
published a manifest, the API falls back to its approved bundled photos.

Verify the release via the origin (not Cloudflare's cache):

```bash
curl -ksSf --resolve emarket.sri-ranga.com:443:127.0.0.1 \
  https://emarket.sri-ranga.com/assets/store/product-images/manifest.json |
  python3 -c 'import json,sys; m=json.load(sys.stdin); print(m.get("release"), len(m["i"]))'
```

## One-time setup (legacy Compose deployment only, VM)
```bash
cd ~/sri-ranga-tech-emarketplace && git pull
sudo bash deploy/assets-setup.sh                      # creates /var/lib/sri-ranga-emarket/assets/{staging,state,quarantine,published,...} owned by uid 1000
# Use the folder you already downloaded as the originals (read-only for the worker). Add to .env.production:
echo 'ASSET_ORIGINALS_HOST_DIR=/var/www/sri-ranga-emarket-assets/images' >> .env.production
C="docker compose --env-file .env.production -f deploy/docker-compose.prod.yml -f deploy/docker-compose.assets.yml"
$C build assets-worker
$C run --rm assets-worker doctor                       # every line should say OK; it changes nothing
```
The worker (uid 1000) must be able to read the originals folder: `ls -ld /var/www/sri-ranga-emarket-assets/images` should be world-readable (755), the files 644.

## First run: process, review, approve, publish
**Nothing reaches the storefront without an explicit approval** that names the exact SKU, the exact file and its SHA-256, and who approved it. That applies to originals, processed images and the photos bundled in the website image. A SKU without an approved photo shows its category illustration. Processing success, a publish run or a rollback never approves anything; if a file changes, its old approval no longer applies.
```bash
$C run --rm assets-worker process --dry-run            # what would be done; no files written
$C run --rm assets-worker process                      # verifies every original against db/product-images.json, trims, makes 320/640/960/1280 WebP + a PNG master
$C run --rm assets-worker report                       # writes staging/review.html: original vs processed on checkerboard/white/dark, flags first
#   download /var/lib/sri-ranga-emarket/assets/staging/review.html and open it in a browser
$C run --rm assets-worker approve --by "Your Name" --sku <SKU>            # processed images of one SKU (exact files + checksums are recorded)
$C run --rm assets-worker approve --by "Your Name" --all-reviewed         # every UNFLAGGED processed image (flagged ones are skipped; approve those one by one)
$C run --rm assets-worker approve --by "Your Name" --original --sku <SKU> # the verified ORIGINAL of a SKU, if you want it shown instead of a processed copy
$C run --rm assets-worker approve --by "Your Name" --all-originals --confirm   # every verified original; only after you have looked at them
$C run --rm assets-worker reject --sku <SKU>           # withdraws every approval of the SKU (next release shows the illustration)
$C run --rm assets-worker publish --dry-run            # shows how many SKUs have no approved photo
$C run --rm assets-worker publish                      # builds the release and switches manifest.json atomically
$C up -d --no-deps api                                 # legacy Compose only; Linux VM: use deploy/linux/update.sh as above
```
Approvals are stored in the worker's `state/approvals.json`. The website also refuses to serve any image file the active manifest does not name, so an unapproved photo cannot be fetched by URL. For the photos bundled in the repository, use `node scripts/product-images.js approve --by "Your Name" --sku <SKU>` (or `--all-verified --confirm`), which records the approval in `db/product-image-approvals.json` and rebuilds the bundled manifest. Held-back photos (`publish: false` in `db/product-images.json`) can never be approved.

**Supported image codecs.** The worker uses a pinned, AVIF-capable Pillow wheel in its Python virtual environment (including CPU-only builds). The Docker build and `doctor` actually decode AVIF and exercise JPEG, PNG and WebP; a failed check means rebuild the worker before processing. After fixing an old decoder failure, retry with `process --retry-failed`; do not alter the original checksums or reset the approval ledger. No website restart is needed for a worker-only build.

**Closer photos.** The default provider (`ASSET_BG_PROVIDER=none`) only trims the empty margin and centres the product on a square with 8 % padding, so the product fills the tile. `edge-flood` also makes the border-connected background transparent (white product surfaces that are not connected to the border are kept). `rembg` (AI, e.g. BiRefNet) needs the AI image: set `ASSET_ENABLE_AI=1`, rebuild the worker, set `ASSET_BG_PROVIDER=rembg`, and benchmark on a sample first; check the model's licence for commercial use before enabling it. Changing provider, sizes, padding or quality re-processes images; nothing else does. A failed or flagged image keeps serving its verified original.

## Rollback (no rebuild, no restart)
```bash
$C run --rm assets-worker status                       # shows the current release and recent jobs
ls /var/lib/sri-ranga-emarket/assets/published/releases
$C run --rm assets-worker rollback --release 20261222T101500Z
```
`gc` lists published files that no retained release uses (`gc --apply` deletes those older than `ASSET_RETENTION_DAYS`; do a dry run first).

## Google Drive sync (optional, not enabled by default)
Drive stays the master copy of the originals; the folder is **never** shared publicly. Create a dedicated service account with no project roles, share only the photo folder with it as **Viewer**, and mount its key file read-only into the worker (or, preferably, run the VM as that service account with the `drive.readonly` scope and use `ASSET_DRIVE_AUTH_MODE=metadata`; changing VM scopes needs a VM stop). Never commit the key. Then in `.env.production`: `ASSET_SYNC_ENABLED=true`, `ASSET_DRIVE_AUTH_MODE=service_account_file`, `ASSET_DRIVE_CREDENTIALS_FILE=/run/secrets/drive.json`, `ASSET_DRIVE_FOLDER_ID=<folder id>`, uncomment the key mount in `deploy/docker-compose.assets.yml`, and use the worker's own originals folder (not the read-only one) as `ASSET_ORIGINALS_HOST_DIR` so it can write.
```bash
$C run --rm assets-worker doctor --online
$C run --rm assets-worker sync --dry-run
$C run --rm assets-worker sync                         # downloads only new/changed files, verifies each against the catalogue checksum
```
- A downloaded file whose checksum differs from `db/product-images.json` goes to `quarantine/` (never public) and the current photo keeps serving; the catalogue checksum is never updated automatically.
- Files not in the catalogue are recorded as `UNMAPPED` and never published. A file that disappears from Drive is marked `SOURCE_MISSING`; published photos are not deleted.
- Rate limits and transient errors are retried with exponential backoff and jitter. Overlapping jobs are prevented by a lock file.
- Schedule (VM, optional): a systemd timer or cron line running `$C run --rm assets-worker sync && $C run --rm assets-worker process` every 15 minutes; publishing stays a deliberate step until `ASSET_AUTO_PUBLISH` is turned on (flagged images are never auto-approved).

## Safety properties
Originals are read-only and never modified; each stage checks the previous one (SHA-256 of the original, content type, size and pixel limits, then SHA-256 of every derivative); a release is published only when every referenced file exists with a matching checksum; the manifest switch is one atomic rename; the website works without the worker, the folder or Drive (it falls back to the bundled photos); filenames are validated and symlinks refused; no secret is logged. The worker runs non-root, read-only root filesystem, all capabilities dropped, no-new-privileges, memory/CPU/process limits, no Docker socket.

## Scheduled Drive sync (optional, VM)
`sync` asks Drive's changes feed first and skips the folder listing when nothing changed (a complete listing still runs at least every `ASSET_SYNC_FULL_RECONCILE_HOURS`, default 24, and whenever the feed is unavailable; `sync --full` forces it). Only a clean full pass moves the checkpoint, so a failed download is retried next run.
```bash
sudo bash deploy/assets-schedule.sh install --every 15min   # systemd timer: sync -> process -> report
sudo bash deploy/assets-schedule.sh status
sudo bash deploy/assets-schedule.sh remove
```
The timer never approves and never publishes. You still open `review.html`, run `approve`, then `publish`.

## Admin "Photos" screen
Approve / reject / accept / publish buttons now exist for product managers: see [ADMIN_APPROVALS.md](ADMIN_APPROVALS.md) (setup, safety model, troubleshooting). The text below describes the status view.

Admin portal > Catalogue > **Photos** (super admin, product manager, sales manager, auditor). It lists every product with its state (on the website, waiting for approval, flagged, problem, rejected, held back, no photo), the flags, who approved it and a thumbnail of the live photo. It reads the worker's `state/` folder, which the api now mounts **read-only** (`ASSET_STATE_DIR=/assets/state`); if the folder is not mounted it still shows the live release and says so. It never writes approvals or releases itself: the buttons only queue a request that the worker re-checks and applies (ADMIN_APPROVALS.md); the command line still works. After `update.sh` (Linux) or recreating `api` once (legacy Compose) the mount is active.

## Several photos per product (gallery)
Name extra photos after the main photo's file with `__2` to `__6` before the extension, e.g. main `cisco__cw9162.avif`, extras `cisco__cw9162__2.jpg`, `cisco__cw9162__3.png` (up to 5 extras, same folder as the originals). Then:
```bash
$C run --rm assets-worker extras                       # lists what it found and what it skipped (and why); changes nothing
$C run --rm assets-worker extras --write               # records them in state/extras.json (outside git), still NOT approved
$C run --rm assets-worker process && $C run --rm assets-worker report
$C run --rm assets-worker approve --by "Your Name" --sku SRTS-AP-CIS-CW9162.g2     # each extra is approved by its own id: <SKU>.g2 ... .g6
$C run --rm assets-worker publish
```
An extra is processed, flagged, approved and rolled back exactly like a main photo, and `--all-reviewed` skips flagged ones. The storefront cards never use extras; the product page shows them as a thumbnail row (each opens the full image) and only when the product's main photo is approved and live. Extras are recorded with a "confirm source rights" flag: confirm permission to use them before approving. A held-back main photo ignores its extras. The committed `db/product-images.json` is never edited.

## Cloud Storage and the assets.sri-ranga.com CDN (optional)
Every published release can also be copied to a Google Cloud Storage bucket and served from `https://assets.sri-ranga.com/product-images/` through Cloudflare. The website works exactly as before until you switch it on, and falls back to its own copy of the photos if the CDN fails. Step by step: [CLOUD_STORAGE.md](CLOUD_STORAGE.md).

## Not included yet (planned, separate changes)
Database tables for assets and jobs (state is in `state/ledger.json` for now), Terraform, scheduled Cloud Run job, AVIF with transparency. The first-class AI model (BiRefNet via rembg) is wired in but has **not** been run or benchmarked here; run the 10-product sample review above before bulk use.
