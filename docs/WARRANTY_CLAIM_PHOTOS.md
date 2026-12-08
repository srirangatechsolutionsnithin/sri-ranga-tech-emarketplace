# Warranty claim photos (December 2026)

Customers can attach pictures to a warranty claim they have raised; service staff can read them. This closes the "photo attachments on warranty claims" gap listed under Phase 6 in `IMPLEMENTATION_ROADMAP.md`.

- **Storage**: migration 035 (down script included) adds `warranty_claim_files(file_id, warranty_id)` and the file kind `warranty_claim`. Files go through the existing `ingest` path: real file type check, size limit (5 MB), optional ClamAV scan, stored outside the web root.
- `POST /api/v1/warranties/:id/claim-photos` (raw bytes, as for tickets): PNG or JPEG only; the record must belong to the caller (or the organisation, for a role that may manage service records) and must already have a claim (409 `no_claim`); at most five per record (409 `too_many_photos`). Audited as `warranty.claim_photo` with the file id only.
- `GET /api/v1/warranties/:id/claim-photos`: the owner's list; another customer gets 404.
- `GET /api/v1/admin/service/warranties/:id/claim-photos` (`service:read`): staff list.
- `GET /api/v1/files/:id`: a `warranty_claim` file is served to the owner (organisation scope applies) and to staff with `service:read`; everyone else gets 404.
- Customer screen: Warranty & AMC, "Photos" button beside each claim lists the pictures and lets the customer add more. Staff screen: the warranty dialog shows the customer's photo links.
- Not covered: deleting a photo, PDF or video attachments, image resizing or EXIF stripping, photos before a claim exists.
- Tests: `test/warranty-claims.test.js` (ownership, 404s, type and count limits, staff access, audit).

## Privacy and removal (added 2026-12-08)

- **Metadata stripped on upload** (`src/imgclean.js`, no dependencies, applied before scanning and storage): JPEG GPS position, camera and owner details (Exif, XMP, IPTC) and comments are removed; JFIF, the colour profile and the picture orientation are kept so photos are not shown sideways. PNG text, time and Exif chunks are removed. Anything that does not parse cleanly is stored unchanged. Tests: `test/imgclean.test.js`.
- **Remove a photo**: `DELETE /api/v1/warranties/:id/claim-photos/:fileId`, owner (or a member with `service:write`) only, and only while the claim is "claimed" or "in progress"; once decided, photos stay as evidence (409 `claim_decided`). The file row and the stored file are deleted and the removal is audited (ids only). Staff cannot delete. The list response carries `can_delete`.
- Not done: stripping metadata from photos uploaded before this change.
