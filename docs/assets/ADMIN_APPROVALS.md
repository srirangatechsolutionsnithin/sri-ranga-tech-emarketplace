# Approving product photos from the admin portal

Admin portal > Catalogue > **Photos**. Staff who may edit products (**super admin, product manager**) get buttons; everyone else who can open the screen (sales manager, auditor) only sees the status. The command-line `approve` / `publish` commands keep working exactly as before. The default **Needs attention** view includes replacements even if the previous photo is live, and gallery photos are individual review rows labelled `SKU__2` through `SKU__6` (worker IDs `SKU.g2` through `SKU.g6`). Product totals still count products, not gallery rows.

## What the buttons do

| Button | Where | What it asks the photo worker to do |
|---|---|---|
| **Approve** | row of a photo waiting for approval (original and processed previews are shown; click one to open it full size) | approve that product's processed photos, recorded with your account and the exact files |
| **Reject** | same row, or an approved-but-not-published photo | withdraw every approval of the product (the website shows the category illustration) |
| **Accept replacement** | row of a product whose Drive upload is a replacement waiting in quarantine | open **View replacement in Drive** to check the upload, then accept the exact waiting file (the old original is kept; the new photo is then processed and still needs **Approve**) |
| **Approve all shown** | above the table | approve every photo currently listed that is waiting (max 400 per press). If some carry flags (for example "confirm source rights", low resolution) a confirmation asks you to confirm you reviewed them; only then are they included. Held-back photos are never approved |
| **Approve unflagged only** | above the table (shown when some are flagged) | the same, skipping every flagged photo |
| **Publish approved photos** | above the table | build and switch to a new release (the Cloud Storage copy follows automatically, as with `publish`) |

Approving does **not** change the website. A release must be published afterwards, and the previous release stays available for `rollback`.

## How it works (and why it is safe)

```
admin portal  --POST /admin/assets/requests-->  api writes ONE small file:  requests/<time>-<random>.json
                                                      |
                              worker (systemd timer, every minute, or the normal `run`)
                              re-checks every request against the ledger, then runs the same approve / accept / publish code as the command line
                                                      |
                              result -> requests/done/<same name>.json  ->  "Recent requests" table on the Photos screen
```

- **The website never writes `approvals.json`, `ledger.json` or `published/`.** Those stay read-only in the api container. The only folder the api can write is `requests/`, and a file there does nothing until the worker accepts it.
- **You approve exactly what you saw.** Each Approve button carries a *fingerprint* of the processed files shown. If the photo changes before the worker gets to it (re-processed, replaced), the request is refused with "the photo changed after it was shown".
- **Who approved** is the signed-in staff account (its e-mail), taken from the server session, never from the browser. It is stored in `approvals.json` like a command-line approval and in the admin audit log (`photo.request`).
- **Refused, not guessed.** The worker refuses held-back photos, photos that are not waiting for approval, unknown products, unknown fields, oversized or non-regular files (symlinks are never followed), and anything whose name is not the generated `<UTC time>-<8 hex>.json`.
- **Bulk approval and flags.** *Approve unflagged only* never includes a flagged photo. *Approve all shown* includes them only after you press OK on the confirmation (the request then carries `flagged_ok`, which the website sets only from that confirmation). Held-back photos, changed photos and photos not waiting for approval are always skipped.
- **Limits.** At most 200 requests wait at once, 30 button presses per minute per sign-in, one waiting request per product and kind, one waiting publish. A double click is simply "already queued" (no error), and the row shows a **Queued** chip instead of its buttons.
- **Roles.** The server enforces `product:read` (view, previews) and `product:write` (buttons). Hiding a button is cosmetic.
- **Review images** come from the worker's `staging/` folder (mounted read-only into the api) through an admin-only route that serves only files the ledger names for a photo that is waiting for approval, with `Cache-Control: private, no-store`.

**Trade-off to know about:** anyone with `product:write` can now approve a photo for the public website from the portal. Before, that needed shell access to the server. Keep that role for people allowed to decide what customers see; every request is attributed and audit-logged.

## Setup (once per server)

1. Create the folder and update the containers (the Linux `update.sh` does the folder; the legacy path needs `sudo bash deploy/assets-setup.sh`):
   - Linux stack: `sudo bash deploy/linux/update.sh` (creates `<ASSET_HOST_DIR>/requests` and `staging`, mounts `requests` read-write and `staging` read-only into the api, sets `ASSET_REQUESTS_DIR` and `ASSET_STAGING_DIR`).
   - Legacy Compose: `sudo bash deploy/assets-setup.sh`, then recreate `api` once with `-f deploy/docker-compose.prod.yml -f deploy/docker-compose.assets.yml up -d api`.
2. Install (or reinstall) the timers. This **rebuilds the worker image** (a worker image built before this feature has no `apply-requests` command, and `docker compose run` never rebuilds it by itself) and adds the `sri-ranga-assets-requests` timer next to the sync timer. The timer starts once a minute and checks the queue every 5 seconds for 50 seconds, so a button press is applied within seconds:
   ```bash
   sudo bash deploy/assets-schedule.sh install --drive      # omit --drive if you do not use Drive
   sudo bash deploy/assets-schedule.sh status
   ```
   Without that timer, requests are only applied at the start of every `run` (every 15 minutes) or by hand: `$C apply-requests`. The Photos screen shows **Photo worker active / not running** from the worker's heartbeat so this is visible.
3. Open the Photos screen. The buttons appear only when the server has `ASSET_REQUESTS_DIR` mounted and you can edit products; otherwise the page is read-only exactly as before.

## Using it

1. Upload to Drive (see `DRIVE_WORKFLOW.md`); within ~15 minutes the photo is processed and appears under *Needs attention* with a preview.
2. Open the previews, check the product, press **Approve**. The row stays until the worker has handled it (usually under a minute); the result appears under *Recent requests* ("Done" or "Refused" with the reason).
3. Press **Publish approved photos**. Customers see the new release within about a minute; the CDN follows when the mirror finishes.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Correct product ID shown as unknown | Pull the current repository, rebuild the worker with `sudo bash deploy/assets-schedule.sh install --drive`, and run a full sync as described in DRIVE_WORKFLOW.md. Do not rename a valid SKU or bypass the approval step. The updated screen warns if the worker catalogue differs from the website. |
| No buttons | your role cannot edit products, or the api has no `ASSET_REQUESTS_DIR` (re-run step 1) |
| "Approving from the portal is not switched on" | the `requests` folder is missing or not mounted; run step 1 |
| "The server cannot write to the requests folder" | the folder is not owned by uid 1000: `sudo chown 1000:1000 <ASSET_HOST_DIR>/requests` |
| Request stays **Queued**, banner says *Photo worker not running / idle* | the timer is not installed or the worker image is old: run `sudo bash deploy/assets-schedule.sh install --drive` (it rebuilds the image), then `sudo bash deploy/assets-schedule.sh status`. To apply by hand: `$C apply-requests` (the `$C` prefix is in `DEPLOYMENT.md`). Look at `journalctl -u sri-ranga-assets-requests -n 50` |
| Queued, banner says *Photo worker active* | another job (processing or a sync) holds the lock; it is applied right after, within a minute or two |
| "Refused: the photo changed after it was shown" | the photo was re-processed meanwhile; reload the page and review the new version |
| "Refused: ... held back" | the catalogue holds that photo back (`hold_reason`); fix the catalogue, not the request |

Files: `src/assetRequests.js`, `src/routes/assets.js`, `assets-worker/requests.js`, `admin/assets.js`, tests `test/assets-requests.test.js`.

### Service images

The Photos screen has distinct **Product photos** and **Service images** sections. The service list includes every current service even before an image is uploaded. The original/processed previews, replacement acceptance, exact checksum approval and named approver audit remain the same. Bulk approval applies only to rows shown in the selected section; publish creates a single coherent release containing approved images from both sections. Service image rights and the illustrative nature must be reviewed before publication.

The approval and diagnostic lists, including queued and completed per-image requests, are scoped to the selected section. Publish is deliberately shared. If a valid service upload is still rejected as “name is not a product id”, follow the worker rebuild and full reconciliation steps in DRIVE_WORKFLOW.md. The service section reports whether the last successful scan used the current service protocol; it is not sufficient for the website alone to be updated.
