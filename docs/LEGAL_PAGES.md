# Legal pages (Razorpay activation)

Six static pages live in `legal/` and are served at `/legal/<name>` (no extension): `terms`, `privacy`, `refund-cancellation`, `shipping`, `pricing`, `contact`.

- **Published by** `deploy/linux/lib/deployment.sh` (`publish_storefront` calls `publish_legal_pages`) to `$STOREFRONT_DIR/legal/`. Run `update.sh` after merging to install the new nginx `location /legal/` block and publish the pages.
- **Linked from** the storefront footer, the quote and audit forms (consent tick), the portal sign-up (required tick), the portal sign-in footer and the Orders "Pay now" note.
- **Placeholders** appear as highlighted `[...]` text (`<span class="todo">`). Fill them in, then run `npm run check:legal -- --strict`; it fails while any remain. Do this before submitting the site to Razorpay.
- **Invoices** keep "Goods once sold will not be taken back" and add a line pointing to the Returns Policy.
- Drafts are not legal advice; have a lawyer review before publication.

Verify after deploy: `curl -sI https://<host>/legal/terms` returns 200 with `content-security-policy`.
