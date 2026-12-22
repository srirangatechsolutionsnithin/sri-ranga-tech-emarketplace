# Sri Ranga Tech Solutions website form notifications

The **Free Audit** and **Request a Quote** forms at sri-ranga.com send JSON to
`POST https://emarket.sri-ranga.com/api/v1/public/website-enquiry`. This route
accepts only the two production website origins, does not allow credentialed
CORS, validates length/consent/contact details and limits requests per IP.
It inserts an email in the existing outbox with a request-specific dedupe key.
The fixed recipient is `nithin@sri-ranga.com`; the optional visitor email is
only the Reply-To address. No SMTP credentials or arbitrary recipients reach
the browser. No account, RFQ, order or appointment is created.

The existing `scripts/send-mail.js` worker delivers the exact existing
`src/mailTemplate.js` HTML and plain-text template, including the embedded logo,
products banner, signature and details table. Formspree is still the main site's
native/no-JavaScript or unavailable-service fallback. It is not called after a
confirmed branded API acceptance; its notifications retain the old format.
If a primary response is lost after the database has accepted it, a fallback
notification can also arrive; the submission reference helps reconcile these.

## Rollout

1. Merge and deploy the eMarket backend change first using the existing
   production deployment procedure. No new database migration or dependency
   is needed (the existing outbox already has reply_to and dedupe_key). The
   same-origin eMarket enquiry API and its Formspree flow are unchanged.
2. Verify the existing API and mail worker are running and SMTP_URL / MAIL_FROM
   are configured server-side. Never put credentials in the website or source
   control. Check the API's preflight **without** creating an email:

   ```sh
   curl -i -X OPTIONS 'https://emarket.sri-ranga.com/api/v1/public/website-enquiry' \
     -H 'Origin: https://sri-ranga.com' \
     -H 'Access-Control-Request-Method: POST' \
     -H 'Access-Control-Request-Headers: content-type'
   ```

   Expect 204, Access-Control-Allow-Origin: https://sri-ranga.com and
   Access-Control-Allow-Methods: POST; no credentials header. Repeat with www.
3. Merge/deploy the companion main website PR. If the site host sets a
   Content-Security-Policy connect-src directive, allow the precise
   `https://emarket.sri-ranga.com` origin alongside existing sources.
4. Submit both forms with clearly marked internal test details. Verify the
   branded messages arrive in Nithin's mailbox (and Reply-To when email is given).
   The 202 response means the request is queued, not proof of SMTP delivery.
   Never run destructive database integration tests against production.
5. Confirm the Formspree fallback and Google Calendar booking still work. Review
   the homepage on mobile and desktop. Keep the existing fallback action active.

## Retention

The main website policy states enquiries that do not lead to business are kept
for 12 months. Include these outbox rows (prefix `main-website-enquiry:`), any
Formspree submissions and the business mailbox in the existing enquiry
retention/deletion procedure; the outbox currently has no automatic purge of
these entries. A privileged operator can periodically review them by
`created_at` and remove expired records under the policy, preserving records
that became business records where required. Do not purge other outbox messages.

## Tests

`node --test test/website-enquiry.test.js test/mail-template.test.js` uses a
mocked outbox, local HTTP server and the real template; it does not email anyone.
