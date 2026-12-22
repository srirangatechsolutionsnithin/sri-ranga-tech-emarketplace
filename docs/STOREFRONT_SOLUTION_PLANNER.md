# Storefront solution planning workspace

The eight Solutions menu items now have distinct deep links:

- `#solution-network`, `#solution-wireless`, `#solution-server`, `#solution-cctv`, `#solution-firewall`
- `#solution-small`, `#solution-growing`, `#solution-enterprise`

The existing `#tools` quick calculators, audit, catalogue and quote basket remain intact. The storefront uses its existing theme, typography, cards and CSP; the new scripts and stylesheet are included in the asset allowlist/build hash and published by the existing Linux deployment script. No database migration, external API key, AI provider, new dependency or payment change is required.

## Workflow

1. Choose a solution and enter actual site requirements. The numeric defaults are editable examples; enter all counts per site. Identical sites/floors are assumed. Generate a separate design for materially different sites.
2. Generate the **preliminary** suggestion. Review the metrics, formula assumptions, generic BOM quantities, security constraints, acceptance checklist and risks. Model selection and pricing remain subject to verified vendor specifications and quotation. Switch and Wi-Fi estimates are floor-rounded, and the CCTV, server, and NGFW estimates explicitly distinguish usable storage, raw storage, peak bitrate and security-enabled throughput.
3. Review logical, physical and representative-floor concept diagrams. Use the optional editor to move, add, rename, delete and connect components by keyboard/form controls or dragging. A room-name list produces illustrative room markers; the app does not parse free text as factual dimensions. PNG/JPEG/WebP blueprint backgrounds (one per project, 8 MB; decoded size constrained) are held in memory, not uploaded. Convert PDF/CAD plans to a raster image first. Position overlays manually. Diagrams are not RF simulations or CAD drawings; connections are conceptual, not installed state.
4. Export a branded PDF, editable Word DOCX or project JSON. The PDF uses the quotation/invoice palette and issuer identity, with a high-resolution raster page per A4 page (not selectable text); the Word document has editable text/tables and embedded diagram images. Exported images reflect editor changes; recompute sizing after requirement changes. JSON contains validated inputs, diagrams and notes but excludes the private blueprint; reopen and reselect the blueprint if needed. No persistence of the full project in local storage, and no automatic upload. Users can send a saved JSON to an authorised Sri Ranga team member who can reopen the same public editor.
5. Continue to engineering review: this writes a short-lived, same-tab draft into session storage and opens My Account → Requirements. The customer explicitly reviews/imports and submits through the existing authenticated requirement workflow. It expires after two hours and is cleared after successful submission or manual discard. Nothing is automatically posted. A PDF under the existing 5 MB attachment limit can be attached using the existing requirement document feature. A larger report is shared by an agreed secure method instead; do not relax upload limits. Alternatively use the existing audit or quote notes. Quote-note handoff stores only the compact sizing summary, and never adds products to the basket or creates a quote automatically.

Existing specification approval, site survey, technical review, proposal acceptance and RFQ gates are unchanged. There is no claim of a certified design, vendor partner entitlement, confirmed SKU, exact pricing or AI-generated architectural inference.

## Validation

Run `node --test test/storefront-solutions.test.js` in the repository. Also run the full existing suite from a source checkout against a disposable test database, never the production DB.

Manual staging checklist:
- Open each of the eight deep links directly, via the menu, via history/back and on mobile; switch theme.
- Generate each mode with real values, verify floor/site totals, zero/invalid numbers, and open assumptions.
- For a multi-site project, move nodes with mouse/touch and X/Y inputs, add/remove nodes and links; generate again and confirm overwrite warning.
- Load a small raster blueprint, verify corrupt/unsupported and oversized files are rejected; export PDF/DOCX/JSON, validate the PDF pages and open Word; import the JSON and verify editable geometry.
- Edit a requirement after generating, verify exports/handoff are blocked, then regenerate.
- Verify fresh quote basket contents stay unchanged, estimate notes can still be added, audit form works, and My Account → Requirements shows the draft only after explicit handoff. Test both authenticated and signed-out customers on staging; submit one disposable test requirement and verify normal gates and attachment behaviour.
- Deploy the normal Linux update process with new files, verify the stamped asset URLs return 200 with the correct types and no CSP errors. Run catalogue, sign-in, support, quotation and cart smoke tests. Roll back using the existing deployment procedure if any regressions appear.
