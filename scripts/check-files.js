// Fails fast with a clear message if a file the app needs is missing from the checkout.  Run: npm run check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const required = [
  "legal/terms.html", "legal/privacy.html", "legal/refund-cancellation.html", "legal/shipping.html", "legal/pricing.html", "legal/contact.html",
  ".env.example",
  ".github/dependabot.yml",
  ".gitignore",
  "Dockerfile",
  "README.md",
  "account/account.css",
  "account/account.js",
  "account/basket.js",
  "account/enhancements.js",
  "account/index.html",
  "account/logo.png",
  "account/subnav.js",
  "account/trust.js",
  "account/team.js", "account/requirements.js", "account/prefs.js", "account/inbox.js", "account/assess.js", "src/assessment.js", "src/routes/assessment.js", "test/assessment.test.js", "migrations/039_network_assessments.sql",
  "admin/payments.js", "account/manualpay.js", "src/qr.js", "src/routes/manualpay.js", "migrations/043_manual_payments.sql", "migrations/down/043_manual_payments.down.sql", "assets/payments/upi-qr.png", "admin/orgs.js", "admin/assessments.js", "test/admin-assessments.test.js", "admin/pricehistory.js", "admin/reportschedules.js", "src/reportSchedule.js", "src/routes/reportschedules.js", "migrations/040_report_schedules.sql", "migrations/down/040_report_schedules.down.sql", "test/report-schedules.test.js", "migrations/041_org_private_history.sql", "migrations/down/041_org_private_history.down.sql", "test/org-join-existing.test.js", "admin/receipts.js", "src/routes/receipts.js", "migrations/042_goods_receipts.sql", "migrations/down/042_goods_receipts.down.sql", "test/goods-receipts.test.js", "test/assessment-org-sharing.test.js", "test/gst-register-lines.test.js", "src/routes/pricehistory.js", "test/supplier-price-history.test.js",
  "migrations/044_report_email_csv.sql", "migrations/045_report_schedule_names.sql", "migrations/047_report_names_brand.sql", "migrations/down/047_report_names_brand.down.sql", "migrations/down/045_report_schedule_names.down.sql", "test/report-schedule-names.test.js", "migrations/down/044_report_email_csv.down.sql", "test/report-email-csv.test.js",
  "migrations/048_customer_warranty_amc.sql", "migrations/down/048_customer_warranty_amc.down.sql", "src/routes/selfservice.js", "account/selfservice.js", "admin/selfservice.js", "test/customer-warranty-amc.test.js", "test/customer-warranty-amc-ui.test.js",
  "admin/admin.css",
  "admin/admin.js",
  "admin/enhancements.js",
  "admin/index.html",
  "admin/logo.png",
  "admin/subnav.js", "admin/shell.js", "admin/solution.js",
  "admin/trust.js",
  "assets/fonts/Caladea-Bold.ttf",
  "assets/fonts/Caladea-BoldItalic.ttf",
  "assets/fonts/Carlito-Bold.ttf",
  "assets/fonts/Carlito-Italic.ttf",
  "assets/fonts/Carlito-Regular.ttf",
  "assets/logo.png",
  "db/catalogue.json",
  "deploy/backup.sh",
  "deploy/docker-compose.prod.yml",
  "deploy/env.production.example",
  "deploy/nginx-marketplace.conf",
  "deploy/restore-verify.sh",
  "deploy/zap-baseline.sh",
  "docker-compose.yml",
  "docs/DEPLOY.md",
  "docs/SECURITY.md",
  "eslint.config.js",
  "migrations/001_init.sql",
  "migrations/002_documents.sql",
  "migrations/003_mail.sql",
  "migrations/004_payments.sql",
  "migrations/005_credit_notes.sql",
  "migrations/006_uploads_tickets.sql",
  "migrations/011_hardening.sql",
  "package-lock.json",
  "package.json",
  "scripts/check-files.js",
  "scripts/create-staff.js",
  "scripts/migrate.js",
  "scripts/seed.js",
  "scripts/send-mail.js", "scripts/test-in-docker.sh",
  "scripts/staff-codes.js",
  "src/app.js",
  "src/config.js",
  "src/credit.js",
  "src/mfaSecret.js", "src/securityAlerts.js", "test/security-alerts.test.js", "src/dbSession.js", "src/retention.js", "test/auth-limiters.test.js", "src/mailTemplate.js", "assets/logo-email.png", "assets/email-logo.png", "assets/email-products.png", "src/routes/enquiry.js", "test/enquiry.test.js", "test/rfq-staff-notice.test.js", "migrations/037_outbox_reply_to.sql", "test/mail-template.test.js", "src/stepUp.js", "scripts/set-user-active.js", "test/step-up.test.js", "test/step-up-integration.test.js", "migrations/014_account_active_and_reauth.sql", "scripts/redact-payment-payloads.js", "test/retention.test.js", "test/password-policy.test.js",
  "src/db.js",
  "src/documents/creditnote.js",
  "src/documents/invoice.js",
  "src/documents/issuer.js",
  "src/documents/pdf.js",
  "src/documents/quotation.js",
  "src/documents/words.js",
  "src/files.js",
  "src/gst.js",
  "src/mail.js",
  "src/payments.js",
  "src/security.js",
  "src/server.js",
  "sri-ranga-emarket.html", "assets/store/store.css", "assets/store/store-live.js", "assets/store/product-page.css", "src/productPages.js", "test/product-pages.test.js", "test/admin-nav-order.test.js", "assets/store/store-theme.js", "assets/store/store.js", "assets/store/store-nav.js", "assets/store/logo.png", "test/a11y-perf-guards.test.js", "account/shell.js", "design/ui-base.css", "scripts/sync-ui-base.js", "test/support/storefront.js", "test/storefront-csp.test.js", "test/ui-design-system.test.js", "test/storefront-build.test.js", "test/ui-contrast.test.js",
  "test/account.test.js",
  "test/admin.test.js",
  "test/api.test.js",
  "test/credit.test.js",
  "test/documents.test.js",
  "test/enhancements.test.js",
  "test/gst.test.js",
  "test/helpers.js",
  "test/payments.test.js",
  "test/security.test.js",
  "test/uploads.test.js", "test/mobile-ux.test.js", "test/mobile-nav.test.js"
];
const has = f => { try { return fs.statSync(path.join(root, f)).size > 0; } catch { return false; } };
const missingOf = list => list.filter(f => { try { return fs.statSync(path.join(root, f)).size === 0 && !f.endsWith('.gitkeep'); } catch { return true; } });
// The production Docker image holds only what the app runs (see the Dockerfile): no tests, docs, deploy scripts or design sources. Inside it, check just those files,
// and say plainly that the test suite belongs in a source checkout (it also resets the database it points at).
const RUNTIME_ROOTS = new Set(['src', 'scripts', 'migrations', 'db', 'assets', 'admin', 'account', 'legal', 'package.json', 'sri-ranga-emarket.html']);
const runtimeImage = !has('Dockerfile') && !has('test/helpers.js');
const list = runtimeImage ? required.filter(f => RUNTIME_ROOTS.has(f.split('/')[0]) && !/^scripts\/(check-files|sync-ui-base)\.js$/.test(f)) : required;
const missing = missingOf(list);
if (missing.length) { console.error('Missing or empty files:\n  ' + missing.join('\n  ') + '\nRestore them from the latest delivery zip, then run again.'); process.exit(1); }
console.log('All ' + list.length + ' required files are present' + (runtimeImage ? ' (runtime image: tests, docs and deploy files are not part of it).' : '.'));
if (runtimeImage && process.env.npm_lifecycle_event === 'pretest') {
  console.error('\nThe tests cannot run inside the production container: it has no test files, and they reset the database they connect to.\nRun them from the source checkout against a throwaway database, see "Running the tests" in README.md.');
  process.exit(1);
}
