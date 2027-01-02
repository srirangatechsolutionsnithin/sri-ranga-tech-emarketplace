# Production checks: prove it works, then keep proving it

Commands assume the production VM and the repository at `~/sri-ranga-tech-emarketplace`. Nothing here changes data unless it says so.

## A. After every deploy (5 minutes)

1. **Deploy output.** `deploy.sh` must end with `Deployment healthy`. A `FAIL` line means stop and read it. An overdue backup is not a reason to roll back a healthy application; fix the backup instead (section C).
2. **Health.** `bash deploy/linux/healthcheck.sh` exits 0. From outside the VM: `curl -sI https://emarket.sri-ranga.com/healthz` returns 200.
3. **Containers.** `sudo docker compose ps` (or the project's compose command) shows `db` and `api` as healthy and `mail` running.
4. **Right version.** `sudo docker images srs-emarket` lists a tag matching the deploy time printed by `deploy.sh`; `git log -1 --oneline` matches the commit you meant to ship.
5. **Headers.** `curl -sI https://emarket.sri-ranga.com/ | grep -i "content-security-policy\|strict-transport\|x-content-type\|referrer-policy"` shows all four. Repeat for `/account/` and `/admin/`.
6. **Browser smoke test** (private window, phone and desktop, 2 minutes):
   - Storefront loads with the gold logo loader, then the catalogue. Search a SKU. Open a product page. No red errors in the console.
   - `/legal/privacy` (and the other legal pages) load.
   - Sign in to `/account/`: dashboard, Request a quote, add an item, confirm it is still there after reload (it is saved to the account, not the browser).
   - Sign in to `/admin/` as an administrator: each menu opens; Reports export a CSV.
7. **Customer journey, once, with a test customer:** register, verify by email, request a quote, staff sends a quotation, customer accepts, order appears. Check that each email actually arrives.

## B. Daily (2 minutes, or automate)

- `bash deploy/linux/healthcheck.sh --quiet; echo $?` is 0.
- `sudo journalctl -u sri-ranga-emarket-backup.service -n 20 --no-pager` shows yesterday's run succeeded.
- `df -h /var/lib/sri-ranga-emarket` has well over 5 GB free; `free -m` shows memory available.
- `sudo docker compose logs --since 24h api | grep -i '"level":"error"'` is empty or explained.
- Admin console: Audit, Compliance summary and any failed-login or account-locked alerts reviewed. Mail outbox has no stuck "failed" messages.
- An external uptime monitor (UptimeRobot, Better Stack or similar) watches `https://emarket.sri-ranga.com/healthz` every minute and alerts a person by SMS or email. Set this up if it does not exist; the VM cannot tell you when the VM is down.

## C. Backups (the last deploy showed one was 42 hours old)

1. Confirm the timer is installed: `systemctl list-timers | grep sri-ranga`. If absent, install it with the `--install-backup-timer` option of `deploy/linux/install.sh`.
2. Run one now and check it: `sudo bash deploy/linux/backup.sh`, then `bash deploy/linux/healthcheck.sh`. It must report "last successful backup: 0 h ago".
3. **Off-VM copy.** The backup currently says `BACKUP_REMOTE not set`: a lost VM loses every backup. Set an rclone or rsync target in `/etc/sri-ranga-emarket/install.conf`.
4. **Encryption.** It also says dumps are unencrypted. Set `BACKUP_GPG_RECIPIENT` and keep the private key off the VM.
5. **Restore drill, monthly.** Restore the newest backup into an empty scratch database with `restore.sh --from <backup-dir> --what db` (see its usage text) and confirm the row counts of `users`, `rfqs`, `orders` look right. A backup that has never been restored is unproven.

## D. Before relying on it for real customers

- Final legal text in `src/compliance/notices.js` (currently DRAFT) and the legal pages reviewed by counsel.
- Razorpay is not configured, so card payment is off; manual UPI and bank payment is the live path. Test that path with a real small payment.
- `SMTP_URL` warning: send a real email to Gmail and Outlook addresses; check inbox placement, SPF, DKIM and DMARC for the sending domain.
- Database TLS is off on the private Docker network only; the database publishes no port. Keep it that way; confirm with `sudo ss -ltnp | grep 5432` showing nothing on a public address.
- Firewall: only 80 and 443 (and SSH from known addresses) open to the internet.
- Two people can sign in as super administrator with two-step verification, and recovery codes are stored in the company password manager.
- The assets worker image is separate from the website. After catalogue or worker changes, rebuild it and run a full sync as the deploy output says.

## E. If something looks wrong

1. `bash deploy/linux/healthcheck.sh` and `sudo bash deploy/linux/diagnostics.sh` (collects state without secrets).
2. Application error: `sudo docker compose logs --since 1h api`.
3. Bad release: `sudo bash deploy/linux/rollback.sh` returns to the previous image. Database migrations are not reversed; do not roll back across a migration without reading `docs/DEPLOY.md`.
4. Data loss or corruption: stop writes, take a fresh backup of the damaged state, then restore into a scratch database first.

## F. Search presence: name and logo in Google

After deploying, from any computer:

```
curl -sI https://emarket.sri-ranga.com/favicon.ico | head -3                 # 200, image/x-icon
curl -sI https://emarket.sri-ranga.com/assets/store/sri-ranga-favicon-48-v1.png | head -3   # 200, image/png
curl -sI https://emarket.sri-ranga.com/assets/logo.png | head -3             # 200, image/png
curl -s  https://emarket.sri-ranga.com/robots.txt                            # ends with: Sitemap: https://emarket.sri-ranga.com/sitemap.xml
curl -sI https://emarket.sri-ranga.com/sitemap.xml | head -3                 # 200, application/xml
curl -s  https://emarket.sri-ranga.com/ | grep -o 'rel="canonical"[^>]*\|"@type":"Organization"'
```

Then in Google Search Console (add the domain property and verify it by a DNS TXT record): URL Inspection of `https://emarket.sri-ranga.com/`, then Request indexing; Sitemaps, submit `sitemap.xml`. Google chooses when to refresh the favicon (usually days to a few weeks after it re-crawls the home page), and the icon must be crawlable: `robots.txt` must not block it. The Rich Results Test on the home page should show a valid Organization.

## G. Legal and backups

* Backup configuration, encryption and restore drill: `docs/testing/BACKUP_SETUP.md`.
* Consent wording, legal requirements and open decisions: `docs/compliance/LEGAL_READINESS.md` (working paper; not legal advice).
