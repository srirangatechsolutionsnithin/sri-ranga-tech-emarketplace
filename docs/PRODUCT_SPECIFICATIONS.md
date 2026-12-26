# Product specifications and manufacturer documentation

The public technical catalogue, `db/product-specifications.json`, supplements (does not replace) `db/catalogue.json` and the live commercial catalogue. It contains the existing product SKUs (389 at this review), not service entries. Each record has the exact catalogue brand, model and category, a set of technical facts and the official manufacturer document(s) used for reference.

## Data and review rules

- Use manufacturer domains or individually verified, exact manufacturer-authored document paths on a shared hosting platform only. `src/productSpecifications.js` validates protocol, document type, brand domain and exact SKU/brand/model/category identity before returning the record. Vendor URLs are user-initiated outbound links; no third-party scripts, iframes, live browser scraping or changes to CSP are required.
- The review date is the date of the research, not a lifecycle, stock, price or manufacturer guarantee. Manufacturer metrics are laboratory ratings; include the stated packet size, traffic mix, radio configuration, hardware revision and units where provided.
- A PDF is linked when a specific PDF URL was located. An official online datasheet, technical specifications page or revision-specific download page is distinguished from a PDF. Family data sheets may cover several SKUs; use the exact variant table. Never substitute third-party reseller sheets, undocumented numbers or PDFs from a different model. Some technical specifications are incomplete when no reliable model-specific figure was found.
- Confirm the model/revision, region, licensing, optional power supplies, transceivers and support on quotation. The category checklist is a procurement guide, not a statement of features present on every model.
- Staff-uploaded datasheets use the existing authenticated upload and public catalogue download routes. They remain the first document shown when present; their content is managed by staff. We do not mirror third-party PDFs into the repository.
- New or repurposed products without a matching technical record continue to work as before with no invented values.

## Implementation

The public single-product endpoint `GET /api/v1/catalogue/:sku` gains an additive `technical` field (or null). The list API, catalogue seed, quote request payloads, basket, prices, stock, migrations and staff administration are unchanged. Full product pages render the same technical facts server-side; the storefront dialog fetches only the selected SKU. No extra download is made on catalogue load. The UI hides facts on a mismatched identity, ignores stale responses and falls back to the existing product data if the API is unavailable.

## Update workflow

1. Check each model's official regional product page or specification sheet; keep notes on hardware revision and measurement conditions.
2. Update its entry in the JSON file; no commercial price source or personal/internal data belongs in this file.
3. Run `npm run check` and `node --test test/product-specifications.test.js test/catalogue-2026-12.test.js test/storefront-build.test.js test/storefront-csp.test.js test/storefront-ui.test.js`. Coverage checks validate structure, trusted domains, model identities, rendered facts and the quote workflow; they do not establish OEM link availability or certify an individual technical value. Review figures against the sources before releasing a new revision.
4. Follow the normal Linux deployment process (no new schema migration or seeding for this feature). Verify on staging with a switch, firewall, AP, router and software product; verify the existing quote basket, direct product-page link, manufacturer link and staff-attached PDF.

Manufacturer web pages can move. Recheck the source links and all relevant hardware revisions whenever a model is refreshed.
