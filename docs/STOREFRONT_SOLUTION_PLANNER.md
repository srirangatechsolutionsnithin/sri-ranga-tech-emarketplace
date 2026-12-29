# Storefront solution planning workspace

The eight Solutions menu items now have distinct deep links:

- `#solution-network`, `#solution-wireless`, `#solution-server`, `#solution-cctv`, `#solution-firewall`
- `#solution-small`, `#solution-growing`, `#solution-enterprise`

The existing `#tools` quick calculators, audit, catalogue and quote basket remain intact. The storefront uses its existing theme, typography, cards and CSP; the new scripts and stylesheet are included in the asset allowlist/build hash and published by the existing Linux deployment script. No database migration, external API key, AI provider, new dependency or payment change is required.

## Workflow

1. Choose a solution in the storefront Solutions menu (no duplicate solution navigation in the planner). The Requirements / Analysis / Design / Export & review tabs follow the quotation request wizard: only one panel is visible; later steps are locked until the previous step is completed. Review requirement categories one at a time. The numeric defaults are editable examples; enter all counts per site. Identical sites/floors are assumed. Generate a separate design for materially different sites. Invalid fields are revealed even if they are in another category. Changing requirements relocks downstream steps until analysis is regenerated.
2. Generate the **preliminary** suggestion. Review the metrics, formula assumptions, generic BOM quantities, security constraints, acceptance checklist and risks. Model selection and pricing remain subject to verified vendor specifications and quotation. Switch and Wi-Fi estimates are floor-rounded, and the CCTV, server, and NGFW estimates explicitly distinguish usable storage, raw storage, peak bitrate and security-enabled throughput.
3. Review logical, physical and representative-floor concept diagrams. The suggested designs use local network-device symbols, logical/physical links and labelled floor zones. Open Edit diagram for the dotted workspace, zoom and pan, Select/Pan/Connect/Room/Rectangle/Wall/Door/Window/Dimension/Line/Text tools, an icon library, an object properties inspector, and editable labelled cable/fibre/wireless/VPN links. Add, duplicate, reposition or delete components and annotations; use Undo/Redo (up to 30 changes per view) and switch views without losing edits. The room-name list produces illustrative zones and grouped device markers; the app does not parse free text as factual dimensions. PNG/JPEG/WebP blueprint backgrounds (one per project, 8 MB; decoded size constrained) are held in memory, not uploaded. Convert PDF/CAD plans to a raster image first. Position overlays manually; optional known-width alignment is available for a scaled floor. Default diagrams remain conceptual, not installed state. Optional visual-floor engineering overlays and CAD draft exchange are described below.
4. Export a branded PDF, editable Word DOCX or project JSON. The PDF uses the quotation/invoice palette and issuer identity, with a high-resolution raster page per A4 page (not selectable text); the Word document has editable text/tables and embedded diagram images. Exported images reflect editor changes and deliberately omit the editor dots and active selections. Recompute sizing after requirement changes. Version-1 project files from the original planner still import; the optional drawing shapes and link styles are validated and included in newly saved JSON. JSON contains validated inputs, diagrams, custom raster icons and notes but excludes the private blueprint; reopen and reselect the blueprint if needed. No persistence of the full project in local storage, and no automatic upload. Users can send a saved JSON to an authorised Sri Ranga team member who can reopen the same public editor.
5. Continue to engineering review: this writes a short-lived, same-tab draft into session storage and opens My Account → Requirements. The customer explicitly reviews/imports and submits through the existing authenticated requirement workflow. It expires after two hours and is cleared after successful submission or manual discard. Nothing is automatically posted. A PDF under the existing 5 MB attachment limit can be attached using the existing requirement document feature. A larger report is shared by an agreed secure method instead; do not relax upload limits. Alternatively use the existing audit or quote notes. Quote-note handoff stores only the compact sizing summary, and never adds products to the basket or creates a quote automatically.

Existing specification approval, site survey, technical review, proposal acceptance and RFQ gates are unchanged. There is no claim of a certified design, vendor partner entitlement, confirmed SKU, exact pricing or AI-generated architectural inference.

## Validation

Run `node --test test/storefront-solutions.test.js test/storefront-solution-wizard.test.js` in the repository. Also run the full existing suite from a source checkout against a disposable test database, never the production DB.

Manual staging checklist:
- Open each of the eight deep links directly, via the menu, via history/back and on mobile; switch theme.
- Generate each mode with real values, verify floor/site totals, zero/invalid numbers, and open assumptions.
- For a multi-site project, verify the tab gates and Back/Continue at desktop and phone widths, move nodes with mouse/touch and X/Y inputs, add/duplicate/remove icons, draw rooms/walls/lines/text, edit link styles and labels, use undo/redo, zoom/pan; generate again and confirm overwrite warning.
- Load a small raster blueprint, verify corrupt/unsupported and oversized files are rejected; export PDF/DOCX/JSON, validate the PDF pages and open Word; import the JSON and verify editable geometry.
- Edit a requirement after generating, verify exports/handoff are blocked, then regenerate.
- Verify fresh quote basket contents stay unchanged, estimate notes can still be added, audit form works, and My Account → Requirements shows the draft only after explicit handoff. Test both authenticated and signed-out customers on staging; submit one disposable test requirement and verify normal gates and attachment behaviour.
- Deploy the normal Linux update process with new files, verify the stamped asset URLs return 200 with the correct types and no CSP errors. Run catalogue, sign-in, support, quotation and cart smoke tests. Roll back using the existing deployment procedure if any regressions appear.

## Scaled floor and enhanced canvas

- The canvas has no internal scrollbars: the board and inspector keep the same fixed height on desktop; they stack on narrow screens. Longer inspector controls scroll independently without stretching the canvas. The icon library is paged, and the planner step, requirement category, architecture view and inspector tabs stack vertically on phones. The storefront's global navigation and other screens are unchanged.
- Wheel/trackpad scrolling while over the editing canvas zooms around the pointer (75–800% relative to Fit). Use two fingers to pinch/pan on touchscreens, the Pan tool (or middle mouse button) to move the camera, or the plus/minus/Fit buttons. Focus the board for keyboard zoom (+/−/0) and arrow-key pan. Zoom changes the viewport only; PDF/Word still render the full plan with no dot grid, glow or selection outline.
- Drag any built-in or uploaded icon from the library onto the board; drop coordinates account for zoom and pan. Tap/click to insert without dragging, including keyboard access. Use Properties to change its label/type/artwork and coordinates. The custom artwork library is per diagram (12 icons maximum). Upload a PNG, JPEG or WebP of at most 2 MB; image signatures and decoded size are checked and the raster is normalised to a 48×48 RGBA thumbnail, preserving alpha and aspect. SVG, URLs, HTML and arbitrary data URIs are not accepted. The bounded inert pixels are saved in editable JSON and the report images. Removing artwork from the library preserves any nodes and links using it, restoring their standard icon after confirmation; Undo restores artwork and references. No upload is sent to the server.
- Floor width and depth derive from the supplied floor width and area, with a uniform metres-to-drawing-units ratio and aspect-correct envelope. Generated room-name zones are approximate and marked as such. In the Floor panel add a Room by left/top offset and width/depth in metres, or draw one directly, then edit dimensions in Properties. A suggested zone can be converted to a measured Room. Rooms must have positive area and fit within the envelope; walls, doors, windows and dimension lines remain independently editable drawing objects. Door swing/window symbols and dimension annotations are schematic. Exact room dimensions are only as reliable as the customer measurements. Overlapping rooms and device markers may need manual adjustment; no architectural survey, RF prediction, code compliance or automatic blueprint calibration is performed. Legacy projects remain unscaled until the user explicitly enables metre scale, which fits their approximate geometry to the supplied envelope without dropping nodes or connections.
- Project version 1 remains supported. Optional per-diagram icon dictionaries, validated node artwork references and visual floor scale are preserved, subject to the existing 1 MB import cap and object limits. Blueprints remain excluded. The floor plan reports metre dimensions in both the drawing and the document schedules; JSON contains editable geometry. PDF and Word are still concept documents with embedded drawing images.

Additional staging checks: drag a palette icon into a zoomed/panned view; change its artwork, undo/redo and reopen saved JSON; try corrupt/oversize/SVG artwork; add exact rooms and reject zero/overflow dimensions; draw doors/windows/dimensions; inspect final PDF/DOCX at full-page zoom; verify 390px and tablet navigation, touch pinch, pan, keyboard controls and matched editor card heights. 

## Canvas interaction and connection anchors

- In Edit diagram, Select mode pans the entire canvas when dragging empty space (including room interiors and the area outside the original drawing). Drag a component body to move it, or a room border/title to move its geometry. Pan mode, middle mouse, focused-board Space+drag, arrow keys, wheel/trackpad zoom, touch pinch and Fit remain available. Camera changes never move or rescale the stored drawing. Escape cancels an unfinished connection or drawing gesture.
- The entire viewport uses the same cream base and a continuous camera-anchored dot grid. The drawing is composited transparently, so moving or zooming it cannot expose a contrasting rectangular sheet. The editor grid, link previews, eight handles, selection and glow are not in exported PDF/Word images.
- All components have eight perimeter connection points: top-left, top, top-right, right, bottom-right, bottom, bottom-left and left. Drag a point to another component's point or click the start then click the end. The draft line follows the pointer. Clicking another point on the same component or pressing Escape cancels it. An existing auto-routed generated link is attached to the selected points (preserving its label/style); after that, distinct anchor pairs can represent separate connections. Exact duplicate anchor pairs, including reversed endpoints, are rejected. Edit selected points and connection type/label using Links; choose Automatic to restore automatic endpoint selection. Links remain attached when components move, and optional anchor IDs persist in project v1, undo/redo and reports. Default schematic routing avoids endpoint boxes where practical. The optional visual-floor Engineering mode estimates clearance-aware cable routes against explicit walls and approved passages, as described below.
- The board and inspector have fixed responsive heights, not content-driven heights. Insert drawing opens a dedicated Drawing tools panel; Links has separate Edit/Add views. The canvas never scrolls. A long control form can scroll within the fixed inspector content area on smaller screens without changing either card's placement or canvas size. On mobile the board and inspector are stacked.
- In Custom icons, artwork uploaded in one diagram may be copied into another without uploading it again. The same 12-per-diagram limit, inert pixel validation, undo/redo and local-only handling apply.
- Optional reference blueprint alignment: once a scaled floor and raster image are loaded, enter the known physical width of the *entire image*, its left/top offsets in metres, and 10–100% opacity. The image aspect ratio is preserved, depth is calculated and out-of-envelope placements rejected. Fit image restores the approximate centred fit. The image and its placement stay in memory and are not saved in JSON; PDF/Word show the actual aligned image with an explicit user-supplied/unverified alignment note. This is manual calibration, not automatic blueprint recognition. Measured-room overlaps are flagged in Floor and the report; the customer can intentionally retain them for review. They are not inferred building walls or RF coverage.

## Optional draft floor engineering (all eight solutions)

This initial engineering workflow remains supported; the later CAD vector editing and refined engineering section describes the additional capabilities and supersedes its original routing, tracing and CAD-import limits.

The visual floor now has an **Engineering** inspector tab. Turn on either independent analysis or both and Apply engineering settings. These tools are opt-in, use the customer-supplied metre envelope and work offline; they do not change the original sizing, quote inputs, order data, logical/physical diagrams or BOM. The existing visual topology remains the default when routing is disabled. Analysis settings and accepted walls persist in the editable version-1 JSON, including undo/redo. Unaccepted raster candidates are transient; they do not enter JSON, PDF, Word or DXF.

- **Cable routing:** only explicit Wall segments block routes. Suggested rectangles, measured-room boxes, Doors and Windows are not automatically obstacles or traversable openings. Draw a Passage along the same wall and confirm it is an approved cable opening; the drawing tool snaps its endpoints to the wall. The analysis accepts collinear/overlapping passages within 5 cm of the wall line. Check unmatched passage warnings and wall thickness/clearance on site. For Cable (including legacy unspecified-style links) and Fibre links, the engine tests a direct clear segment, then searches a bounded 40-cell-long-axis grid and simplifies the path only when the replacement segment remains clear. It measures centre-to-centre horizontal route length, plus the user-entered percent allowance, flags the customer-entered copper review threshold, and lists unresolved/outside-floor endpoints instead of drawing a misleading straight cable. Wireless/VPN links are excluded. Totals exclude unresolved links; these are not the equipment BOM. Grid resolution can miss narrow feasible paths, and the estimates do not model cable tray paths, height, obstructions not drawn, bending/containment, electrical separation, fire stopping, patch cords or vendor channel limits. Confirm the routes and installation with a qualified site engineer. The default 90 m review threshold is an editable planning assumption, not a cable certification.
- **Wireless:** explicitly place Access point markers inside the envelope; each marker represents one AP for coverage modelling, not an automatic expansion of its label or inventory. The indicative strongest-signal model uses a 1 m free-space reference (32.4 + 20 log10(f in MHz) − 60 dB), a user-supplied log-distance indoor exponent and the entered loss for each explicit wall crossing (aligned passages are treated as openings). EIRP, frequency, loss, slope and signal target are configurable. Sampling is bounded to 36 cells on the longest axis. Green means at/above the entered target, amber within 10 dB below, red more than 10 dB below. Percentage is sampled floor area, not user capacity or a service guarantee. No AP inside the floor means no estimate; no confirmed walls means an open-floor assumption. Interference, channel width, device capability, multipath, antenna orientation and capacity/roaming are not simulated. Validate with predictive modelling and an actual RF survey before installation.
- **Blueprint tracing:** upload a raster, apply the known full-image width and offsets first, then Find candidate lines. The local bounded 640-pixel heuristic looks for long dark horizontal and vertical strokes, not rooms, walls, dimensions or doors semantically. Each numbered orange candidate is unchecked initially; inspect the image and select only verified wall segments, then Add selected walls. Undo the batch if needed. False positives, double walls, missing diagonal or light lines and incorrect scales are possible. Changing alignment, removing/replacing the image, clearing the preview or resetting the design discards unaccepted lines. Nothing is sent to a remote service.
- **Export:** PDF and Word include enabled engineering overlays, a colour legend and a draft schedule with settings, unresolved/review flags and estimated lengths. Word text/tables remain editable; use JSON for fully editable diagrams. A separate CAD floor DXF export creates R2000 (AC1015) editable LINE/TEXT geometry with metre units: envelope, annotations, walls/rooms/passages, device markers and enabled route estimates. Unresolved routes are omitted; without routing, conceptual connections use a distinct SCHEMATIC_LINK layer. Screen coordinates are converted to CAD's bottom-left origin; no raster, heatmap, custom artwork, editor dots or selection handles are embedded. DXF is a draft interchange file, not DWG/BIM, a native CAD editor, a surveyed construction drawing or a signed/certified design. No CAD import is added; use JSON for reopening in the storefront.

Test on staging: generate a floor, toggle each model, add a full-span Wall and observe a formerly clear cable become unresolved, draw an approved Passage and verify a clear path or a review warning. Move AP markers and change wall attenuation/target; compare the legend and sampled area. Try no AP, no walls, an unmatched passage and out-of-envelope markers. Align a simple raster, verify candidates are not accepted by default, select and add a line, undo/redo and reopen JSON; check the raster and rejected lines were omitted. Export and open DXF in CAD (metre units and separate layers); check PDF/Word schedules and clean diagrams. Repeat at phone width and verify the canvas does not scroll or change height when opening Engineering.

## CAD vector editing and refined engineering analysis

The visual-floor workspace includes **Import editable CAD floor (DXF)** below the board. It is completely client-side and uses the same branded controls, fixed-height editor, pan/zoom, object selection, Properties, drawing types, undo/redo and version-1 JSON saves. No server file upload, new runtime dependency or catalogue/pricing effect is introduced.

1. Export the desired floor from CAD as a 2D ASCII DXF, at most 2 MB. The bounded parser handles model-space LINE, LWPOLYLINE (including bulges), legacy 2D POLYLINE/VERTEX, ARC, CIRCLE, TEXT/MTEXT and simple local INSERT blocks with translation, rotation and scale, up to four nested levels. Paper space, non-default extrusion, non-planar/mesh entities, unsupported entities, external references, recursive/array INSERTs and unsupported layer names are skipped and reported. Curves are approximated by line segments (up to 36 per curve); text becomes plain anchored annotations; styling, rotation of text, CAD constraints, hatches, dimensions, 3D solids, Xrefs, DWG, binary DXF and BIM are not losslessly imported. Keep the original source and convert complex designs to a simplified floor/layer export. The parser bounds input to 50,000 group pairs, 10,000 expanded entity visits, 80 layers and 3,000 preview entities; it never fetches an external reference.
2. Confirm original units (mm, cm, m, inches, feet; detected from supported INSUNITS when available). Choose relevant layers; vector strokes initially map to neutral Line and require explicit classification as a verified Wall, approved Passage, Window or Door. Text remains Text. Selected-layer bounds are translated to the chosen left/top offsets of the supplied floor with CAD Y reversed into screen Y; **no stretching or automatic scale change**. Preview actual metric dimensions, inspect orange temporary geometry and choose Add editable geometry. If it does not fit, adjust requirements or choose another subset/offset; do not shrink a real-scale CAD plan just to fit the board. Maximum 300 objects in the visual floor (logical/physical limits remain 100). Optional replacement affects previously imported CAD objects only, never the planner's original zones, equipment or links. Cancel and reset discard the preview.
3. Select accepted geometry and edit coordinates precisely in metres, change its role/label, drag, duplicate/delete or undo the import as a single operation. Source layer metadata is retained in JSON and an identifier derived from the original layer/type in DXF export. Export converts the edited geometry to the current metre-based AC1015 LINE/TEXT model; source entities, dimensions, styles, blocks and curves are not preserved as native CAD object classes. Importing a planner DXF requires excluding any outside-envelope annotations (for example the draft title) and deciding which layers are meaningful. For original/edited native CAD exchange beyond this supported subset, use CAD software; JSON retains planner-specific semantics, RF assumptions and component icons.
4. The blueprint stroke finder now scans multiple orientations in 15° increments, merges parallel raster runs and suppresses nearby shorter duplicates. Enter stroke sensitivity, minimum stroke length percentage and optional light-on-dark polarity. Review detected candidates individually after known-width calibration. The method does not infer semantic rooms, text, doors, thickness or actual construction dimensions; diagonal strokes between sampled angles, noisy scans and parallel wall edges can still be missed/duplicated. No image is sent to an AI provider.
5. Cable estimation uses a distance-weighted eight-neighbour A* grid (48 cells along the longest axis) with explicit aligned passage midpoints so narrow openings are not automatically lost at grid resolution. Every edge and smoothed segment is checked for clearance; wall thickness contributes half its entered value on each side of the wall centreline. The new Obstacle drawing represents a filled axis-aligned no-cable rectangle, independent of RF attenuation. Set a total rise/drop allowance per link and percentage slack. Schedules distinguish planar length, estimated bends and length with allowances. Paths are estimates; narrow passages or real cable-tray/ceiling routes can still require manual design. Threshold review is not certification. Large barrier/obstacle networks fail visibly with a geometry-limit review warning instead of silently omitting obstacles.
6. RF retains the one-metre free-space reference and log-distance model. In Properties set wall-specific loss/thickness and AP-specific assumed EIRP; the latter falls back to the global setting. The additional height difference changes the assumed path distance; a calibration offset adjusts the predicted RSSI. Set assumed noise floor and SNR target. Select strongest RSSI, assumed SNR or second-strongest AP RSSI (redundancy) heatmap. Results show RSSI target area, assumed SNR target area, second AP target area and sampled signal range. Report includes overrides and parameters. Sampling is capped by geometry complexity (up to 36 cells along the longest axis); coverage is sampled, not a service guarantee. Noise is user-supplied rather than a simulated interference/channel model; no actual RF measurements, ray-tracing, regulatory compliance, channel assignment, interference or client capacity validation is performed.
7. Component library, engineering/Properties inspector and CAD layer review use the storefront's shared gold glass scrollbar and its fallback. The canvas still has no scrollbars and maintains the same uniform background, panning, wheel/pinch zoom and clean exported diagrams. New controls use existing form/card tokens and the same mobile layout.

Staging checks: import a millimetre DXF with nonzero origin, closed polyline, curved segment, nested block and unsupported entity; confirm preview extent matches CAD, reject a too-large placement, change layer roles, add CAD geometry, edit metre coordinates and wall properties, undo/redo and reopen JSON. Verify an exported DXF in a CAD tool and compare source approximation, selected layers and dimensions. Confirm new cable routing avoids a filled Obstacle, flags blocked passages and includes the rise/drop allowance. Verify a second AP and per-wall loss produce expected RSSI/SNR/redundancy changes, and test no AP/no walls and geometry limits. Test image tracing on rotated and dark floor plans, both light/dark themes and phone-width inspector scroll. Existing quote, requirement handoff, admin Photos, asset approval and product-gallery workflows need their normal staging smoke checks, unchanged by planner edits.

## Height-aware draft engineering and IFC4 coordination

This revision extends the prior CAD and engineering workflow, rather than replacing it. All eight solutions use the same editor and the same project v1 format. The original Sri Ranga toolbar has labelled vector icons with existing button states and responsive layout; the two-dimensional board, direct manipulation, undo/redo, camera, custom icons and quote workflow remain authoritative.

- **IFC4:** in Floor layout, open Import editable CAD / BIM floor and supply an ASCII IFC4 STEP file (2 MB, 12,000 entities, bounded tokens and reference depth). The parser accepts a single project's explicit SI metres/centimetres/millimetres, rectangular vertical extrusions rooted at a storey datum, local placement chains with upright axes, walls (including rotated straight walls), axis-aligned spaces and axis-aligned building-element proxies. It does not load external references, meshes, complex profiles, sloped/raised geometry, openings, doors, windows, cables or arbitrary IFC entity data as editable objects. Unsupported recognised element types are listed for review. Select one storey and preview actual extents and positions before adding. Building-element proxies default to reference lines: explicitly classify only known obstructions. Imported objects are editable measured geometry, not round-trip preservation of IFC GUIDs, relationships or native authoring parameters. The IFC4 export creates a new single-storey coordination model with rectangular extrusions of walls/rooms/obstacles and 3D cable axis polylines where successfully calculated. Floor height/thickness defaults are assumptions; a wall without explicit thickness exports as 0.1 m. Labels are plain ASCII in STEP output; original model metadata and curved objects are not retained. Use the JSON project for complete planner editing. Proprietary binary DWG and native RVT are not implemented: convert locally in an authorised CAD/BIM application to ASCII DXF or supported IFC4. No server upload, CAD SDK, paid API or new production dependency.
- **Blueprint feature suggestions:** after manual image calibration, use Suggest rooms and openings. A bounded multi-angle stroke scan proposes walls; flood-fill identifies enclosed rectangular regions, and collinear stroke endpoints suggest possible gaps. All proposals start unchecked, require review, and are shown as temporary numbered previews. A suspected opening becomes only a labelled line, never an approved Passage. The heuristic cannot infer room usage, material, structural intent or certified dimensions; unclosed/complex rooms may be missed, and furniture/text can lead to false positives.
- **RF interference:** optionally enable overlapping-channel interference, set default frequency, width, activity, assumed noise and target SINR, and override these values per AP in Properties. The strongest AP is treated as serving; other AP powers are summed in linear units, weighted by rectangular channel overlap and interferer activity. The map can show RSSI, assumed SNR, redundancy or indicative SINR. This is not measured interference, a channel assignment recommendation, contention/airtime, capacity, multipath or antenna radiation simulation. Use actual AP settings and validate with a predictive/onsite survey and local regulatory constraints.
- **3D cable routing:** enable routing and height-aware tray routing. Enter ceiling, tray, default device and optional measured wall/obstacle/device heights. The bounded horizontal search runs at the configured tray level, avoids wall/obstacle extents that intersect the clearance band and checks vertical approaches. The calculation includes actual vertical transitions, extra allowance and slack. Unresolved/above-ceiling endpoints are flagged; totals exclude them. Approved passages are still full-height assumptions and must be confirmed. This is a single-floor tray-plane approximation, not arbitrary 3D collision detection, multi-floor routing, penetrations, conduit fill, bend radius or installation approval. The separate isometric review is read-only; edit on the normal floor board, and export JSON/IFC or the branded PDF/Word report with a review image. Only approved Wall/Obstacle geometry is used; room boxes and decorative markers are not physical barriers.
- Staging: compare known-size IFC and DXF with source files; test selected storey, units, unsupported geometry and preview cancellation; confirm wall thickness/height/room measurements and JSON undo/redo; use two equal-power same-channel APs then non-overlapping channels; check a route blocked by a full-height wall and allowed above a low partition, blocked vertical approach, and copper review threshold; verify the read-only 3D review, branded downloads, no editor dots in exports, and mobile light/dark layout.

### Purpose-based office proposals and engineering refinements

The Floor layout view now starts new proposals with an editable office programme instead of identical room boxes. The entered floor width/depth and room-use description determine a circulation spine, unequal room dimensions, proposed partition segments, doors/windows and schematic furniture footprints. The room schedule shows intended area versus actual allocated area and flags shortfalls. Allowances (e.g. 6 m² per open workstation, 12 m² for a small meeting or private office, 24 m² for a larger meeting, 12–18 m² for reception) are illustrative early-stage planning assumptions informed by space-planning guidance, not Indian statutory minima; site measurements, accessibility, fire/egress, building services and local requirements must be checked by the relevant professionals. Door swings, furniture and suggested partitions are conceptual. Dimensions are editable and room rectangles and walls remain independent drawing objects, not linked parametric building elements.

- **Editing:** the floor toolbar uses grouped icon-only buttons with Sri Ranga theme colours, hover/focus tooltips, accessible names and a visible current-tool hint. Pan, zoom, connect, room/wall/dimension tools and undo/redo remain available. Selecting a measured drawing reveals resize handles (line endpoints or corners), and individual equipment markers retain eight contextual connection handles. Toggle snapping (0.1 m and nearby geometry) and orthogonal wall drawing; add and resize furniture separately. Rebuild proposed floor explicitly confirms replacement of floor drawing annotations (including previously imported geometry), keeps equipment and links, and is undoable. Existing projects reopen without regenerating their drawings.
- **RF and routing review:** proposed partitions remain unconfirmed and are excluded from engineering barriers by default; confirm individually in Properties or opt into including them for preliminary modelling. Doors/windows do not authorise cable passages. Furniture is not a routing or RF barrier. Verify actual materials, locations and dimensions.
- **Channel assistance:** supply permitted frequency centres and a channel width explicitly; preview a deterministic overlap/interference score and proposed settings for up to 24 individual same-floor AP markers. Apply only after review; undo is available. It does not select legally authorised channels automatically, configure hardware, model airtime or guarantee improvement. Verify country rules, hardware, supported widths and measured interference.
- **AP placement assistance:** preview a bounded candidate search using the entered coverage target, room-use weights, wall loss and obstacle clearance. It preserves existing AP count, considers at most 24 ungrouped same-floor APs, and reports predicted coverage before and after. Apply and undo explicitly. The model is preliminary, not a measured survey, capacity calculation or guaranteed optimum; it cannot discover real interferers, mounting restrictions or cable/power availability. Confirm placements and constraints on site.
- **3D review:** the existing height-aware cable preview can be rotated by azimuth; it is still read-only and single-floor. PDF and Word contain the draft room programme, with clean diagram images; DXF and IFC preserve proposed wall distinctions where supported. JSON remains the complete editable planner interchange. Native binary DWG/RVT, full parametric BIM authoring, semantic OCR, measured/multipath RF, multi-floor arbitrary 3D obstacle routing and live 3D editing still require dedicated engineering and validation.

Staging checks: compare a newly generated small and growing office, test actual room dimensions and shortfalls, resize a room and undo, inspect contextual connection handles and toolbar tooltips at desktop and phone widths, reopen a legacy JSON and a newly generated project, verify proposed partitions are opt-in for analysis, preview/apply/undo AP and channel suggestions, rotate the tray preview, and open each downloadable format. Verify the quote handoff and product catalogue remain unchanged.

### Shared-grid editing, semantic blueprint text and multi-floor routing

The following enhancements are optional. Version-1 editable JSON remains compatible with older drawings; the new `visual.parametric` flag and optional `visual.building` object are validated, and are included in undo/redo. No new backend service, database migration, external upload, runtime package or CSP relaxation is required.

**Linked architectural editing.** In Floor, enable **Keep aligned room edges and partitions linked**. Choose a Room, classified programme Rectangle or orthogonal Wall. Adjust the selected room dimensions or wall endpoints in Properties, or use the existing drag/resize interaction. The engine maps coincident rectilinear grid lines across the working floor and interpolates aligned doors/windows and dimensions between them. The envelope is locked; edits that would cross or collapse neighbouring grid lines, split a shared wall axis or exit the envelope are rejected atomically. All collinear aligned grid geometry can move, including disconnected elements on the same grid line. Inspect the result; this is shared-grid parametric editing, not a full constraint solver, automatic polygon/topology reconstruction, or native CAD/BIM authoring. Non-architectural objects, furniture, devices, and their connections remain unchanged. Modified walls and rooms are marked proposed; any changed approved cable Passage is downgraded to a review annotation, not an authorised penetration. Confirm changed geometry again. Disable linked editing for free independent drawing; undo restores the entire previous drawing.

**Blueprint text.** Open the blueprint panel and manually calibrate the reference image. Draw/accept room geometry first if you want names associated with existing rooms. **Recognise text on this device** uses the browser's native TextDetector only when it is actually available (experimental/platform-dependent; not available in many common browsers). For a reliable local fallback, use Tesseract OCR or any compatible single-image TSV exporter on the exact original raster, for example:

```sh
tesseract blueprint.png blueprint -l eng --psm 11 tsv
```

Select `blueprint.tsv` via Import local OCR results. TSV parsing is bounded to 2 MB / 6,000 rows, verifies the source image dimensions and groups recognised words by line while keeping confidence and position. OCR locations are mapped using the manually entered scale/alignment even if the preview image was downscaled. Heuristic English room-use and equipment/dimension text classification associates a room label only when it lies in exactly one existing room or classified zone. Each candidate is initially unchecked. Review and correct the text, then apply only selected labels: matched room names and use categories are updated; other text becomes an editable annotation. No inferred measurement is applied, no new equipment or structural openings are created. OCR cannot establish walls, occupancy, real dimensions, safety, drawing identity beyond image dimensions or architectural meaning reliably. A changed working drawing/reference invalidates previews. Neither raw OCR nor the private raster is persisted; accepted annotations are saved. Browser recognition capability varies; the TSV import path does not require enabling experimental features or loading third-party OCR code. See the Tesseract command-line documentation (https://tesseract-ocr.github.io/tessdoc/Command-Line-Usage.html).

**Multi-floor routing.** In Engineering select **Multi-floor cable routing**. Edit a floor on the existing board, set actual ceiling/device/tray heights in Engineering, then Save current board as new floor with a name and measured elevation. Repeat for other storeys. Snapshots use a shared, aligned, same-size footprint and retain independent room/partition/obstacle geometry, furniture, standard device markers, links and settings. They omit private blueprint images and custom device artwork; the working-floor icon library stays available. Open a saved floor in the editor, modify it, then explicitly Update from board to replace the snapshot. The working board is not auto-saved to a floor. Updating with a removed cross-floor endpoint requires removing the affected explicit link first. Floor removal also removes dependent risers and connections; undo is available. Limits: six floors, six riser segments, 24 inter-floor links, 60 devices and 180 drawing objects per snapshot, 20 active routing terminals per floor plus bounded geometry. Storey slabs/ceilings cannot overlap. Additional floors, different footprints, multiple buildings and coordinate transforms are not supported by this building model.

Enter approved riser endpoints between adjacent saved storeys only; the entered shared X/Y coordinate represents an explicitly approved vertical opening, not one inferred from a door or blueprint. Add inter-floor copper/fibre connections between actual saved device endpoints. Calculate inter-floor routes: the bounded graph uses the existing height-aware floor solver on each tray plane, excludes blocked riser columns and checks wall/obstacle clearance at each endpoint. The shortest feasible route through approved adjacent-level transitions includes device rises/drops, intermediate tray spans and elevation differences. The endpoint-floor maximum configured extra rise/drop and slack allowances are applied once; copper is reviewed against the stricter endpoint threshold. No route through an unapproved riser is drawn; unresolved routes are excluded from totals. Proposed walls remain excluded unless explicitly opted in on that snapshot. Unmodelled walls, false geometry, unseen services, missing/incorrect approved shaft positions, insufficient clearances and activities between floors still require physical verification. A path may fail when bounded sampling misses a tight passage. No arbitrary 3D collision solver, slab penetration placement, cable-tray capacity, conduit bend-radius or fire-stop certification is included. The rotatable full-size 3D review is read-only; edit individual floors on the existing canvas. PDF/Word include the multi-storey schedule and review projection, JSON includes editable storeys/risers/links, and existing DXF/IFC exports intentionally remain working-floor coordination files (not a multi-storey BIM export).

Staging checks: toggle linked edits, resize an internal room against its adjacent room and wall, verify an invalid boundary edit is rejected, undo/redo and reopen JSON; ensure moved approved passages become review annotations. Import OCR results of a known blueprint and verify name/matching/dimension text versus measured geometry, unchecked defaults, and text correction. Save two or three measured floors, approve a shaft on each adjacent pair and add inter-floor fibre or copper; compare horizontal plus vertical lengths against known dimensions. Remove an intermediate riser or block its column and check that the route is unresolved, not drawn. Rotate the review and open the branded PDF/Word, reopen JSON, and confirm existing single-floor IFC/DXF and quote handoff still work. SR drawing and network designs remain preliminary until reviewed by a qualified Sri Ranga engineer.

## Advanced engineering: parametric BIM, offline OCR, building RF and 3D coordination

These additions use the existing Sri Ranga wizard, editor inspector, project v1
JSON, floor metre scale and report styles; they do not change sizing or quotation
submission. Existing projects without BIM/slab properties retain their geometry.
The new options appear only in the measured visual layout.

- **Floor → Parametric BIM properties:** select a wall or obstacle, enter a
  material, base elevation, height and wall thickness. Add a wall-hosted door
  or window by measured offset, width, height and sill; edit or detach it from
  the wall. Hosted positions regenerate when their host geometry changes;
  invalid height, overlap, orphaning and out-of-envelope edits are rejected.
  The room schedule shows area, volume and coincident wall coverage on four
  sides. Rotate the read-only 3D preview to inspect the openings. Geometry is
  still edited on the measured board/inspector. The editable JSON includes
  host IDs, parameters and storey snapshots; IFC4 export includes extruded
  openings, void relationships and indicative material assignments. IFC import
  remains the prior rectangular geometry subset and does not recreate the new
  parametric relationships; JSON is the lossless editable round trip. Neither
  arbitrary solid/mesh editing, native DWG, full IFC authoring/import, structural
  design nor building-code compliance is claimed. Hosted openings do not
  approve cable penetrations; retain explicit approved Passage marks.
- **Blueprint → Apply alignment → Recognise text on this device:** embedded,
  English printed-text OCR uses Tesseract.js 7.0.0 LSTM-only WebAssembly and
  the English fast model. Recognition is opt-in; no customer blueprint, image
  data or text is transmitted. It downloads same-origin worker/core/model only
  when requested, then terminates the worker after completion, cancellation or
  timeout. Reviewed TSV import remains available. Users approve edited text
  before it becomes annotations/room labels; measured geometry is unchanged.
  Low-quality scans, rotated text, other languages, handwriting and semantic
  room/wall recognition may need manual review. Do not infer dimensions from
  OCR, or treat recognised text as authoritative.
- **Engineering → Saved building floors:** set storey elevations, slab
  thickness (default 0.2 m) and nominal attenuation (default 18 dB). Capture or
  update each floor, then select receiver floor and 2.4/5/6 GHz band. The
  bounded model evaluates 3D distance, configured wall/slab attenuation,
  per-AP EIRP, channel width/frequency/activity, aggregate co-channel energy
  and the receiver-floor noise assumption. Review strongest RSSI, SINR and
  strongest-serving-floor heatmaps, with sampled coverage percentages.
  A common footprint and near-1.1 m receiver height are assumed. Explicit
  confirmed walls (or opt-in proposed walls) are used conservatively as
  continuous RF barriers; obstacle attenuation, reflections, diffraction,
  antenna patterns, traffic and surveys are not modeled. Grouped AP symbols
  remain one transmitter each. The selection persists in project JSON and
  the report uses the saved floor snapshots; update snapshots after edits.
- **3D collision review:** run the explicit model check after estimating
  routes. Segment/oriented-prism tests check estimated inter-storey cable
  paths against wall/obstacle solids with clearance and storey slabs. Only
  a matching approved adjacent-storey vertical riser exempts a slab crossing.
  Device marker positions inside modelled solids are reported. Unresolved
  paths are counted separately, not marked clear. Red markers show the first
  intersection of each reported route/object pair. Reports are bounded to
  200 detailed findings and the projection to 50 markers. It is a preliminary
  coordination check, not a construction-certified clash model: other trades,
  exact device envelopes, cable bend radius, tray fills, MEP services and
  arbitrary 3D mesh collisions are not included.

### Bundled OCR provenance and hosting

The four runtime files are unmodified distributable artifacts from Tesseract.js
7.0.0, Tesseract.js-core 7.0.0 and the Debian-distributed English tessdata_fast
model (gzip-compressed). Apache-2.0 and bundled third-party notices are under
`assets/store/planner-ocr-*.txt`. SHA-256:

| Artifact | SHA-256 |
|---|---|
| planner-ocr-worker-v7.js | 576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d |
| tesseract-core-lstm.js | 6510efc4e8b45c5465df30679b9911ffe0071cd2ee982fa064e6f5136ef2de85 |
| tesseract-core-lstm.wasm | 66b17df6e20c5329a17ffa9c202a47eaa3e32500b253d4c7f38e7f2bc01457c3 |
| eng.traineddata.gz | 4c2eca50c078bff5714711eec96f229a5ee4d1eeae063bb67409a0e214d6e376 |

The runtime is lazy-loaded (~5 MB); no new npm runtime dependency or external
OCR API is needed. The page CSP remains unchanged. Only the exact worker
response gets `script-src 'self' 'wasm-unsafe-eval'` and `connect-src 'self'`.
The Node asset route and both Nginx templates serve the pinned assets with
explicit content types. Publish the new assets with the existing deployment
process, validate Nginx configuration and reload it through that process;
check actual response headers on staging. Do not add `unsafe-eval` or
`wasm-unsafe-eval` to the storefront page. If worker execution fails, retain
the reviewed local TSV workflow.

## Whole-building coordination, RF paths and multilingual OCR

In the physical plan, save the floor snapshots and open **Engineering → Multi-floor
cable routing → Open 3D coordination**. Add upright rectangular service
envelopes (duct, pipe, beam, equipment, or other) and trays, specify their
floor-relative position, dimensions, height and rotation, and inspect the
rotatable building view. Edit cable outer diameter, minimum bend radius and
parallel count, and explicitly assign cable routes to trays. The reports
include hard solid overlaps, route/device interference, cross-sectional fill
and geometric bend feasibility. Unresolved routes and missing assignments
are not cleared by the analysis. Tray fill is an area budget, not a packing,
ampacity, installation or manufacturer certification; bend results use
tangent allowance on adjacent straight segments, not manufactured fittings.
The route search uses conservative service bounding boxes. The model covers
upright rectangular parametric solids rather than arbitrary CAD/MEP meshes.
Coordination objects do not change the network sizing or equipment BOM.

The building inspector supports whole-building IFC import with preview and
explicit replacement confirmation. **Building IFC** exports saved storeys,
local elevations, supported architectural geometry, hosted openings, materials,
slabs, and rectangular service/tray envelopes in a common model coordinate
system. Supported imports are a bounded subset of IFC rectangular extrusions
and local placements, not a general IFC geometry kernel. Floor footprints
share a rectangular planning extent; unsupported/omitted geometry and
unassigned entities require review. Imported geometry is proposed, not
approved. Estimated route axes are not network connectivity, and IFC does
not restore approvals or tray assignments. Editable project JSON remains
the lossless planner format. The previous single-floor IFC path is unchanged.
Native DWG, arbitrary mesh authoring and general IFC geometry editing still
require an appropriate CAD/BIM geometry kernel.

For RF review, choose **Direct** (existing baseline) or the optional path
study (strongest direct, single specular reflection, or approximate
single-edge diffraction). The extra view shows the selected path type
rather than coherent field strength. Explicit service attenuation can be
entered. The study limits candidate faces and sample cells; it uses assumed
reflection loss and knife-edge attenuation, not a calibrated full-wave
solver, multiple reflections, antenna patterns, or measured materials.
The baseline remains available for comparison. Validate real coverage
with an on-site RF survey and verified device specifications.

The local blueprint OCR supports English, Kannada + English, and Hindi +
English. Choose the script before recognition; room labels that cannot be
automatically classified can be reviewed and classified manually. OCR
suggestions never change dimensions without review. Unicode text is kept
in the editable workspace/project; the existing built-in PDF fonts may
not render all Indic glyphs. Use editable documents or project JSON for
those labels, and verify the output before issue.

The additional unmodified compressed models are from the
`@tesseract.js-data/kan@1.0.0` and
`@tesseract.js-data/hin@1.0.0` packages, `4.0.0_best_int` variants.
Their provenance is in `assets/store/planner-ocr-indic-NOTICE.txt`; each
model is loaded only for the chosen recognition operation. Node and both
Nginx templates serve them same-origin under exact asset names; no page CSP
relaxation or external service is necessary.

| Artifact | SHA-256 |
|---|---|
| kan.traineddata.gz | 3ce2f873f3a8371e82a85c204fcfae1635e01b5796be26df0610e6916cb54cf0 |
| hin.traineddata.gz | f3b6a0d320df38d886178cdd727b90dbf9df3db053adb32bd9cf73f0463cda07 |

## Responsive engineering workspace and clearance review

After generating the analysis and entering Design, select **Floor layout →
Engineering workspace**. Diagram editor remains a separate view with the
original floor canvas, tools, properties and icon library. The engineering
workspace has six direct categories, each with focused task tabs:

- Floor & rooms: measurements, office programme, linked editing.
- BIM properties: wall/obstacle parameters, hosted openings, room schedule,
  full-width 3D review.
- Floor analysis: cable routing, height and allowances, RF coverage, RF
  interference, channel planning, AP placement, results (including a live
  floor preview), height-aware 3D review. The shared routing/RF settings form
  retains draft inputs while switching its four settings tabs. Apply to save the
  settings; leaving the category with unsaved form changes asks before
  discarding them.
- Building systems: storeys, approved risers, inter-floor links, RF, clash
  review and whole-building IFC exchange.
- MEP & cables: service envelopes, tray sections, link specifications,
  coordination review.
- Imports & recognition: image/alignment, feature detection, local OCR, CAD
  import. A live read-only floor preview shows candidate geometry without
  changing the source board. Return to Diagram editor for direct editing.

Engineering forms occupy the normal page width and reflow to two columns
on tablets and one on narrow phones. Category and task subtabs wrap on tablets; narrow phones use compact labeled
category and task selectors, synchronized with the same task selection. Long
candidate and result lists display
eight records per page, preserving checkbox state across pages. The
engineering workspace shares the existing visual history, validation, saved
project and export flow. No data is submitted automatically. All approval
and site-survey boundaries remain in place.

For coordination, set an optional minimum service-to-solid clearance in
millimetres (0–2000). Zero retains hard-overlap-only behavior. Upright
oriented rectangular prisms are compared using exact planar rectangle
surface separation plus vertical interval separation. Hard overlaps and
geometric clearance shortfalls are listed separately in the review and
report; repeated intersections with segments of the same wall are
deduplicated. The entered distance is a review threshold, not an electrical,
fire, access or regulatory clearance standard.

Tray **Preview tray matches** compares existing resolved near-horizontal
longitudinal cable centreline segments with measured tray rectangular
envelopes. It excludes perpendicular crossings and unresolved routes,
checks entered remaining cross-sectional area and cable diameter against
tray dimensions, and proposes new assignments in deterministic link order.
Existing assignments are retained. Apply selected matches only after
review; user may undo. An assignment never changes a cable route, site
approval or BOM. The preview is not path generation along a tray network,
physical bundle packing, cable segregation, fitting selection or regulatory
certification. Native DWG and arbitrary mesh geometry/authoring remain
outside the supported local parametric model.

### Connected tray-network routing

MEP & cables → Cable specifications offers an opt-in **Connected tray
network** mode per inter-floor link. Existing projects and links continue to
use open-space routing unless the user explicitly saves the new mode. Enter
the maximum access lead length from each device to a tray endpoint (0–30 m).
Under **Tray network routes**, recalculate and review the path lengths,
selected tray section order, riser and 3D projection. Trays and approved
adjacent-storey risers are editable in their existing tasks.

- Join measured tray ends at coincident X/Y and centre elevations (within
  floating-point tolerance). A crossing or overlapping midspan is not a
  junction. Split sections at actual fittings where needed.
- Vertical connections use only an approved adjacent-storey riser whose
  X/Y aligns with tray endpoints at the saved storey tray heights.
- Check entered cable diameters, fill capacity, clearances, modeled
  solid/slab intersections and shared bend allowance. A shortest-path
  search and bounded single-edge alternatives seek a feasible path.
- Resolved tray paths reserve capacity in saved link order; manually
  assigned bundles are included and not counted twice when automatically
  routed in the same tray. Recalculate after editing. Failure to find a
  path is explicit and never silently falls back to open space.
- Preview does not change manual assignments, approval status, equipment
  requirements or BOM. Automatic reservations appear in coordination
  results, and actual route geometry is used in the 3D and IFC output.
  Save/undo/redo and editable project export preserve the optional mode.

This is indicative centreline routing on a bounded parametric graph, not
an exhaustive path optimizer or a model of actual tray fittings, riser
packing, electrical segregation, cable pulling tension or installation
approval. A failed bounded search does not prove that no physical route
exists. Validate dimensions, permitted penetrations, real fitting radii,
manufacturer specifications and installation constraints before work.

Engineering task panels, direct action buttons, dynamic result sections,
form rows and review actions share a scoped spacing rhythm. Narrow phone
layouts retain the existing category/task selectors and use full-width
standalone actions; the diagram toolbar and other storefront workflows
are unaffected.

### Parametric installation coordination

The MEP & cables category adds four focused, responsive tasks. Existing
projects without these optional fields retain their existing routing, layout
and sizing behavior. JSON stores editable installation records; undo/redo
and the existing branded PDF/DOCX report flow preserve their schedules.

**Tray fittings.** Add a coupler, elbow, reducer or tee by selecting measured
tray sections with a common same-storey, same-centre-height endpoint. Enter
the actual fitting centreline radius and straight transition length.
The preview derives turn angle, circular tangent arc samples and tangent
length, checks compatible cross-sections/types, shared straight length at
opposite ends, multiple fittings occupying the same end and a conservative
swept-centreline clearance against modeled solids. The floor and 3D views
illustrate the fitting centreline; the connection review identifies missing
or incompatible same-floor fittings and checks the estimated inside-edge
radius against the cable bend input. Optionally **Require reviewed fittings**
in connected tray routing. The bounded search then excludes candidates using
unmatched or incompatible same-floor tray junctions. Existing open-space
routes are unchanged. The router remains a centreline/polyline estimator:
curved fitting solids, vertical fittings, offsets, exact conduit/reducer
profiles, fittings at risers, fixings and manufacturer geometry are not
fabricated or exported as native IFC fitting entities. Fitting references
are removed with deleted trays/storeys (undoable).

**Cable segregation.** Classify measured trays as data-only, power-only,
shared/divided or unclassified. Power-only and unverified shared trays
exclude data routing. For verified shared trays, enter the usable data
compartment width; fill and diameter use this width rather than total tray
width. No power-cable bundle capacity or thermal calculation is inferred.
An optional entered minimum separation checks explicit data/shared trays
against power-only trays and measured electrical containment envelopes using
upright prism surface distance. When configured, connected routing and
suggested matches exclude unclassified and conflicting trays. Existing manual
assignments are retained and flagged; open-space routing is not changed.
Clear the threshold to return to classification-only checks. This is not an
electrical code, EMC, voltage-class, divider rating, power loading or
fire-safety compliance model. Confirm physical separation and specifications
with qualified site professionals.

**Rack elevations.** Associate up to 12 editable rack schedules with unique
Rack symbols on saved storeys. Enter usable U count, depth, static equipment
mass and power budgets, and reserved U. Add/edit/remove up to 60 equipment
records per rack, specifying lowest occupied U (numbered bottom-up), height,
depth, mass and power. The visual front elevation and schedule flag U
overlaps, out-of-range placement, depth, reserve, load and power conflicts,
plus unverified zero inputs. Initial rack budgets are examples and must be
replaced by verified specifications. Branded PDF/DOCX include front elevation
images with preserved aspect ratios and editable schedules in DOCX; JSON
retains all parametric data. No rack thermal simulation, rear rail fit, port
wiring, dynamic load or PDU circuit design is implied; rack schedule items
do not alter the quotation/BOM or saved device markers. Storey deletion
removes associated racks; replacing a storey must retain referenced Rack
markers or remove their elevation first.

**Installation feasibility.** Enter verified single-cable mass per metre,
assumed friction, initial feed tension, manufacturer pulling tension limit
and sidewall-pressure limit per inter-floor link. Resolved paths are screened
in both directions: straight segments add horizontal friction and uphill
weight; the capstan factor increases tension at turns, and tension divided
by the entered minimum bend radius gives a conservative **assumed-radius**
sidewall estimate. Downhill assistance is omitted. Results compare to entered
limits and explicitly distinguish missing inputs or unresolved paths. This is
a bounded, simplified screen using the model polyline, not an approved
installation calculation: actual fitting radii, simultaneous bundle pulls,
supports, actual pulling setup, reel friction, dynamic forces and OEM
instructions require independent review. Extremely high computed tensions
are capped at 10^12 N for numerical stability (far above allowed inputs).
No approval, price, product order, route specification or equipment quantity
changes automatically.

These tasks use the existing responsive category/task navigation and the
shared Sri Ranga spacing and typography. No new backend route, network
dependency, database migration, product catalogue change or production
deployment is required by this implementation.

### Rack & power / interactive model editing

These optional workbench tasks require saved storeys. First associate rack
markers with **MEP & cables → Rack elevations** and enter the equipment's
own AC input (exclude downstream UPS/PDU load and already-inclusive PoE).
No suggested BOM, product price, quote or live network configuration changes
when engineering records are edited.

- **Port profiles / Port connections:** assign unique profiles to existing
  saved components or rack items. C1…Cn identifies copper, F1…Fn fibre;
  passive patch panels have corresponding rear B/R ports. Connect one cable
  per physical endpoint on different devices of the same medium; enter
  measured cable length independently of building routing. Maximum 100
  profiles and 240 connections. Editing a profile cannot silently invalidate
  its existing connections. Removing a parent equipment/profile removes
  dependent endpoints through the existing undoable history.
- **PoE review:** the first entered N copper ports are configured as PSE
  outputs; specify per-port and total output limits and conversion efficiency.
  Each PD has one copper input and a request stated at the PSE output
  (include any cable loss in the requested value). Trace through passive
  front/rear patch pairs to a configured PSE. Calculate additional input
  watts as requested output / entered efficiency. Unconnected paths and
  overloaded ports/budgets are explicitly flagged. This is not live PoE
  negotiation, voltage-drop, bundle heating or verified delivery.
- **Power distribution:** one same-rack PDU feed per device, optional one
  same-rack upstream UPS. Enter user-verified single-phase usable voltage,
  W/VA/current limits, aggregate PF and reserve. Sum own AC and additional
  PSE demand, add reserve, calculate VA = planned W / PF and A = VA / V.
  Flag unassigned equipment, missing inputs and overloads. No breaker,
  electrical circuit, dual-feed redundancy or protection certification.
- **UPS runtime:** sum the planned output W and VA of assigned PDU feeds.
  Enter UPS W/VA ratings, usable DC battery Wh at the expected discharge
  rate and condition, efficiency and runtime target. Estimate minutes =
  usable Wh × efficiency ÷ planned W × 60. Do not estimate runtime at
  zero load or an overloaded UPS. Enter verified battery data and check
  manufacturer curves; this is not an electrical or battery guarantee.
- **Thermal review:** sum equipment own AC (including UPS/PDU overhead),
  add PSE additional AC, subtract PSE output and add requested output
  delivered to in-rack PDs. Estimate BTU/h = heat W × 3.41214. The optional
  nominal, well-mixed steady-state air model uses effective airflow,
  sensible cooling, inlet/outlet temperatures and reserve; temperature
  rise = planned heat W / (1.2 kg/m³ × 1005 J/kgK × airflow m³/s).
  It does not locate hotspots, calculate actual cable heat or simulate CFD,
  ventilation, cooling plant, or a validated UPS discharge curve. Screen
  all entered inputs with the site engineer and OEMs before installation.

**Building systems → Interactive 3D editor:** select a saved storey and a
device, tray or service solid; rotate the orthographic view, drag its
highlighted centre in the storey plane, or enter exact metre coordinates
and height (rotation for trays and service solids). Keyboard editing is
available through the form. Preview keeps changes in a separate draft and
recalculates resolved routes and clash counts. Apply commits a validated
snapshot through existing history; reset discards the draft and undo/redo
restores the saved geometry. Size, object identity and attached schedules
are preserved; moving trays may disconnect existing fitting/riser junctions
and require rerouting. Walls/openings, risers and rack U placements retain
their existing dedicated editors. This is an orthographic model editor,
not native free-form 3D CAD or a full BIM solid modeller.

All entered schedules remain optional in existing version-1 project JSON;
old projects open without migration. When systems records exist the branded
PDF and DOCX include port-to-port, PoE, PDU, UPS and thermal schedules.
The new local UI script is included in the storefront CSP allowlist,
static asset manifest and build fingerprint. No new backend, external
dependency, database migration or electrical approval is introduced.

### Interactive rack faces, assisted allocation and A/B power

In **Engineering → Rack & power**, use **Rack port view** to focus equipment
by rack and U position or choose a saved floor device. Front C/F and rear
passive B/R jack banks are schematic, based solely on configured port
profiles; they are not OEM faceplate drawings. Port banks paginate in groups of 16
to keep mobile editing compact. Select two free, compatible
ports (including across racks/floors), name the connection and enter its
measured length. Selecting a linked jack reveals its peer and allows
confirmed removal; the project Undo/Redo history remains available.

**Port allocation** previews explicit source/destination profiles, optional
copper/fibre passive patch-panel pairs and medium. PoE requests use free
PSE ports, largest entered demand first, within per-port and remaining
aggregate output ratings. Data-only copper suggestions reserve configured
PSE and PD input ports. The preview does not modify the project. Apply
explicitly to save; unsatisfied targets and reasons remain visible in the
preview. Length 0 means unmeasured. Review compatibility, VLANs, transceivers,
cable paths and OEM port/PoE standards before installation.

**Redundant power feeds** is optional. Configure each physical PDU and any
upstream UPS; assign each device to its primary PDU, then add a distinct
same-rack secondary and the normal primary load share (including 100%
active/standby). Confirm dual PSU capability and upstream independence only
from verified data. Normal power totals include each device once, with
separate PDU self-loads. Single PDU and UPS-outage scenarios move the full
device load to the survivor, list lost loads, screen reserved W/VA/A and
UPS ratings/runtime, and flag a shared UPS. These are static single-failure
estimates, not switching-transient or electrical-code compliance studies;
unmodeled common upstream circuits, battery discharge curves, breakers,
cable/PSU ratings and commissioning need qualified engineering verification.
Removing a feed removes dependent A/B assignments, with Undo available.
Older version-1 projects need no migration; the optional A/B records and
schedules round-trip in existing JSON export/import.

### Commercial-document aligned solution exports

The report design follows the Sri Ranga Network Assessment Report v2.0
and Quotation Master: A4 pages, Cambria-style 24 pt cover title and 11.5 pt
section headings, Calibri-style 10 pt body and 9 pt schedules, dark green
and gold recurring header/footer, maroon headings and pale gold labels.
PDF uses the same bundled Carlito and Caladea fonts as the commercial PDF
generator, loaded on demand from exact same-origin allowlisted names.
The editable Word report uses native Cambria/Calibri style names, editable
tables, page-number fields and recurring bands; HTML shares the typography
and palette. The existing diagram artwork is rasterized without editor dots,
and PDF report pages are still raster-based rather than searchable text.
Word diagram images are not native editable shapes; use project JSON to
edit the underlying geometry. No account, quotation, invoice, catalogue,
pricing or deployment data migration is needed.

### OEM equipment library, rack placement and network path resilience

Engineering → Rack & power now has three independent tasks. The Equipment
library starts with eight exact-model references from official Cisco,
HPE Networking Instant On, TP-Link Omada, D-Link, Ubiquiti, Fortinet and
Sophos specifications. The engine stores source URLs and hardware revision
labels; unknown installed mass, dimensions or own AC input are intentionally
blank. Example mixed-class PoE switches use a conservative common per-port
limit, and shared-media/management/HA interfaces are excluded from
automatic port counts. The user must review the actual variant, rail
kit, clearance, power supply configuration, optics and ratings. The
library also accepts custom manufacturer/model references and user-entered
specifications. These records are not catalogue inventory or pricing data.

Select a destination rack, review values and preview insertion. The
preview checks available contiguous U, total free U reserve, entered rack
depth, equipment mass and AC load including already allocated PoE. Apply
only after review to create one equipment record and optional port profile
together. Existing U positions are fixed during insertion. The stored
manufacturer reference round-trips with project JSON and is included in
the report schedule. Further edits through the ordinary rack form preserve
the reference if the equipment type is unchanged; entered values may
differ from the reference and require verification.

Rack placement previews all existing equipment in a selected rack. Mark
installed items fixed; other items are fitted into contiguous free U blocks
using a deterministic policy favoring UPS and heavy server/storage
equipment low and networking equipment high. It is a bounded greedy
proposal, not an exhaustive optimizer or structural assessment; no partial
placement is applied on a failed preview. Review rail fit, airflow,
weight distribution, electrical and cable slack before applying. IDs,
port connections and PDU/UPS assignments are unchanged. The previous
positions remain in Undo/Redo history.

Network redundancy defines named tests between two profiled endpoints;
explicitly choose the intermediate switches, routers or firewalls allowed
to forward the service. The port-level graph traverses physical cables,
paired passive patch-panel ports (never across unrelated pairs), and
only the selected active forwarding devices. It finds a baseline path
and tests each single cable, intermediate chassis/passive panel and rack
failure on that path. Other single failures cannot interrupt the baseline
path, so they need not be enumerated. Endpoint chassis failures are excluded
from intermediate-device screening; rack outages include endpoint racks.
Alternative potential physical paths and critical failure points are shown.
Reports summarize all tested cases and include up to 15 critical cases and
3 surviving examples per review; the full case list remains in the planner. This is not a guarantee of logical reachability, VLAN
configuration, LACP/STP/routing convergence, firewall policy, optics,
shared duct diversity, bandwidth or power independence. Re-run after
configuration changes and validate with site measurements and live tests.
Saved path reviews are optional, bounded, validated on import and
pruned when dependent profiles are explicitly removed. Existing v1
documents, BOM and pricing are unchanged; no migration.

### Manufacturer faceplates, uplink and VLAN planning

The Rack port view recognizes the eight existing sourced equipment templates
when manufacturer, revision, equipment type and port counts match. The
original schematic groups copper, PoE/PoE++, and optical connectors; labels
are visual aliases, not changes to the stable C/F/B/R endpoint IDs. Rear
power information describes available hardware connectors, not installed power
or redundant feed verification. Unmodeled/shared/management/optional ports
are excluded; custom or altered references retain generic numbered ports.
OEM links in the panel document the modeled interface families.

Rack systems → Uplink capacity traces complete active-to-active circuits
through matched passive panel ports. Enter negotiated or assumed common
directional speeds and peak directional demand. Known OEM ceilings prevent
impossible ratings; unknown peers, optics, cable channel capability and
actual throughput require checking. Aggregation accepts exclusive, equal-rate
parallel members of the same medium between a single device pair, with
explicit LACP/static choice, minimum active links and group traffic demand.
Ideal capacity = active members × member rate; one-member outage respects
minimum links. The single-flow ceiling is one member; real hashing and
protocol behavior can reduce usable throughput. This is not MC-LAG or
configuration automation.

VLAN & IP planning supports one RFC 1918 private IPv4 routing domain
(https://www.rfc-editor.org/info/rfc1918/). Enter excluded existing/VPN
networks, preview deterministic largest-first VLSM proposals, then apply
only after review. Gateway, static reserve, address growth, DHCP range,
network/broadcast and duplicate/overlap checks are explicit. Manual
addressing remains editable. VLAN port assignments model access (one
untagged VLAN), trunks (allowed list and optional native VLAN), circuit
peer mismatches and aggregation member inconsistency. VLAN intent alone
does not configure routing, ACLs, firewall rules, DHCP or switch devices.

The optional networkPlan record survives JSON save/reopen, undo/redo and
existing branded PDF/DOCX report paths. Circuit signatures include physical
segment endpoints and model references; rewiring and parent deletion remove
dependent ratings and whole invalid aggregation groups, never invent links.
Physical edits that invalidate saved network records prompt review in the
rack workbench. No database migration, pricing/quote calculation, device
configuration, external API, or production deployment is required.

### Optical transceivers, spanning tree and inter-VLAN routing

Rack systems now includes four focused tasks: Optical links, Spanning tree,
Inter-VLAN gateways, and Routed transit & policy. All records are optional
and saved through the existing validated project history. They do not change
the BOM, quote, existing physical port IDs, catalogue or database.

**Optical links:** Complete fibre circuits use the existing passive patch
continuity model. Select source-linked Cisco SX/LX, SR/LR or complementary
BX examples, or enter custom manufacturer, part/reference, form, rate,
fibre class, nominal Tx/Rx wavelengths, Tx/Rx power ranges, reach and
maximum channel loss. Examples are optical specifications, not an assertion
of vendor-lock, firmware or host support. LX/LR/BX examples are limited to
single-mode classes with underlying G.652 compatibility to be verified;
SR uses source-listed OM1–OM4 distances and a conservative 2.6 dB power
screen, LR 6.2 dB. See Cisco gigabit and 10G SFP datasheets linked in the
workspace. Use worst-case attenuation across both wavelengths, total optical
path length, mated connector pairs, splices, other loss and reserve. Each
direction uses the tighter of endpoint channel limits and Tx minimum minus
receiver sensitivity, subtracting modeled loss and reserve. Receiver
overload is separately checked with Tx maximum and minimum channel loss.
No DOM telemetry, laser safety approval, measured fibre channel test,
transceiver vendor compatibility matrix, dispersion modeling or guaranteed
optical performance. Validate exact hardware, encoding, fibre standard,
polarity, connector type, path loss and manufacturer's operating limits.

**STP/RSTP/MSTP:** Select point-to-point switch circuits or collapsed,
explicitly modeled LAGs; enter positive symmetric costs, per-bridge
priorities in 4096 steps and optional actual MACs. Compute deterministic
per-component root, minimum-cost forwarding tree, designated/root and
blocking/discarding role candidates. An equal-cost planned link tie is not
an actual port-priority/port-ID election. All MST records share a region
name/revision; each MSTI has unique mapped VLANs, common instance 0 covers
unmapped VLANs. Check omitted switch links, unknown MACs, disconnected
components and MSTI tagging. One region only, no boundary/PVST, shared LAN,
timers, BPDU security, actual convergence or live spanning-tree state.
See Cisco Business 350 spanning-tree guide:
https://www.cisco.com/c/en/us/td/docs/switches/lan/csbms/CBS_250_350/Administration-Guide/cbs-350/spanning-tree.html

**Inter-VLAN gateways and routed transit:** Plan one gateway owner per
existing private IPv4 VLAN, bound to an explicit matching active L3 port.
SVIs, tagged subinterfaces and routed access interfaces require verified
device forwarding/licence support. Review logical path candidates across
matching VLAN tagging and selected spanning-tree states. Assigned remote
device reachability is a topology screen, not reachability of all attached
clients. A same-owner connected-route candidate needs firewall/ACL review.
Different L3 owners require a single reviewed direct transit on a shared
transit VLAN distinct from the source/destination; distinct static peer IPs
must be usable, outside DHCP, and not conflict with gateway ownership or
other saved transit addresses. Suggest forward/return static routes only
after explicit reviewed input; no multi-hop, dynamic routing, VRF or actual
route installation. Directional allow/deny service text is default-deny
policy intent, not a parsed firewall policy or actual enforcement. Review
stateful return traffic, rule precedence and existing ACLs.

Branded PDF/DOCX reports and JSON round trips preserve the new optical,
spanning and routing reviews. Wires, LAG membership, VLAN IDs and port
bindings are dependencies; removal or rewiring prunes stale reviews with
the existing workbench review/undo flow. No new external API or deployment
configuration is required.

### Guided manual port connections

In Engineering → Equipment & networks → Port connections, select the
source device and free source port first. Destination devices display free
matching copper/fibre port counts; the same device and incompatible or
fully occupied devices are unavailable. Passive patch-panel rear ports are
labelled explicitly. Changing the source retains still-valid destination
choices, clears invalid endpoints, and preserves the name and length draft.
An existing cable can retain its own endpoints when edited. The guidance
checks physical port occupancy and copper/fibre family only; connector,
transceiver, link speed and vendor support must still be verified using
the relevant engineering reviews. Saved records continue through the
existing validator, undo/redo, exports and project history.

### Configure a device from the floor board

Select a physical device in the visual floor editor (not a room, client
zone, rack container, Internet or cloud annotation), then choose
**Configure device** in Object properties. The contextual dialog uses the
existing Sri Ranga planner controls and shows:

- the matching saved storey and device;
- copper/fibre port occupancy, configured PoE budget/request, physical
  cables and VLAN port-assignment counts, where a profile exists;
- shortcuts into the existing port/PoE profile, guided connection editor,
  existing connected cable, and VLAN planning or port assignment, with
  the selected device/profile already chosen;
- direct access to existing AP radio and mounting properties.

A working board must match a validated saved storey snapshot (private
icon artwork is excluded by the existing storey capture rules). If no
snapshot matches, open Storeys to save a new floor or explicitly update
the intended one. If identical snapshots match on multiple levels, the
user selects the intended storey; a marker ID alone is never sufficient.
This prevents configuration being saved against a different floor or an
out-of-date geometry. Unapplied object edits require confirmation before
leaving; closing the dialog alone preserves the draft.

All actual edits use the existing engineering forms and model validators,
including dependency checks, undo/redo and JSON/document export. The
dialog does not change the plan, automatically allocate ports, generate
live vendor configuration commands, or push settings to devices.

### Select and visually link several devices

In Edit diagram, use Select and hold the centre of a device for half a
second to start a group (mouse, stylus or touch). Release, then tap other
devices to toggle them. The Group tool also supports a selection box and
the accessible Choose/Arrange devices checklist. Drag selected devices
in Group mode to move them together, or use the arrangement commands.
Quick taps, regular drags, two-finger zoom, cancelled pointers and
switching views do not activate a long press.

Use **Link** on the selected group (at least two devices). Choose the
source explicitly; the other selected devices become destinations. The
source may also be a device outside the group. For visual linking without
a group, choose Connect, then tap the source and destinations or drag
from the source to another device. A live dashed line and highlighted
valid target are previews only. Additional drags add destinations without
accidentally toggling previously selected devices off. Drag to a visible
perimeter anchor for precise attachment. Continue selecting or review the
draft, choose wired/Ethernet, fibre, wireless or VPN per connection, and
confirm existing-link updates or skip them. Invalid drops and cancelled
drafts change nothing. All applied changes form one undo/redo transaction.
Logical, physical and floor views retain separate drawing histories.
Diagram links are planning annotations, not operational port allocations
or live device configuration.

The planner-only compact layout uses the existing brand design tokens
and fonts, with smaller tool symbols, tabs, palette tiles and card
spacing. Mouse/trackpad controls are compact; touch controls retain 44px
targets and input text remains readable. The responsive navigation rails,
canvas pan/zoom, independent component sidebar, export document styling
and the rest of the storefront remain independent. Selection outlines,
draft links and compact canvas symbols do not change the exported
diagram geometry.
