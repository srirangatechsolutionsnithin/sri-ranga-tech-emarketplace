# Deploying Sri Ranga Tech eMarket under sri-ranga.com

Target: one Ubuntu 22.04/24.04 server that already serves sri-ranga.com with nginx and HTTPS. The existing website is not touched; the marketplace is added at `/marketplace/`, `/account/`, `/admin/` and `/api/`.

## 1. Prepare the server (once)
1. Install Docker and the PostgreSQL client tools: `sudo apt install docker.io docker-compose-v2 postgresql-client`
2. Clone your repo to `/opt/emarket` and `cd /opt/emarket`.
3. Create the secrets file: `cp deploy/env.production.example .env.production && chmod 600 .env.production`, then edit it. Generate secrets with `openssl rand -base64 32`. Set `PUBLIC_URL=https://sri-ranga.com` and your SMTP settings. Never commit this file.

## 2. Start the stack
```
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml up -d --build
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml logs -f api     # migrations run automatically; Ctrl+C to leave
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml exec api node scripts/seed.js
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml exec api node scripts/create-staff.js nithin@sri-ranga.com super_admin
```
The last command prints a one-time password and an `otpauth://` link for your authenticator app. Keep them out of chat and Git, and change the password after first sign-in. The API and database listen on `127.0.0.1` only.

## 3. Publish through nginx
1. Storefront: `sudo mkdir -p /var/www/marketplace && sed 's#name="emarket-account" content=""#name="emarket-account" content="/account/"#' sri-ranga-emarket.html | sudo tee /var/www/marketplace/index.html >/dev/null` (the edit turns on the "Continue in my account" button).
2. Add the `limit_req_zone` line from `deploy/nginx-marketplace.conf` to `/etc/nginx/conf.d/emarket-limits.conf`, and paste the `location` blocks into the HTTPS `server { }` of sri-ranga.com.
3. `sudo nginx -t && sudo systemctl reload nginx`.
4. Check: `https://sri-ranga.com/marketplace/`, `/account/`, `/admin/`, and that your main page still loads.
Optional: restrict `/admin/` to your office IPs (see the comment in the config).

## 3a. Staff backup codes
`npm run staff` now prints 8 one-time backup codes with the password and authenticator link. Store them offline (not in chat or Git). Issue new ones any time with `docker compose ... exec api node scripts/staff-codes.js you@sri-ranga.com`.

## 3b. Email
The `mail` container sends queued emails over SMTP. Check with `docker compose ... logs mail`. Register a test customer; the verification email should arrive within about 10 seconds. If it does not, check `SMTP_URL`, and `SELECT last_error FROM outbox WHERE sent_at IS NULL;`.

## 3c. Online payment (Razorpay)
1. Complete Razorpay KYC. In **Test mode** create API keys and a webhook: URL `https://sri-ranga.com/api/v1/payments/webhook`, events `payment.captured`, `order.paid`, `refund.processed` and `refund.failed`, and a secret you choose.
2. Put `RAZORPAY_KEY_ID` (`rzp_test_...`), `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` in `.env.production`, then `docker compose ... up -d` to restart.
3. In staging, accept a quotation as a test customer, press **Pay now**, and pay with Razorpay's test UPI/card details. The order should turn *paid* and *confirmed*; check the `payments` table and the Razorpay dashboard. If the checkout popup does not render, check the browser console for blocked resources (the portal's CSP allows `checkout.razorpay.com`, `api.razorpay.com` and `lumberjack.razorpay.com`).
4. Only after that, switch to live keys and update the webhook.

## 3d. Uploads and virus scanning
Uploads live in the `uploads` Docker volume (`/app/data/uploads`). To scan with ClamAV, run `clamd` (for example the `clamav/clamav` container), set `CLAMD_HOST` and `CLAMD_PORT` in `.env.production`, and restart. If the scanner is configured but down, uploads are refused rather than accepted unscanned. Set `SUPPORT_EMAIL` for new-ticket notifications.

## 3e. Public product pages (optional, needs one nginx rule from the owner)
The app serves a crawlable page for every active catalogue product at `/products/<sku>` and an index at `/products`, built from the database (no extra data to maintain). The repo's nginx snippet only forwards `/api/`, `/account/` and `/admin/`, so **these pages are not reachable on the live domain until a rule like this is added to the server block that serves `sri-ranga.com` (reviewed and applied by the owner; the repo's nginx file was deliberately not changed):**

```
location /products { proxy_pass http://127.0.0.1:4000; proxy_set_header Host $host; proxy_set_header X-Forwarded-Proto $scheme; }
```

Check `https://<domain>/products` and one product page in a browser, then set `SITEMAP_PRODUCT_PAGES=true` in `.env.production` and restart the app so `sitemap.xml` lists them (it does not by default, so the sitemap never advertises URLs that do not load). `/sitemap.xml` and `/robots.txt` also need to reach the app; check them after deploy.

## 4. Backups (do this before going live)
```
sudo mkdir -p /var/backups/emarket && sudo chmod 700 /var/backups/emarket
sudo crontab -e     # add the cron line shown at the top of deploy/backup.sh
```
- Also archive uploads: add `UPLOAD_SRC=/var/lib/docker/volumes/<project>_uploads/_data` to the cron line so `backup.sh` writes `uploads-*.tar.gz`.
- Copy `/var/backups/emarket` off the server regularly (object storage or another machine).
- **Prove restores work** monthly: `PGHOST=127.0.0.1 PGUSER=emarket PGPASSWORD=... PGDATABASE=emarket ./deploy/restore-verify.sh /var/backups/emarket/<file>.sql.gz` should end with `RESTORE VERIFIED`.
- Real restore: create an empty database, then `gunzip -c FILE | psql NEWDB`, point `DATABASE_URL` at it, restart the api container.

## 5. Updates and rollback
- Update: `git pull`, then `docker compose --env-file .env.production -f deploy/docker-compose.prod.yml up -d --build`. Migrations run on start. Take a backup first.
- Rollback: `git checkout <previous-tag>` and rebuild. Migrations only add things, so rolling the app back is safe; to undo data changes restore the pre-update backup.
- Health: `curl -s http://127.0.0.1:4000/healthz` should return `{"ok":true}`. Point an uptime monitor at `https://sri-ranga.com/marketplace/`.

## 6. Go-live checklist
- [ ] Secrets set, `.env.production` is `chmod 600` and not in Git
- [ ] HTTPS valid; `/admin/` loads only over HTTPS; sign-in cookie shows `Secure`
- [ ] Super admin created; authenticator added; password changed
- [ ] Catalogue seeded (first install: `npm run seed`; existing live data: `npm run seed:missing`, which never overwrites edited prices) and **prices and availability refreshed** (admin, Products tab)
- [ ] Test the full flow: register, verify email, request quote, staff creates and sends quotation, customer accepts, staff issues invoice, PDFs look right
- [ ] CA has approved GST treatment and the **invoice number format** (GST allows 16 characters; `SRTS-INV-YYYYMM-001` is 19)
- [ ] Backup ran, copied off-server, and a restore was verified
- [ ] Privacy policy, terms, shipping, returns, warranty and refund pages reviewed by a lawyer and published
- [ ] OWASP ZAP baseline scan run against staging (`./deploy/zap-baseline.sh https://staging.../marketplace/`); report kept; findings fixed or accepted in `docs/SECURITY.md`
- [ ] Razorpay KYC done, test payment completed end to end, webhook delivered, then live keys set

## Replacing the live catalogue (December 2026 research catalogue)
`db/catalogue.json` holds 343 products (49 with an indicative price excluding GST, 294 "Request a quote") and the 22 services. The evidence behind it is in `db/evidence/` (internal, never served).
1. Back up the database (`deploy/backup.sh`).
2. Deploy the code, then run a **dry run** on the live database: `docker compose --env-file .env.production -f deploy/docker-compose.prod.yml exec api node scripts/catalogue-refresh.js`. It does everything in a transaction, prints what would change and rolls back.
3. Read the report, then apply: `... exec api node scripts/catalogue-refresh.js --apply`. It copies the old table to `products_backup_<timestamp>`, upserts all 343 products, deactivates (never deletes) the 23 old combined Cisco rows listed in `db/catalogue-legacy-map.json`, and keeps any price you confirmed in the admin console (those have a verified date).
4. Restart the API so the storefront picks up the new embedded copy, and check the shop, a product page and a quote request.
To go back: restore from the backup table or the database backup. Prices marked indicative are public-market observations, not supplier quotes: confirm each with a distributor before relying on it, and set the verified date in the admin console.

## Product photos
Photos live in `assets/store/product-images/` as `<brand>__<model>.<avif|webp|png|jpg>`, plus a generated `manifest.json`. The single source of truth is `db/product-images.json` (SKU → file, size, SHA-256, alt text, provenance, `publish` switch, review flags). The storefront and the `/products/<sku>` pages read only the manifest, so a missing, unverified or held-back photo shows the neutral "Product image pending" tile (Microsoft subscriptions show a "Digital subscription" tile) and can never be a broken image.

1. Download the Drive folder `Sri_Ranga_Tech_Solutions_Product_Image_Catalogue_2026-12-21/images` to your computer.
2. In the repo run `node scripts/product-images.js import <path to that images folder>`. Each file is copied only if its SHA-256 matches the catalogue, and `manifest.json` is rebuilt. `node scripts/product-images.js check` reports how many photos are present and verified.
3. Commit the images and the manifest, deploy (the installer publishes `assets/store/product-images/` too), done. URLs carry `?v=<checksum>`, so a changed photo is a new URL.
- To hide a photo, set `"publish": false` (with a `hold_reason`) in `db/product-images.json` and run `node scripts/product-images.js build`.
- Nginx must know `.avif` (`image/avif`, in `mime.types` since nginx 1.21); the Node app sets the type itself.
- The 8 records whose photo bytes are shared by different hardware models are held back until the manufacturer confirms the exact photo. The photos are review candidates, not a licence: 153 came from reseller listings, so get the manufacturer's or distributor's permission before relying on them.
