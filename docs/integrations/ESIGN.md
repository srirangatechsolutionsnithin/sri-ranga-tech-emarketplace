# eSign through an authorised ESP

**Status: adapter, configuration, tests and docs complete. Awaiting ESP/ASP onboarding and credentials. Not live. No signature verifier is wired, so signed documents stay `REQUIRES_MANUAL_REVIEW`.**

## Flow
1. Staff create an agreement (`POST /admin/agreements`, PDF). It is hashed (SHA-256) and stored.
2. The customer gives explicit `esign` consent, then `POST /agreements/:id/sign`. The ESP initiate response must return a redirect host on the allowlist.
3. The ESP calls `POST /esign/callback`. Authentication is HMAC-SHA256 over the raw body (optional timestamp window). Duplicate event ids are ignored (idempotent). Unsigned or invalid callbacks are rejected and audited as security events.
4. The signed PDF is fetched in binary mode and inspected: the original bytes must be a prefix, the signature ByteRange must cover the document, and Contents must be present.
5. `VERIFIED` only if a real `signatureVerifier` (cryptographic signature and certificate chain) confirms it. Otherwise `REQUIRES_MANUAL_REVIEW` with `signature_checked=false`; staff decide with a mandatory note.
6. Downloads are owner or authorised staff only, audited, with the stored hash re-checked at read time.

## To go live
Provide ESP credentials and field mappings in `ESIGN_*`, and inject a signature verifier into `createIntegrations({ signatureVerifier })`. Confirm the agreement wording with counsel.
