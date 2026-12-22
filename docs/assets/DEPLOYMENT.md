# Product photo assets: deployment and operations

The website container stays **read-only**. A separate one-shot **assets worker** container verifies the original photos, makes tight, consistent copies, and publishes a release into a host folder. The website mounts that folder **read-only** and reads the release manifest from it. Routine photo updates need no `docker cp`, no rebuild and no website restart.

```
Google Drive (originals, private)  ->  [worker: sync]  ->  originals/ (read-only for everything else)
originals/ -> [worker: process] -> staging/ -> approve -> [worker: publish] -> published/{files,releases,manifest.json}
published/ -> mounted read-only into the api -> /assets/store/product-images/...   (bundled photos remain the fallback)
```

Commands marked **VM** run on the Google Cloud VM in `~/sri-ranga-tech-emarketplace`. Nothing below runs `docker compose down -v`, replaces a Compose file or touches the database.

## One-time setup (VM)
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

## First run: process, review, publish
```bash
$C run --rm assets-worker process --dry-run            # what would be done; no files written
$C run --rm assets-worker process                      # verifies every original against db/product-images.json, trims, makes 320/640/960/1280 WebP + a PNG master
$C run --rm assets-worker status                       # counts; "flagged" lists images that need a human look
$C run --rm assets-worker approve --all-reviewed       # approves everything NOT flagged. Flagged ones: look at them, then: approve --sku <SKU>   (or reject --sku <SKU>)
$C run --rm assets-worker publish --dry-run
$C run --rm assets-worker publish                      # builds the release and switches manifest.json atomically
$C up -d --no-deps api                                 # first time only: recreates ONLY the api so it gets the read-only mount; later publishes need no restart
```
Review the staged images in `/var/lib/sri-ranga-emarket/assets/staging/<SKU>/` (`*.master.png`, `*.640.webp`) before approving. Held-back photos (`publish: false` in `db/product-images.json`) are never processed or published, whatever the worker does.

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

## Not included yet (planned, separate changes)
Admin-portal asset module (library, approvals, side-by-side/slider review), database tables for assets and jobs (state is in `state/ledger.json` for now), Google Cloud Storage provider and Cloud CDN/asset domain, Drive Changes-API incremental token (listing with md5 comparison is used), multiple images per product, Terraform, scheduled Cloud Run job, AVIF with transparency. The first-class AI model (BiRefNet via rembg) is wired in but has **not** been run or benchmarked here; run the 10-product sample review above before bulk use.
