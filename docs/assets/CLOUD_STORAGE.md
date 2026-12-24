# Cloud Storage copy and the assets.sri-ranga.com CDN

What this adds: after each `publish` (or `rollback`) the assets worker copies the live release into the bucket `sri-ranga-tech-solutions-assets`, and a small Cloudflare Worker serves it at `https://assets.sri-ranga.com/product-images/…`. The storefront then loads photos from there.

What stays the same:
- The website keeps its own copy of every approved photo and still serves it from `/assets/store/product-images/…`. The CDN is an addition, not a replacement.
- Nothing changes until you set `ASSET_CDN_BASE`. Unset it and everything is back on this site.
- The storefront uses the CDN only for a release that is **completely** copied (the worker writes `published/mirror.json` as the very last step). A failed copy, or a rollback not yet copied, keeps photos on this site.
- If a CDN image fails to load in the browser, that image is retried once from this site.
- Only approved, published photos ever reach the bucket. Originals, staging and quarantine files are never uploaded. A copy failure never fails a publish.

## 1. Merge and update the site first
Merge the PR, then `sudo bash deploy/linux/update.sh` (legacy Compose: recreate `api`). This adds `https://assets.sri-ranga.com` to the page's image rules in nginx. Nothing uses it yet.

## 2. Create the bucket and permissions (Google Cloud Shell, you run these)
I could not do this for you (no Google Cloud login in my workspace). Replace `PROJECT`, `ZONE` and choose the bucket location you want (`asia-south1` is Mumbai):
```bash
PROJECT=your-project-id; ZONE=your-vm-zone; BUCKET=sri-ranga-tech-solutions-assets
gcloud storage buckets create gs://$BUCKET --project=$PROJECT --location=asia-south1 --uniform-bucket-level-access

# the VM's service account may write photos (it cannot change the bucket's settings or permissions)
SA=$(gcloud compute instances describe sri-ranga-tech-emarket-prod --zone=$ZONE --project=$PROJECT --format='value(serviceAccounts[0].email)')
gcloud storage buckets add-iam-policy-binding gs://$BUCKET --member=serviceAccount:$SA --role=roles/storage.objectUser

# anyone may READ the published photos (needed for a public CDN; the bucket holds only approved, published photos)
gcloud storage buckets add-iam-policy-binding gs://$BUCKET --member=allUsers --role=roles/storage.objectViewer
```
If the last command is refused, your organisation blocks public buckets. Tell me and we will use another approach instead of weakening that rule.

The VM also needs permission to use Cloud Storage. Check its access scopes:
```bash
gcloud compute instances describe sri-ranga-tech-emarket-prod --zone=$ZONE --project=$PROJECT --format='value(serviceAccounts[0].scopes)'
```
The list must contain `devstorage.read_write` (or `cloud-platform`). If it does not, the scopes can only be changed while the VM is stopped (`gcloud compute instances set-service-account … --scopes=…`, keeping the scopes you already have), or you can use a service-account key file mounted into the worker instead (`ASSET_GCS_AUTH_MODE=service_account_file`, never committed to git). I recommend the VM identity.

## 3. Switch on the copy (worker only)
In the same env file as the other `ASSET_*` settings:
```
ASSET_GCS_BUCKET=sri-ranga-tech-solutions-assets
```
```bash
C="docker compose --env-file .env.production -f deploy/docker-compose.prod.yml -f deploy/docker-compose.assets.yml --profile assets"
$C run --rm assets-worker doctor --online        # "Cloud Storage bucket ... reachable"
$C run --rm assets-worker mirror --dry-run       # how many files would be uploaded
$C run --rm assets-worker mirror                 # copies the live release (also happens on every publish/rollback)
```
Re-run `mirror --full` any time to re-check every object in the bucket.

## 4. Cloudflare: the CDN domain
The domain `sri-ranga.com` is already on Cloudflare, and `assets.sri-ranga.com` needs **no manual DNS record**: adding the Worker's custom domain creates it. The Claude connection is attached to a different Cloudflare account from the one that holds the `sri-ranga.com` zone, so I could not do this for you. Log in to the Cloudflare account that **owns the `sri-ranga.com` zone** and do this in its dashboard (a Worker custom domain only works in the same account as the zone):
1. Workers & Pages > Create > Worker. Name it `sri-ranga-assets-proxy`, replace the code with `deploy/cloudflare/assets-proxy/worker.js`, deploy.
2. Worker > Settings > Variables: `BUCKET` = `sri-ranga-tech-solutions-assets`, `PREFIX` = `product-images/`.
3. Worker > Settings > Domains & Routes > Add > Custom Domain > `assets.sri-ranga.com`.
(Or from `deploy/cloudflare/assets-proxy/`: `npx wrangler deploy`, using `wrangler.jsonc`.) Check your Cloudflare plan's limit on Worker requests per day for your expected traffic.

Check it:
```bash
curl -sI https://assets.sri-ranga.com/product-images/manifest.json | head -5     # 200, Cache-Control: public, max-age=60
curl -sI https://assets.sri-ranga.com/product-images/<a file name from the manifest> | head -8   # 200, immutable
curl -sI https://assets.sri-ranga.com/product-images/nope.webp | head -1         # 404
```
The Worker only answers `GET`/`HEAD` for image files and `manifest.json` under `/product-images/`; it passes no cookies or query strings and never lists the bucket.

## 5. Point the storefront at the CDN (only after step 4 works)
Add to the env file of the **api**: `ASSET_CDN_BASE=https://assets.sri-ranga.com/product-images/` and recreate only `api` once (`sudo bash deploy/linux/update.sh` on Linux). Then open the storefront, check that photos load (browser network tab: requests to `assets.sri-ranga.com`), and that the page shows no console errors.

### If Chrome reports `(blocked:csp)` for CDN images

The Linux storefront at `/` is served directly by nginx, so setting `ASSET_CDN_BASE` in the API is not enough if the deployed nginx policy is stale. Both nginx templates allow only the specific HTTPS CDN in addition to the existing image sources. On the production VM, after merging a fix to the template, pull the reviewed `main` revision and run `sudo bash deploy/linux/update.sh` (without `--migrate`). The script installs and validates the nginx configuration.

Check the enforced policy on the **storefront document**, not the image response:

```sh
curl -fsS -D - -o /dev/null https://emarket.sri-ranga.com/ | grep -i '^content-security-policy:'
```

Its `img-src` must include `'self' data: https://assets.sri-ranga.com`. If it does not, check the installed nginx configuration and any Cloudflare response-header rules; every enforced policy must permit this origin. Then hard-refresh the storefront and confirm image requests reach the CDN without CSP errors. Do not disable CSP, add a wildcard, or relax script, font or worker rules. No Drive sync, publish, or bucket permission change is needed just to correct CSP.

## Rollback and day-to-day
- **Back to this site instantly:** remove `ASSET_CDN_BASE` and recreate `api`. Nothing else is needed.
- **Stop copying:** remove `ASSET_GCS_BUCKET` from the worker. Existing bucket files stay (the worker never deletes them).
- **A photo you unapproved** disappears from the site at the next `publish`; its file stays in the bucket, which is public-read, so anyone who has the exact file URL can still fetch it. To withdraw a file completely, remove it yourself: `gcloud storage rm gs://$BUCKET/product-images/<file>`.
- Cost depends on stored size and the traffic that reaches the bucket after Cloudflare's cache; check the Google Cloud pricing page for your region before relying on any estimate.
