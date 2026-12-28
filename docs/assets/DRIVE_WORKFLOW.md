# Google Drive upload workflow (staff guide + one-time setup)

Goal: staff drop a photo into one Google Drive folder; the Google Cloud VM picks it up by itself, prepares it, a person approves it, and it reaches customers through the CDN (with the website's own copy as a fallback).

```
Drive folder ──(VM timer, every 15 min)──> sync ──> process ──> review sheet / admin Photos screen
                                                                      │  a person approves   (manual, on purpose)
                                                                      ▼
website (own copy)  <── publish ──  approved photos  ──mirror──>  Cloud Storage ──> Cloudflare ──> assets.sri-ranga.com ──> website (preferred)
        ▲___________________ fallback when the CDN is unavailable ___________________|
```

## 1. For staff: how to upload

Put images in the shared Drive folder (any sub-folder works). **The file name decides which product it belongs to.** Names are not case-sensitive and `.jpeg` is treated as `.jpg`. Allowed types: `.jpg`, `.png`, `.webp`, `.avif`, up to 25 MB.

| You want to | Name the file | Example | What happens |
|---|---|---|---|
| Add the first photo to a product | `<product id>.jpg` | `SRTS-AP-CIS-CW9162.jpg` | Picked up, processed, waits for approval |
| Add an extra gallery photo (up to 5) | `<product id>__2.jpg` … `__6` | `SRTS-AP-CIS-CW9162__2.jpg` | Needs the product's main photo to exist first |
| Replace a photo that is already live | the product id or the old file name, with the **new picture** | `SRTS-AP-CIS-CW9162.png` | Waits in quarantine until the administrator **accepts** it, then processed and approved again |
| Photos for a brand-new product | the product must first be added to the product catalogue (`db/catalogue.json`), then `<product id>.jpg` | | Same as the first row |

The product id is the "SKU" shown on the product page and in the admin Products list (for example `SRTS-FW-CIS-SECURE-FIREWALL-1210CE`).

Rules that keep customers safe:
- A photo **never** appears on the website because it was uploaded. A named person approves that exact file first.
- Files whose names are not a product id (or a known catalogue name) are listed but ignored, never published.
- Use only images you have the right to use (your own, or with permission from the OEM or distributor).
- Do not delete a photo from Drive to take it off the website: ask the administrator to reject it (see below). Deleting from Drive never removes anything that is already published.

How long it takes: the VM checks Drive every 15 minutes. Typical wait before a photo is ready for review: up to about 15 minutes plus processing time. After approval and publish it is live on the website at once; the CDN copy follows within seconds.

**"My photo is not showing."** Open Admin > Catalogue > **Photos**. The product's row says where it is: waiting for processing, waiting for approval, flagged for review, or on the website. The table "Drive uploads that need attention" lists files that were found but not accepted, with the reason:

| Reason shown | Meaning | Fix |
|---|---|---|
| name is not a product id | The worker catalogue does not recognize the file name | Check the current product ID. If the name already matches, rebuild the worker from the current repository and run a full sync; only rename a genuinely incorrect name. |
| extra needs a main photo first | You uploaded `__2` before the product has a main photo | Upload the main photo first (the extra is picked up automatically next time) |
| held back product | The product's photo is held back (duplicate bytes across models) | Ask the administrator |
| replacement waiting for accept | The product already has a verified photo and this is a different file | Admin Photos > Needs attention > View replacement in Drive > Accept replacement (or administrator runs `accept`, section 3). It then needs processing and a separate approval. |
| content type mismatch / unsafe name | The file is not really that image type, or the name has odd characters | Re-export the image and use a simple name |
| duplicate name | Two different or unverifiable files share a normalized name (identical verified copies are ignored) | Check both in Drive. Keep the correct file and move the incorrect copy outside the synced folder or rename a genuine additional view to an unused numbered slot; then run a full sync. |

## 2. One-time setup (administrator)

Do these once. Everything here is read-only for Drive: the worker can never change or delete anything in your Drive.

1. **Folder.** Create a Drive folder for product photos. Its ID is the last part of its URL (`…/folders/<ID>`).
2. **Service account (no key in git).** In Google Cloud Shell:
   ```bash
   PROJECT=your-project-id
   gcloud services enable drive.googleapis.com --project=$PROJECT
   gcloud iam service-accounts create sri-ranga-assets-drive --project=$PROJECT --display-name="Assets Drive reader"
   gcloud iam service-accounts keys create drive-sa.json --iam-account=sri-ranga-assets-drive@$PROJECT.iam.gserviceaccount.com
   ```
   Share the Drive folder with `sri-ranga-assets-drive@<project>.iam.gserviceaccount.com` as **Viewer**. Copy `drive-sa.json` to the VM, install it, and delete every other copy:
   ```bash
   sudo install -d -m 0750 /etc/sri-ranga-emarket
   sudo install -m 0400 -o 1000 -g 1000 drive-sa.json /etc/sri-ranga-emarket/drive-service-account.json
   ```
   If your organisation blocks service-account keys, use the VM's own identity instead (`ASSET_DRIVE_AUTH_MODE=metadata`): share the folder with the VM's service account and give the VM the `drive.readonly` access scope (changeable only while the VM is stopped).
3. **Settings** in the same env file as the other `ASSET_*` settings (`/etc/sri-ranga-emarket/.env.production` on the Linux deployment):
   ```
   ASSET_SYNC_ENABLED=true
   ASSET_DRIVE_AUTH_MODE=service_account_file
   ASSET_DRIVE_CREDENTIALS_FILE=/run/secrets/drive.json
   ASSET_DRIVE_FOLDER_ID=<the folder id>
   ```
4. **Writable originals folder.** Sync downloads uploads into the worker's originals folder, so give it its own folder (the default `/var/lib/sri-ranga-emarket/assets/originals` created by `deploy/assets-setup.sh`). To keep the photos you already imported, copy them once (this never touches the old folder):
   ```bash
   sudo cp -an /var/www/sri-ranga-emarket-assets/images/. /var/lib/sri-ranga-emarket/assets/originals/
   sudo chown -R 1000:1000 /var/lib/sri-ranga-emarket/assets/originals
   ```
   (Or skip the copy: the first sync downloads everything again from Drive and checks it against the catalogue checksums.)
5. **Check, then try one run by hand.**
   ```bash
   C="docker compose --env-file /etc/sri-ranga-emarket/.env.production -f deploy/docker-compose.prod.yml -f deploy/docker-compose.assets.yml -f deploy/docker-compose.assets-drive.yml --profile assets run --rm assets-worker"
   docker compose --env-file /etc/sri-ranga-emarket/.env.production -f deploy/docker-compose.prod.yml -f deploy/docker-compose.assets.yml -f deploy/docker-compose.assets-drive.yml --profile assets config | grep -B1 -A3 'target: /assets/originals'   # must NOT show read_only: true (the overlay made it writable)
   $C doctor --online          # every line OK
   $C sync --dry-run           # what it would download
   $C run                      # sync -> process -> report
   ```
6. **Turn on the timer.**
   ```bash
   sudo bash deploy/assets-schedule.sh install --drive --every 15min
   sudo bash deploy/assets-schedule.sh status
   ```
   The timer runs `run` only. It never approves anything by itself (a person can press **Approve** on the admin Photos screen instead of the command line: `ADMIN_APPROVALS.md`) and, unless you set `ASSET_AUTO_PUBLISH=true` (leave it `false`), never publishes.

Fallback is built in. When Cloud Storage and the CDN are set up ([CLOUD_STORAGE.md](CLOUD_STORAGE.md)) every publish also copies the release to the bucket; the website then loads photos from `assets.sri-ranga.com` and, for any image that fails to load there, retries from its own copy. Without the CDN the website simply serves its own copy.

## 3. After an upload (administrator, a few minutes a day)

```bash
$C status                                   # counts, flagged photos, replacements waiting, uploads whose name was not recognised
$C report                                   # writes staging/review.html: original vs processed, flagged images first
# open that file (copy it to your computer), look at each photo, then:
$C approve --by "Your Name" --sku SRTS-AP-CIS-CW9162          # one product (use SKU.g2 ... for an extra photo)
$C approve --by "Your Name" --all-reviewed                    # every UNFLAGGED processed image; flagged ones always need a single, deliberate approve
$C publish                                  # makes the approved set live; the Cloud Storage copy follows automatically
```
Photos coming from Drive carry the flag "drive upload: confirm source rights", so they are approved one by one rather than in bulk: that is deliberate.

Replacing a live photo:
```bash
$C status                                    # "waiting_replacements" lists each product and the uploaded file
$C accept --by "Your Name" --sku SRTS-AP-CIS-CW9162     # moves the new file into originals; the old original is kept in quarantine/replaced/
$C run                                       # processes it (the timer would too)
$C report && $C approve --by "Your Name" --sku SRTS-AP-CIS-CW9162 && $C publish
```
`accept` is the only way a verified photo's expected checksum changes. It records who accepted it and the old checksum. It does not approve: the new file still needs its own approval.

Taking a photo off the website: `$C reject --sku <SKU>` then `$C publish`. Undo a whole release: `$C rollback` (previous release; also copied to the bucket).

## 4. If something looks wrong

If a correctly named product is still reported as unknown, the worker image may be older than the catalogue in GitHub. On the VM, update the checkout and rebuild both the website (using its normal update procedure) and the separate assets-worker image. With the `$C` command from section 2, run `$C sync --full`, then `$C process` and `$C report`. This rechecks the existing Drive files and prepares reviews without accepting, approving or publishing them, provided `ASSET_AUTO_PUBLISH=false` as recommended. The worker now also detects catalogue changes during scheduled syncs, even when Drive itself has not changed.

| Symptom | Check | Fix |
|---|---|---|
| Nothing new appears in Photos | `sudo bash deploy/assets-schedule.sh status` and `$C doctor --online` | Timer not installed, Drive folder not shared with the service account, wrong folder id, key file missing |
| `doctor` says Drive not readable | the folder is shared with the service account email as Viewer? | share it; wait a minute |
| Downloads repeatedly fail despite writable folders | Check the error `code` and `phase` in the worker log. `EXDEV` (cross-device link) indicates an old worker attempting to rename files across Docker bind mounts. | Update the source and rebuild **only** `assets-worker`; pause the timer, then retry `sync --full` before restarting it. Do not change directory permissions or delete staged originals to solve `EXDEV`. |
| Worker cannot write originals | `accept`/sync error mentions the originals folder | the `-f deploy/docker-compose.assets-drive.yml` overlay is missing or the folder is not owned by uid 1000 |
| AVIF files report `undecodable`, or processing reports an old failure without retrying | `$C doctor --online` must report `image codecs: AVIF, JPEG, PNG, WebP` as OK | Pause synchronization, deploy the latest code, rebuild only `assets-worker`, run `doctor --online`, then `process --retry-failed` and `report`. Do not convert verified originals or change their checksums. Existing processed images with unchanged settings are skipped. |
| Photo stays "waiting for processing" | `$C process` output | file is damaged/too large; see the quarantine and the Drive uploads table |
| Live site shows an illustration | the photo is not approved/published | approve + publish; `curl -s https://emarket.sri-ranga.com/assets/store/product-images/manifest.json` should list the product id |
| Photos load slowly or fail from the CDN | `$C doctor --online` (CDN line) | the website retries from its own copy meanwhile; fix per CLOUD_STORAGE.md, or unset `ASSET_CDN_BASE` and recreate `api` |

More: [README.md](README.md) (overview and reference), [DEPLOYMENT.md](DEPLOYMENT.md) (worker, approvals, providers), [CLOUD_STORAGE.md](CLOUD_STORAGE.md) (bucket + CDN).

## Service images (same sync, separate approval)

Inside the existing configured Drive Images folder create a child folder named **Services**. Keep the existing product folders unchanged. The existing recursive Drive sync already visits that child folder (`ASSET_DRIVE_RECURSIVE=true`, the default). Use the exact service ID listed in the catalogue, e.g. `SV-NET-001.jpg` for the primary and `SV-NET-001__2.jpg` through `__6.jpg` for alternate scenes. Upload a primary and its variants together: the worker deliberately maps primaries first. Unknown service IDs are rejected just like unknown product IDs.

Use original or licensed professional illustrative scenes. Do not imply that AI-generated pictures depict actual Sri Ranga staff, customer premises or completed jobs. Service images retain their entire scene: no background removal, no hardware crop. The worker creates WebP responsive sizes without upscaling and flags all Drive uploads for rights review. Service photos require human approval even if automatic product publication is enabled.

Open **Admin → Catalogue → Photos → Service images**, review the original/processed gallery images, then approve each exact image or the explicitly reviewed set. **Publish approved images (both sections)** atomically updates the shared public manifest and uses the same CDN mirror and rollback as products. The storefront displays only the live primary and approved variants via arrows, keyboard or swipe, with the category illustration if none is available. No change to Drive permissions, service pricing or quote calculations is necessary.

After upgrading the worker, use its normal doctor, sync (full if needed), process, review and publish workflow. Verify a service variant in the live manifest and the services storefront before considering it complete.

### Existing service uploads reported as “name is not a product id”

This can be an **old worker/ledger**, even when the website and catalogue have already been updated. A file such as `SV-SOP-FW-SETUP.png` and its `SV-SOP-FW-SETUP__2.png` variant are valid current service IDs; do not rename or re-upload them. The website and the separate worker have different Docker images, and the standard Linux web update does not rebuild the worker.

- Rebuild the assets-worker using the **same** repository, environment file, project and Compose overlays that the installed sync timer uses. Check `sudo systemctl cat sri-ranga-assets-sync.service` for the configured command. Stop the sync/request timers temporarily and let any running jobs finish before running a manual scan.
- `$C doctor --online` must now show the current catalogue's product and service counts and **service photo schema 2**. `$C status` reports the running worker schema, last successful service sync schema, service-specific upload counts and valid-unmapped count.
- Run `$C sync --dry-run --full` (which now plans primaries and variants together), `$C sync --full`, `$C process --retry-failed`, and `$C report`. Restart the previously enabled timers. The next scheduled sync also retries valid legacy rejects even if the Drive changes feed reports no changes.
- In **Catalogue → Photos → Service images**, review and explicitly approve the pending files before publishing. The admin now identifies valid legacy rejection rows as waiting for reconciliation instead of asking you to rename valid IDs. The Product photos tab excludes service diagnostics and request history. Old bulk request records that did not store item IDs cannot be attributed to either tab and remain on disk for audit.
- Never delete the ledger, originals, approvals, quarantine or published releases to repair this problem. Do not change Drive credentials, folder permissions or the CDN configuration merely to fix a valid-ID rejection.

### Duplicate names, replacement review and processor crashes

- Identical Drive copies (matching SHA-256 and size, or matching MD5 and size if SHA-256 is unavailable) are ignored. The recognised source is preferred. Neither copy is deleted. Distinct or unverifiable files with the same normalised filename are held; open the Drive links, retain the correct image and move the erroneous copy outside the synced folder or rename a genuine different view using the exact catalogue ID and an unused `__2`–`__6` slot. Run `$C sync --full`. Do not number duplicate bytes just to clear the warning.
- **Accept replacement first** is intentional: the current published image remains live. Review the replacement via the Drive link, accept, wait for processing, compare the original and processed previews, approve, then explicitly publish. Approval and publishing are separate.
- For old **processor crashed** failures, the updated worker limits the in-memory working image (not the original file) and retries prior generic crashes once. After updating the checkout and rebuilding the worker, run `$C sync --full`, then `$C process --retry-failed` and `$C report` with `ASSET_AUTO_PUBLISH=false`. For a targeted retry use `$C process --retry-failed --sku SRTS-AP-NET-WAX620.g2` (repeat with .g3 through .g6 as applicable). Read the worker logs if a retry fails: killed, timeout and unavailable are distinguished. No verified original is altered.
