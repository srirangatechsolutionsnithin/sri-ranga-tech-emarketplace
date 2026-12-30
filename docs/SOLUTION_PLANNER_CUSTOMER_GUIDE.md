# Sri Ranga Tech eMarket — Solution planner customer and engineering guide

**28 December 2026 · Project recovery and group editing refinement · preliminary planning**

Sri Ranga Tech Solutions | Networking & security solutions

## Purpose and what changed

The storefront solution planner helps customers turn a business requirement into an indicative equipment schedule, a transparent capacity assessment, three architecture views and an editable project. The engineering workspace is optional: an engineer can refine that same project without requiring a small-office customer to complete every advanced technical form.

This release deliberately stops expanding the engineering feature set. It preserves the existing sizing models, diagrams, history, project format, reports and quote-request handoff. The changes concentrate on:

- Essential inputs shown first, with editable sizing assumptions in expandable sections. Project notes and room names are optional. Width and floor area show calculated depth, with an optional visual footprint sketch that applies to the original fields; changing the user count offers an explicit example for related wired, wireless and VPN counts, never a hidden overwrite.
- A single active engineering task with a short purpose statement. Large task families now have focused groups; selected saved optical, spanning-tree and gateway reviews present findings before expandable edit settings; phones use grouped options in the existing responsive category/task selectors. Unsaved inputs remain in the current category when switching tasks; applying a form warns before other unsaved forms are discarded.
- A floor-first editor with primary drawing tools, a floating palette for less-used tools and a visual room builder, a floor dimension/space-count summary and direct access to existing room, import, Wi-Fi, cable and storey tasks. Existing connection anchors, panning, wheel/pinch zoom, fit and history remain.
- Improved room label legibility: labels are drawn over furniture with a compact light backing and dimensions only where they fit; narrow names truncate rather than squeeze. Full details remain in the room inspector/schedule. The dot grid is still an editing aid, not part of exported diagrams.
- More accurate routing review: a path to a different physical port on a device is no longer sufficient to demonstrate continuity to a declared routed port or subinterface. The SVI screen remains a device-level model.

The UI uses the existing Sri Ranga color, typography, control, spacing and responsive conventions. It does not reproduce another vendor's proprietary interface.

## Choose the starting solution

| Storefront solution | Customer's principal inputs | Typical planning results and customer value |
|---|---|---|
| Network infrastructure builder | Site/floor area, users, wired seats, other devices, Wi-Fi demand, cameras, WAN | Port and PoE estimates, switches, cabling, access points, security gateway and phased implementation. Useful for upgrades and new offices. |
| Wireless planning assistant | Area, dimensions, floors, peak devices, expected AP coverage and client assumptions | Indicative AP count and equipment, conceptual placement, optional predicted RF coverage and channel analysis. Useful for weak coverage and high-density spaces. |
| Server and storage sizing | Users, live data, growth, workload vCPU/RAM, usable disk fraction, backup copies, RPO/RTO | Three-year capacity, raw/usable storage requirements, compute guidance and backup/recovery considerations. Useful for growth and refresh planning. |
| CCTV storage calculator | Camera count, retention, bitrate, recording activity, camera power | Estimated usable recording capacity, recorder, camera switching and power guidance. Useful for storage and network sizing. |
| Firewall selection assistant | Internet throughput, WAN links, remote users, VPN traffic, HA preference | Indicative security appliance class, security feature/licence considerations, WAN and VPN sizing and zone plan. Useful for protecting offices and remote access. |
| Small office | Representative 10–25-user site; all relevant counts and requirements | Integrated starter network, Wi-Fi, server/storage, CCTV and firewall concept; equipment schedule and phased deployment. |
| Growing business | Representative 25–100-user requirements and growth | Capacity reserve, segmentation, rack/uplink and equipment planning for expansion. |
| Enterprise or multi-site | Representative 100+ users, locations, floors and availability requirements | Integrated design and security architecture; optional building/rack/network workbench, redundancy and engineering review. Identical-site estimate is not a bespoke per-site capacity calculation. |

Business-size defaults are examples, not restrictions. Requirements are for one representative site, multiplied for identical locations where applicable. For non-identical sites, prepare separate projects and review the combined design with Sri Ranga.

## Customer workflow — no engineering background required

1. **Requirements** — choose the solution, replace example site counts and measurements, then review each relevant category. To sketch the starting rectangle, open **Sketch floor size visually**, drag the gold corner (or use arrow keys) and apply the dimensions. The suggested device counts are only a starting point; actual peak and wired-device counts matter. Check the technical assumptions, especially recording bitrates, storage/workloads, recovery objectives, AP coverage and VPN bandwidth. The plan will not generate if a required value or cross-field relationship is invalid.
2. **Analysis** — inspect the metrics and indicative equipment schedule. Read assumptions, security architecture and the acceptance checklist. Confirm whether the assumptions match your operational requirement. The schedule is not a priced quotation or an automatic SKU selection.
3. **Design** — start with the generated logical, physical and floor views. Use the untouched suggestion if sufficient. In Edit diagram, select and drag components, use connection anchors, change labels and adjust shapes. Choose **Floor layout → Edit diagram → Build floor** to construct the layout visually instead. Use floor actions only when you need room precision, a reference image, RF or cable review. No need to use the advanced workbench for a quick estimate.
4. **Export & review** — save a named local project/version or download editable JSON before refreshing; download PDF/Word documentation, drawings or supported CAD exchange as appropriate. Add project notes and use the quotation-review handoff for Sri Ranga to validate the proposed equipment and site requirements.

Changing input requirements locks subsequent steps until analysis is regenerated. Regenerating the suggested plan can replace manually edited diagrams after confirmation; save a project first.

## Save projects and manage version history

- **Save project** — after generating current analysis, save a project name and optional revision note from the top bar. Subsequent saves append immutable numbered versions; they never replace the previous revision. Save as new project creates an independent copy. The top bar indicates saved and unsaved edits; save again after changes. Complete any drawing and apply pending engineering edits first.
- **My projects** — select a saved project and a numbered revision, review its timestamp, note and parent revision, then open it. Opening a different revision asks before replacing an existing working plan. Restoring an earlier revision and saving again creates a new numbered revision based on that revision; newer versions are preserved. Delete versions or a project only after confirmation.
- **Scope and backup** — project versions use IndexedDB in the current browser (20 projects, 30 revisions per project, 1 MB UTF-8 JSON per version). This is explicit local saving, not account synchronization, cloud storage, collaboration or automatic background backup. Browser-data removal, private browsing and device loss can remove these copies. Avoid storing confidential plans on shared browser profiles; export the editable JSON for backup and transfer. Uploaded reference images, pending CAD previews, unapplied forms, selection previews and Undo history are not saved. Custom icon pixels, applied drawings, notes, building snapshots and engineering configuration are retained using the existing JSON format.

### Optional draft recovery

Open **Project privacy** and enable **Keep a recovery draft for this solution on this browser**. Once the status confirms an updated recovery draft, incomplete requirements and applied diagrams, engineering changes and notes can be recovered after a reload. On return, explicitly choose **Recover draft** or **Discard draft**; a draft never replaces the current project automatically. An unchanged saved version clears the working recovery copy. Recovering edited requirements returns to Requirements and keeps exports locked until validated analysis is generated again. The previous applied diagrams are retained until the user confirms replacing them.

One recovery draft (up to 1 MB of JSON) per solution type is kept separately from named versions. The browser writes it after a short idle period, with a best-effort flush when leaving the page. A crash before a successful write may lose the latest changes. A second tab cannot silently overwrite a newer recovery record: recover or discard the displayed draft explicitly. Disable recovery in Project privacy to remove its local draft; named versions remain. Blueprint raster images, unapplied engineering fields, gesture previews and Undo history are excluded. Do not enable on shared profiles; use named versions or JSON backups for important work. Browser clearing and device loss can remove local data.

## Understand the three architecture views

| View | What it expresses | How it helps |
|---|---|---|
| Logical network | Internet/WAN, firewall, switching, client and service zones, guest and management separation, server/backup and CCTV flows | Explain trust boundaries and intended connectivity independently of physical placement. |
| Physical infrastructure | Representative devices, infrastructure hierarchy, equipment connections and placement by floor/site | Discuss switches, rack and links, capacity, equipment selection and installation dependencies. |
| Floor layout | Measured-scale representative envelope, proposed room programme, walls, doors/windows, furniture, obstacles and device markers | Review coverage, equipment placement and cable paths against the physical workspace. |

The views are independent editable drawings, not a bidirectional live network digital twin. Changing annotations or drawing equipment does not automatically change the calculated equipment schedule. Reconcile any design changes with the requirement/analysis and final BOM.

## Floor editor: interaction guide

- **Select** — select a device, room or drawing; Properties/inspector gives labels, position, dimensions and object-specific fields. Use a pointer or the accessible component/connection controls.
- **Pan** — move the viewport without changing geometry. Blank-canvas drag pans; wheel/trackpad and pinch zoom, dedicated zoom controls and Fit restore orientation. The viewport does not need inner scrollbars.
- **Connect** — choose the Connect tool, tap a source device (or select one first), then tap multiple destination devices or anchors. Gold and green outlines distinguish the source and selected destinations; dashed preview links remain editor-only. Tap a destination again to deselect it. Pan empty space or zoom to reach another area. Choose **Review (n)** to open the connection review popup. Select Wired / Ethernet, Fibre optic, Wireless or VPN tunnel for each device, optionally set a label, or apply one type to active (non-skipped) destinations. Existing connections are identified for explicit update or skip. The picker supports keyboard and touch through the source and Add destination controls. Find destinations by name, type or identifier; devices already in the batch and the source are excluded. The live summary counts proposed new, changed and unchanged/skipped links before applying. Skipped destinations remain selected, but are excluded from bulk type changes and proposed-link previews. Choose Continue selecting to return to the diagram, or Apply connections to commit the whole batch in one Undo/Redo step. Multiple ambiguous parallel links require exact anchors or the existing inspector. The original Select-tool anchor drag/tap quick wired connection and manual add/edit/remove forms remain available. Wireless and VPN are logical associations, not measured cable runs; diagram links are separate from declared rack-port circuits.
- **Group select** — tap device markers to toggle selection, or drag a selection box from empty canvas space to select device centres within it. Drag a selected device to move the selected group together, preserving relative positions and staying within diagram bounds. A dashed outline previews the move. Choose **Arrange (n)** for the accessible device checklist. Search by name, type or identifier, use Selected only to inspect the full selection, and use Select shown to add the matching devices without clearing existing selections outside the filter. Clear selection clears the entire group. Identical device names include their identifiers to distinguish them. Then align left/right/top/bottom or align horizontal/vertical centres, and space centres evenly horizontally/vertically (three or more devices). Each applied move or alignment is one history step. Clear selection or change tools/views to leave the group. Room/wall geometry, links, equipment counts and stored storeys are not modified by group operations; verify device locations and collisions on measured floors. Use Pan, middle-button/Space drag or pinch to navigate without editing devices.
- **Room, Wall, Door, Window** — primary architectural controls. Select a room or wall to adjust its dimensions/properties. Switch on metre scale for measured tools. Snap and orthogonal drawing help alignment; they do not validate construction.
- **More tools** — rectangle/zone, furniture, dimension, approved passage, no-cable obstacle, line and text. Hover to reveal a compact, labelled icon grid without changing toolbar size; clicking pins the palette until another click or dismissal. Move away to dismiss an unpinned palette; touch/keyboard users tap or activate the summary, then select a tool, tap outside or press Escape. Selection remains active after hiding the palette. If space above is limited, the overlay uses available space below or a bounded floating panel. Custom device icons can be uploaded from supported image types; drag them from the component library or use the insert controls.
- **Build floor** — choose Office spaces or Facilities & custom; select a room template, then tap inside free or flexible/unallocated space to place its starting-size rectangle, or drag to create a measured rectangle. A placement inside a generated flexible region preserves the remaining space as smaller free regions. A tap on another generated suggested room asks for confirmation to repurpose its existing footprint, retaining existing walls, openings, furniture and devices for review. Confirmed/custom/imported rooms and circulation are protected; draw inside one contiguous available area and within the measured outline. If there is no fit, drag a smaller room or clear suggestions. The placement message and Cancel action stay beside the canvas; choose another tool or press Escape to cancel. Template dimensions are starting assumptions, not surveyed measurements. Draft perimeter walls are optional. The measured outline, walls, doors and exact-dimension tools remain accessible without another category. On touch and tablet layouts the floating palettes stay anchored to their toolbar row.
- **Clear suggested floor** — removes only remaining generated rooms, partitions, openings and furniture, with confirmation and Undo. Devices, links, custom/imported geometry, protected wall hosts and saved storeys remain.
- **Start blank floor** — starts the working visual board from scratch, after confirmation: all current floor drawings, equipment markers, links and the custom outline are cleared. The measured rectangular envelope, requirements, analysis, logical/physical drawings, saved storeys, custom icon library and engineering settings remain; the RF heatmap switches off until a new design is ready. Uploaded blueprint references and pending CAD previews are separate; remove them through their existing controls for a completely untraced canvas. Undo restores the cleared working drawing in one step. Build a new floor with room templates, freeform outline, exact walls, hosted doors, furniture and equipment; save it as a distinct storey if needed.
- **Draw outline, walls & doors** (inside Build floor) — opens a focused drawing workspace. Tap/click the corners of the irregular footprint in sequence (3–48 corners); the last edge closes automatically. Choose a corner to update it, enter exact X/Y coordinates in metres from the top-left of the envelope, or set a segment length and angle from the preceding point (0° right, 90° down). Switch off 0.1 m snap for finer visual placement. Inspect live area, perimeter and edge lengths; use Pan, zoom and Fit to view the drawing. Crossing, doubled-back, degenerate or out-of-envelope polygons are rejected. Use Set exact point or Set by length (or Enter in the relevant fields) to confirm typed values before Apply; unconfirmed field edits are not silently ignored. Apply stores the measured boundary with undo/redo; Cancel leaves the previous geometry unchanged.
- **Wall** — tap two endpoints or enter exact coordinates or length/angle, thickness and height; select an existing wall to refine it. A saved footprint constrains new precision walls. Turn off linked editing for non-orthogonal wall changes. Optional perimeter walls are draft geometry, and duplicate collinear wall segments are not added.
- **Door** — select or tap a host wall, then specify door width, height, offset from wall start and swing side; the preview shows the opening. Hosted openings must fit their wall and not overlap. Existing hosted doors follow compatible geometry edits; doors are not automatically approved cable passages.
- **Outline review** — the footprint does not silently resize the Requirements envelope or equipment estimates. Retain existing rooms and equipment for review, or explicitly clear remaining suggested rooms/walls when applying a new outline. Review devices and rooms outside the outline, especially after changing it. The footprint limits modeled floor RF sampling, AP placement and local cable routing; rectangular room presets must fit inside it. The JSON project (including saved storeys), DXF draft-floor boundary, PDF/Word diagram and measurement schedule preserve the irregular outline. The projected floor plane uses that footprint; IFC exports supported walls/openings as before, not a new arbitrary-polygon slab. Multi-storey slab collision and other existing building-level approximations still use the rectangular envelope. Verify all geometry, materials, interference, paths, equipment and quantities on site before installation.
- **Draft perimeter walls (optional)** — the builder can add 120 mm thick, 3 m high draft partitions with the room. Coincident shared wall segments are not added twice. These are editable proposed walls; enable proposed walls for predictive analysis only after review or confirm individual walls through existing property controls. Add openings separately. These starting values are not construction standards or site measurements.
- **Floor actions** — jump to Room dimensions, Import blueprint, Import CAD, Review Wi-Fi, Review cable routes or Add building storeys. Return to Diagram editor at any point.
- **History** — undo/redo applied edits; resetting generated diagrams replaces custom edits after confirmation. Save copies of significant variants.

The room programme is a proportional concept based on the entered area, width and room names; it is not an automated reading of building-code minimums, accessible egress or structural design. Actual rooms, wall construction and service routes must be surveyed.

## Optional engineering features and sequencing

Only open the tasks appropriate to your project. Do not treat every task as a required step. Engineering opens with compact Category and Task selectors on all screen sizes. Choose **Browse task tiles** for the existing grouped navigation and switch back whenever convenient; each group remembers its last task during the session. Use **Save a storey** to reach the prerequisite directly before opening MEP/rack/network workspaces. The existing conditional controls enforce prerequisites, draft protection remains in place, and contextual task guidance explains the next action.

### Floor, BIM, imports and recognition

| Function | What to do and what it produces | Customer value / verification |
|---|---|---|
| Room dimensions / office programme | Enter scale, generate or adjust a representative programme, edit dimensions and names | Rapid layout discussion; check room sizes against measured drawings. |
| Linked/parametric editing | Move aligned room boundaries and wall grid lines together; edit wall thickness/loss and hosted openings | Keep adjacent geometry coordinated without manually redrawing every room. Not full parametric BIM authoring. |
| BIM properties and schedules | Review wall/obstacle attributes, hosted openings, room boundary schedule and 3D projection | Share structured concept properties and quantities; confirm geometry and construction. |
| Blueprint reference & scale | Choose a private image; supply a known width, align offsets and opacity | Trace an existing floor and place network devices against it. The image is not saved in project JSON. |
| Feature detection | Find candidate strokes/walls or proposed layout features; review and select before applying | Reduce repetitive tracing; noise and ambiguous/complex drawings can create missed or false candidates. |
| Embedded text recognition | Run local OCR where supported; review proposed text and dimension/room associations | Speed transcription, not automatic semantic BIM or reliable scale determination. |
| CAD floor import | Select supported DXF or IFC entities/layers, confirm units, preview and apply editable supported geometry | Reuse a drawing without redrawing all supported entities. No native DWG or general-purpose CAD round-trip. |

### Floor analysis (cable routes and wireless)

| Function | What it does | Use and caution |
|---|---|---|
| Cable routing | Screens modeled paths around selected barriers and obstacles, using approved passages and clearance | Estimate cable runs, slack and unresolved routes. Real trays/penetrations and narrow passages require inspection. |
| Height & allowances | Models mounting/tray/ceiling height, rise/drop and allowances | Improve procurement and cable-length screening. Not an installation-certified 3D cable route. |
| Analysis results / 3D floor review | Summarizes resolved/unresolved routes and projected geometry | Explain horizontal and vertical assumptions; verify on site. |
| Wireless coverage | Estimates sampled RSSI/coverage using declared access points, assumed power, wall loss and geometry | Compare placement alternatives, not measured coverage or capacity guarantees. |
| RF interference and channels | Uses assumed interference/noise/activity, channel and signal settings; shows predictive comparisons | Identify candidate channel/placement improvements. Requires an actual spectrum and RF survey before installation. |
| AP placement suggestions | Generates draft candidate placement from the existing layout and AP assumptions | A starting point; inspect and apply reviewed candidates only. |

### Building systems

| Function | Input / result | Why useful |
|---|---|---|
| Storeys | Capture/edit independent modeled floors and elevations | Organize a multi-floor project rather than treating a whole building as one diagram. |
| Vertical risers | Mark modeled floor transitions | Identify proposed backbone pathways; confirm fire-stopping, approvals and physical access. |
| Inter-floor links | Declare connections and calculate modeled horizontal/vertical routes | Estimate backbone lengths and route dependencies. |
| Building RF propagation | Screen cross-floor propagation with entered materials/geometry/assumptions | Compare proposed placements across floors; not a calibrated RF survey. |
| Collision review and interactive 3D editor | Inspect model envelopes and detected intersections; position supported objects in the project | Surface coordination conflicts earlier; does not guarantee construction clearance or clash-free BIM. |
| IFC exchange | Preview supported IFC4 geometry and exchange supported model data | Collaborate using the implemented subset. It does not implement all IFC entities, parametric relationships or native BIM workflows. |

### MEP & cable coordination

| Function | Input / result | Customer benefit |
|---|---|---|
| Service solids | Model known structural and service envelopes | Visualize places where cabling may be obstructed. |
| Cable trays, sections and network routes | Define physical tray sections, connected segments, fill and assignments | Estimate tray space and route feasibility. |
| Parametric tray fittings | Enter fitting/radius geometry and compare with cable specifications | Screen bends, transitions and installation assumptions. |
| Cable segregation | Review data and power separation using the project rules and measurements | Identify possible separation conflicts; not electrical or regulatory certification. |
| Cable specifications | Enter manufacturer diameter, bend and directional installation limits | Improve fill/bend/pull screening with actual datasheet values. |
| Rack elevations | Specify rack, U positions, depth, power and weights; review conflicts/free space | Plan physical accommodation and expansion; verify load, airflow and equipment clearances. |
| Installation feasibility / coordination review | Review pulling limits, bend and modeled route/service conflicts | Plan a survey and installation method; verify the actual pathway, contractor method and code requirements. |

### Equipment & networks: four focused task groups

Use the existing equipment library and suggested layouts where they fit. Confirm real model numbers, revisions and datasheets before applying; templates are starter profiles, not a complete live OEM catalogue.

| Group and task | Modelled capability | Prerequisite / practical value |
|---|---|---|
| Equipment & racks · Equipment library | Selected manufacturer-specific equipment templates | Saved building/rack; seed a device profile from reviewed OEM information. |
| Rack placement | Suggested U placement for eligible modeled equipment | Defined rack/equipment; compare fit, then apply approved positions. |
| Port profiles | Device media, port roles, port counts and power properties | Declared installed equipment; foundation for port-level design. |
| Rack port view | Interactive front/rear port representations; exact supported template faceplates or generic profile views | Inspect occupied/free ports and map devices before installation. |
| Connectivity · Port connections | Port-to-port and passive patch continuity | Connect declared compatible ports; verify cable identification. |
| Port allocation | Suggest compatible available ports and complete passive paths | Review proposed assignments before applying; avoid unintended duplicate occupancy. |
| Uplink capacity | Rated circuit speed, entered demand and capacity screening | Complete modeled circuits; check bottlenecks and manufacturer interface ceilings. |
| Link aggregation | Model compatible member circuits and remaining capacity after a member loss | Complete rated parallel links; compare capacity, minimum links, LACP/static intent; not live configuration. |
| Optical links | Verify entered fibre, optical form/rate/wavelength pairing, reach, worst-case loss, directional budget, reserve and overload | Complete fibre circuit; exact transceiver/host support, measured loss and vendor datasheets still required. |
| Network redundancy | Review modeled alternative connectivity and shared failure points | Declared circuits/paths; identify common devices, links and racks. |
| Segmentation & routing · VLAN & IP planning | Suggest non-overlapping private IPv4 allocations and reserve addressing; review/edit subnets and DHCP ranges | Confirm actual networks and host demand, especially existing ranges and conflicts. |
| VLAN port assignments | Model access/trunk/native membership | Define VLANs and ports before evaluating reachability. |
| Spanning tree | Draft STP/RSTP/MSTP single-domain forwarding topology, root/path costs and blocked links | Select actual switch links/aggregation, priorities and bridge details. Not a convergence or vendor interoperability simulation. |
| Inter-VLAN gateways | Model ownership, SVI/subinterface/routed-port attachment and VLAN continuity | Review intended L3 owners and compatible port bindings; verify features and licenses. |
| Routed transit & policy | Review explicitly defined direct L3 transit, candidate static return routes and allow/deny policy intent | Confirm L3 capability, transit addressing and least privilege. No ACL/firewall rules are pushed, tested or enforced. |
| Power & environment · PoE review | Device demand, port and total PSE budget screening | Confirm PoE standards, negotiation, actual draw, temperature and model ratings. |
| Power distribution | PDU/UPS feeds, equipment loads, electrical capacity estimates | Confirm feeds and circuit ratings; obtain qualified electrical review. |
| Redundant power | Model separate A/B paths, shared sources and surviving load | Identify common failures; real supply independence must be verified. |
| UPS runtime | Input load/battery assumptions to estimate runtime | Check vendor runtime curves, aging, temperature and actual load. |
| Thermal review | Estimate equipment heat and capacity against entered cooling | Review room/rack cooling and airflow with a qualified engineer; not CFD. |

## Outputs, privacy and professional review

| Output | Use |
|---|---|
| Branded PDF | Share requirements, assumptions, indicative BOM, architecture, risks, applied engineering schedules and deployment checklist for review. |
| Editable Word document | Adjust narrative, notes and tables for internal collaboration. Rendered diagram images are not fully editable Word vector drawings. |
| JSON project | Re-open supported editable drawings, custom icons and model assumptions in the planner; save before leaving or refreshing. |
| Diagram exports and supported CAD/IFC exports | Share clean visual output and the supported portions of floor/building geometry. Editor dot grid is omitted. CAD/IFC formats do not preserve every planner-specific semantic field; JSON is the authoritative editable plan. |
| Quote handoff | Send the reviewed planning notes through the existing quote flow. Sri Ranga verifies availability, OEM specifications, costs and site requirements before any quote/order. |

Reference images and working state are local during planning; explicit saved revisions remain in the current browser and are not uploaded to a server or external AI service. JSON excludes reference-image backgrounds; custom icon pixels can be retained. Download the project and keep confidential floor/RF/security information securely. The report reflects user-provided and applied planning settings. Results are estimates, not verified measurements or security/electrical/building approval.

**Recommended acceptance sequence:** confirm actual requirement → site survey and measured scale → validate hardware/firmware/licensing and physical connectivity → review security zones, ACL and return paths → perform RF and cable certification/survey → validate power, cooling and installation with qualified personnel → approve actual BOM/quotation → test, document and hand over.

## Design principles reviewed

The following public references informed the workflow, not the visual implementation:

- [Ubiquiti — Introducing the next generation of UniFi Design Center](https://blog.ui.com/article/introducing-the-next-generation-of-unifi-design-center): floor-first setup, input from a plan, zone/client context, proposed device placement and review.
- [NetAlly — AirMapper survey guidance](https://www.netally.com/user-guides/link-live/Content/airmapper-surveys.htm): calibrated floor plans and the distinction between measured Wi-Fi surveys and planning assumptions.
- [Cisco Meraki — Channel Planning Overview](https://documentation.meraki.com/Wireless/Operate_and_Maintain/User_Guides/Radio_Settings/Channel_Planning_Overview): separate channel planning from the general network configuration and present reviewable channel context.

Sri Ranga's interface retains its original brand and implementation. The above are independent design references, not claims of feature parity or vendor endorsement.

## Maintainer notes

- The UX module changes the presentation of existing live input elements and navigation; FormData names and project schema are unchanged. No database migration, new external API, new infrastructure/service, payment, account, catalogue/image or quotation workflow change is needed.
- New grouped task navigation keeps keyboard access and existing task IDs, including mobile task selection. Hidden invalid settings are revealed for correction; submitting a separate form warns if other drafts would be discarded.
- The gateway fix uses the already modeled edge endpoints for routed-port and subinterface attachment, avoiding a device-only false positive. A declared physical attachment to an aggregation member is not treated as a verified routed logical bundle.
- Prefer further usability and correctness fixes over additional feature development: validate real customer scenarios, review reports with engineers, measure workflow completion time and improve clearly documented uncertainty before expanding the scope.

## Floor editor and engineering workflow refinement

1. Start with the visual floor plan. **Fit floor plan** frames the scaled floor, equipment and drawing annotations; each architecture view remembers its own camera until the suggested plan is restored. Use the wheel/pinch to zoom, drag empty space to pan, or use the Pan tool.
2. Tap a component to select it; use **Focus** to inspect it or **Properties** to edit it. The floor inspector shows the device position in metres from the top and left edges. Diagram coordinates remain available under a disclosure. Negative/out-of-floor positions intentionally allow exterior equipment; positions are not verified installation points.
3. Tap a library component for a free suggested position, or drag it to a preferred point. If a crowded plan has no suitable free spot, place it manually. Draw walls, rooms and measurements by dragging; the live size indicator shows metres (and area for rectangles) without being exported. A single accidental tap no longer creates a default wall or room on a scaled floor.
4. Move between the board and properties using the contextual actions, including **Back to diagram** on smaller screens. Editing a saved storey opens its snapshot on the board; use **Update from board** to write changes back to that storey.
5. Engineering tasks provide one relevant next-step shortcut where applicable, including prerequisites (storeys, rack elevation, port profiles, connections and VLAN bindings). Saved review results appear first, with editing settings still accessible. Follow the existing task groups or the shortcut at your own pace.
6. An **Unapplied changes** notice identifies pending engineering form edits. Applying another form, switching records/categories, or undoing changes may rebuild the workspace; when this would discard tracked edits, the planner asks for confirmation. Cancel to continue editing. Individual task tabs can be changed without rebuilding the category. Applied changes, not unfinished inputs, are included in exports; save a JSON project before leaving or refreshing.

Scale and geometry are planning assumptions, not surveyed measurements. Device placement, RF/cable estimates, capacity and security recommendations still require professional and OEM validation. No new engineering method or project schema was introduced in this refinement.

### Architectural visual review

The scaled floor uses distinct room-use surfaces, layered walls and existing door/window symbols, detailed top-down furniture, perimeter dimensions from the supplied envelope, and contrasting network/security/compute markers. Unallocated space is hatched rather than populated with speculative equipment. Furniture symbols and room colours are illustrative, not construction finishes, VLAN zones, RF coverage or equipment dimensions.

- **Floor & network** presents the combined plan. **Floor details** de-emphasizes device/connection graphics; **Network details** de-emphasizes furniture. All objects remain editable and predictive RF overlays remain visible. These are temporary viewing preferences, not engineering settings.
- **Expand floor canvas** on desktop gives the plan more room; restore the split view for side-by-side properties. On smaller screens the full-width board and inspector stack automatically.
- Tap a room interior without dragging to select it; drag empty space to pan as before. Hover over a marker or room on pointer-enabled screens to read its full name and measured context. In crowded plans, some labels are shortened or omitted to avoid obstructing device markers; the inspector and report schedules contain the complete names.
- All downloaded plans retain the combined architectural presentation, without the editor's dot grid, transient view emphasis, selection outlines or hover cards. A viewport-fixed metre scale and the applied predictive RF threshold key remain readable while zooming or panning. The visual diagram is rendered at a higher resolution in PDF and Word. The irregular outline is retained in JSON and DXF and bounds the supported RF/cable analysis as described above. Existing IFC supported-wall/door output, equipment sizing and commercial document templates are unchanged.

### Saved-version review and precise wall openings

- In **My projects**, select a project with at least two saved versions and choose **Compare versions**. Select a baseline and a comparison version. Switch between logical, physical and floor views. Added, removed and modified devices, drawings and connections have distinct outlines and a text change schedule; requirements, notes and indicative equipment schedule are available separately. Reversing the comparison reverses addition/removal. This read-only review does not open, restore, edit or create a version and does not compare unsaved edits. It matches stable object IDs and link anchors, so independently regenerated layouts may appear as additions/removals. Engineering/building settings are flagged at model level rather than compared field by field; RF heatmaps and calculated cable routes are omitted. If scale changed, compare the dimension/requirement values as well as the drawn geometry.
- On a measured floor, use **Snap** to attach the end of a wall to an existing wall endpoint or its interior. With **Orthogonal** enabled, intersections respect the drawing axis. Guides are transient and never exported. These joins are geometric; they do not guarantee a closed room, approved construction or validated site dimensions.
- With Snap enabled, start a Door or Window drag close to a wall and drag along it to set the opening width. The gold guide identifies the host, and offsets are placed in 0.05 m increments. Overlaps and invalid dimensions are rejected. With Select, drag the opening along the same wall or resize at an endpoint. **Properties → Edit hosted opening dimensions** opens the existing BIM properties to enter exact offset, width, height and sill. These remain proposed openings; confirm dimensions, swing, material and actual installation on site. Doors/windows are not approved cable passages. Turn Snap off, or draw away from a wall, to keep a schematic (unhosted) mark.
- Named versions and comparison remain local to the browser; use the existing JSON backup when moving to another device. No persistence schema change or new backend dependency is required.

### Device alignment and connection review

- **Snap** is available in all three architecture views. During a deliberate single-device drag, nearby matching centres or symbol edges produce gold alignment guides. On a measured floor, a device inside a room can also align to its centre axes. The live measurement displays the device's position from the floor's left/top edges. Turn Snap off for free placement, or hold Alt during a mouse drag to temporarily bypass device alignment. A short tap/jitter only selects the device. Group arrangement remains an explicit tool; exact property values are still editable. These guides align the drawing symbols, not measured equipment footprint, mounting space, cable clearance or RF coverage.
- Select a device to emphasize connections attached to it; other links remain visible but subdued. The compact contextual **Links (n)** action opens the existing connection editor filtered to that device. Use **Show all** to return to the full list. Tap empty canvas to clear a selection; dragging empty space still pans. Link types, labels, anchor editing, multi-device connection workflow, and undo/redo are unchanged.
- Logical and physical diagrams retain their configured endpoint anchors and automatically try a short orthogonal display detour when another device obscures the original link. Where space allows, link labels move to unobstructed points on the path. If no supported simple corridor is available, the existing path remains visible; routes may still cross or overlap other links in dense diagrams. This is only presentation. The visual floor plan's optional wall-aware physical cable calculation and unresolved-link reporting are unchanged. Exported logical/physical diagrams and the saved-version visual comparison use the same schematic routing; the selection focus and alignment guides are editor-only.

### Schematic connectivity screening

In Design or Export, open **Review design**, then choose **Schematic connectivity**. The review presents all three independent working boards (logical, physical and floor): number of drawn markers and links, connected groups, isolated markers and potential link/marker dependencies. Each marked dependency is a drawn edge or marker whose removal would split its own connected group; distinct parallel links are counted independently. Select a finding to open the associated editor. These are read-only graph checks and do not change geometry, equipment, links, history, or saved storeys. Separate networks or unused markers can be intentional. All drawn link types (including wireless and VPN associations) are undirected for this preliminary screen; it neither models VLAN policy, forwarding, physical independence, actual service failure, media capacity, electrical feeds nor device failover. Use the existing optional network circuits, VLAN, uplink, optical and redundancy tasks for detailed reviews.

### Consolidated design review

1. From **Design** or **Export**, choose **Review design**. No extra wizard step or mandatory input is introduced. The review reads the applied design, not the open form's unapplied edits, and does not modify drawings, project versions, equipment quantities or documents.
2. Choose **All findings**, **Action needed** (modeled conflict or unresolved result), **Verify** (assumption or estimated result to check), or **Not configured** (optional missing input or study). Select a review section to see its model metrics and related findings. The counts are review records, not unique defects; one conflict can affect multiple studies. The absence of findings is not design approval.
3. Open a finding's task button to inspect the existing floor, engineering or systems controls. If changing the task would discard unapplied changes, the existing confirmation remains in effect. Cancel to keep editing. Use **Return to plan** to close the review without navigating.
4. Wireless planning shows sampled coverage against entered RSSI, SNR and (when enabled) SINR thresholds. Cable routing shows the modeled resolved/total path count and summed estimated length including entered allowances, excluding unresolved paths. The working floor and saved building storeys are reviewed separately; update saved storeys explicitly after board edits. Optional building, installation, power and network studies use their existing model assumptions and limits.
5. Reopen the review after applying changes. The summary is computed locally and is not an approval gate or new exported document. Existing detailed schedules in the Sri Ranga report and the project backup remain available. These bounded models are estimates, not RF measurements, installation approval, electrical or security certification, live network configuration, or manufacturer compatibility confirmation.

### Finding and selecting objects in dense plans

- With **Select** active, choose **Find object** in the existing selection strip. Search the current logical, physical or visual drawing by name, type, room use or imported CAD layer; narrow the list to devices, rooms/spaces, walls/drawings or annotations. Results are paginated. This is an object locator, not a new engineering task or a change to the layout.
- Tap an overlapping location normally, then choose Find object. **At last tap** lists selectable devices, marks and containing spaces at that world point (using the existing hit tolerance for drawing strokes). If several objects are present, the finder starts with that location; choose **All objects** to search the entire view. Tapping and dragging retain their previous behavior. The nearby list relates to the current drawing and last selection, not a physical collision estimate.
- Results include the object type and measured position relative to the floor envelope, room width/depth and area, linear dimensions, entered mounting height or wall thickness where applicable, and CAD layer. Non-measured diagrams show diagram coordinates, not metres. Dimensions are based on the existing model, not a site survey. Full details remain visible in the finder even when the compact selection strip truncates a long label.
- Select a result to open the existing Properties inspector. **Zoom to selected object** defaults on when searching all objects and off when selecting at the last tap, so you can keep the same view while disambiguating overlapping geometry. Selecting the same inspector object preserves its current form. Selecting a different object warns before discarding tracked unapplied editor-form edits. Cancel to continue working. The finder itself adds no history entry and is not exported, saved, or used for engineering calculations.

### Precise snapping and resize gestures (measured floor)

Use the existing **Snap** control to align a wall or room to a real room edge, wall endpoint or the measured floor perimeter. An irregular outline is used instead of its bounding rectangle when one has been drawn. The **Dimension** tool can also snap to equipment centres, and to points along room, wall and floor edges for an exact measurement. The indicator identifies the target; the existing live dimension readout shows the measured result. Coordinates along an edge are not rounded to the fallback 0.1 m grid.

At low zoom the snap radius is limited to 0.55 m as well as a screen-pixel threshold; zoom in for a tight fit. With Snap off, drawing retains its free-position behaviour, and Orthogonal continues to constrain walls independently. Door and window hosting still uses the existing wall-specific validation.

A tap or very small pointer movement no longer changes a room, wall or endpoint. When dragging a resize handle on touch or mouse, the handle retains its original offset from the point you grabbed, so it does not jump to the pointer. A cancelled gesture restores the previous model, while a completed edit remains one undoable operation. These refinements do not change sizing inputs, RF models, routing or document schemas; verify actual dimensions on site.

### Smooth diagram editing on larger plans

The editor redraws only once per available browser animation frame during rapid dragging, resizing, wheel zoom, pinch zoom and panning. Camera-only actions reuse the existing diagram artwork. The latest measured geometry still updates immediately; releasing a drawing gesture commits the final position and regenerates the complete diagram, including its existing analysis overlays. Switching away from an unfinished gesture discards that temporary edit instead of carrying it to another view or project. No settings or extra controls are required. Exported documents use the original full-quality renderer, independent of editor frame scheduling.

The dedicated local renderer is part of the storefront's normal asset allowlist and build fingerprint. Browsers without an animation-frame API retain synchronous rendering. Actual responsiveness depends on project complexity, device capability and zoom; split unusually dense layouts across representative storeys for easier review.
