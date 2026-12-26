# OEM product documents and catalogue repair

Follow-up to merged PR #208. No schema migration, admin upload change, pricing update or destructive seed is required.

## Why a product popup could show no technical details

The public storefront has an embedded catalogue. The API and the server-rendered product pages use the production products table and require a matching active product. At the time of public read-only diagnosis on 2026-12-26, the API returned 67 active products and 22 services; 44 products matched the 343 embedded product identities and 23 were older/other product SKUs. The remaining 299 embedded SKUs were not present in the public active catalogue, and the withdrawn endpoint returned an empty SKU array. The specific Cisco CW9163E and D-Link DGS-1250-28X detail endpoints returned HTTP 404 with `{"error":"not_found"}`. The database itself was not accessed; use the audit below for authoritative current counts.

The storefront now requests an exact-model, build-versioned public technical snapshot independently of the commercial API. Four files stay under 200 KiB each; only the selected SKU's shard is fetched, once per session (with retries after a failure). The canonical OEM data still drives the API and product pages. Brand, model, section and SKU are checked before displaying technical facts. Existing confirmed staff attachments still come from the live record; the static files do not publish staff files, stock, prices or customer data.

## Manufacturer PDF coverage

- Before: 104 of 343 records linked a PDF; 239 did not.
- Added official PDF links to 230 of those 239 records, plus the actual WAX210 datasheet alongside its pre-existing user manual.
- After: 334 records link at least one manufacturer PDF; all 343 have an official technical/documentation source. New documents represent 109 distinct official PDF URLs, including product family sheets where they cover the relevant model.
- Verification: 99 distinct new files returned PDF bytes on retrieval, and the model or applicable product family was checked in the document text. Eight Cisco and two Dell PDF URLs rejected automated direct HTTP retrieval in the execution environment; official PDF content was independently located via web indexing, and Cisco documents were opened in the searchable PDF viewer. Keep the official online references as alternative sources. Links remain vendor-hosted rather than mirroring vendor files; vendors may move or restrict their documents later.
- Microsoft Business Standard/Premium with Copilot (with and without Teams): the manufacturer PDF compares the base plans, not the exact Copilot bundle. The current Microsoft India online plan comparison remains the authority for bundle inclusion and terms; no partner-only pricing slides are included.
- Hardware revisions and regulatory regions may differ. Use the exact ordering code and the marked revision in the PDF; do not infer a feature from another variant.

Nine remaining products did not have a verified stable standalone public OEM PDF URL: Teltonika RUT906, RUT956, RUTX11, RUTX50; Ubiquiti UCG-Ultra, UDM-Pro-Max, USW-Ultra, USW-Ultra-60W, USW-Ultra-210W. Their exact official specifications/download pages remain available. Old Teltonika PDF links returned 404; proposed Ubiquiti PDF URLs redirected to HTML. Do not substitute compliance certificates, reseller PDFs, or self-generated sheets.

## Follow-up: standalone pages and remaining document research (2026-12-26)

- Two more exact-model manufacturer-authored PDFs were retrieved from publicly indexed Wix document URLs, with HTTP 200, `application/pdf`, PDF signature and manufacturer/model/revision verified on the first page: RUT906 v1.13 (2026-02-10, 15 pages) and RUTX11 v1.41 (2026-02-26, 20 pages). These are dated manufacturer revisions, not a promise of the latest revision; keep the current official Downloads tab alongside each link. Only those two exact shared-CDN paths are permitted, not Wix as a general trusted domain.
- RUT956 and RUTX50: old manufacturer PDF URLs returned 404. Use the current official Downloads tab; its interactive manufacturer download does not expose a stable public PDF URL in the available research environment.
- The exact five Ubiquiti tech-specification pages returned HTTP 200; their server-rendered product data explicitly has `datasheet: null` while supplying online specs. Retain the online sheets, not reseller copies or generated PDFs.
- Original 343-product catalogue: **336/343** records with verified manufacturer PDF links; seven retain official online documentation or current downloads. Do not improvise direct links for those seven.
- After the concurrent Sophos catalogue expansion, the latest main contains 389 products (335 with a PDF before this change). This follow-up also adds verified official PDF documents for ten Sophos switch models (the manufacturer operating instructions include their exact port/PoE tables), AP6 420X (manufacturer operating instructions with technical specifications), and six Sophos Endpoint/EDR/XDR user/server listings (manufacturer product-family solution brochures/briefs, not licence-entitlement guarantees). All five additional Sophos PDF URLs returned HTTP 200, application/pdf, and readable product documentation. The obsolete Sophos Mobile datasheet returned 404 and was not added. Total: **354/389** product records have manufacturer PDF links; all 389 retain their official technical source. The remaining 35 use official online sources, including seven from the original nine.

Standalone product/index pages now load the actual shared storefront CSS, logo and hash-authorised theme bootstrap; their page-specific CSS only controls layout. No database or catalogue reconciliation is required for these visual/document-link updates.

## Production steps (after merge)

From your production checkout, first verify a clean working tree:

```sh
cd ~/sri-ranga-tech-emarketplace
git status --short
git switch main
git pull --ff-only origin main
sudo bash deploy/linux/update.sh --dry-run
sudo bash deploy/linux/backup.sh
sudo bash deploy/linux/update.sh
sudo bash deploy/linux/healthcheck.sh
```

Then audit the production database from the **new** running API image:

```sh
sudo docker exec sri-ranga-emarket-api-1 node scripts/catalogue-reconcile-missing.js
```

Review `missingBefore`, `missingSkus`, `inactive`, `identityConflicts`, and `extraActive`. Inactive and identity-conflicting SKUs require staff review and are never changed automatically. The script does not change or remove older product rows or services. If the missing entries are expected, apply:

```sh
sudo docker exec sri-ranga-emarket-api-1 node scripts/catalogue-reconcile-missing.js --apply
sudo docker exec sri-ranga-emarket-api-1 node scripts/catalogue-reconcile-missing.js
```

The second audit should report `missingBefore: 0` and ideally all current catalogue product identities matched. The apply transaction inserts **only** genuinely absent product SKUs with `ON CONFLICT(sku) DO NOTHING`, preserving all existing rows, price/stock/warranty decisions, document IDs, RFQs, quotations/orders, admin-created products and inactive products. It is idempotent; concurrent inserts are also protected. Do not run the ordinary overwriting seed or catalogue-refresh --apply for this repair.

Verify:

```sh
BASE=https://emarket.sri-ranga.com
curl -fsS "$BASE/api/v1/catalogue/SRTS-AP-CIS-CW9163E" | python3 -m json.tool
curl -fsS "$BASE/api/v1/catalogue/SRTS-SW-DLK-DGS-1250-28X" | python3 -m json.tool
curl -fsS "$BASE/assets/store/product-specifications-0.json" | python3 -c 'import json,sys; j=json.load(sys.stdin); print(j["schema"],len(j["products"]))'
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/products/SRTS-AP-CIS-CW9163E"
```

The two detail responses should be HTTP 200 with a populated `technical` object, and the full product page should be HTTP 200. In the browser, open CW9163E, check specs and the manufacturer PDF, add a product to a quote, check the full page and account catalogue. If a cached page is still visible, refresh and inspect the `emarket-build` meta. The `/api/v1/catalogue/<sku>/datasheet` URL is reserved for staff-uploaded files; an absent staff attachment still returns the intended 404. Manufacturer documents are the direct URLs inside `technical.documents`.

## Maintenance and verification

Update `db/product-specifications.json` with sourced exact-identity facts and then run:

```sh
npm run catalogue:sync-specifications
npm run check
node --test test/product-specifications.test.js test/catalogue-reconcile-missing.test.js test/storefront-csp.test.js test/storefront-build.test.js
```

Commit the four regenerated snapshots together with their source. `npm run check` also rejects stale public snapshots. PostgreSQL-dependent tests must run against a disposable test database (the existing harness resets its database); never point them at production.
