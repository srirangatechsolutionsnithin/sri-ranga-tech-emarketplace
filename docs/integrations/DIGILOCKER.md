# DigiLocker login and document retrieval

**Status: adapter, configuration, tests and docs complete. Awaiting DigiLocker requester approval and credentials. Not live.**

## Flow (OAuth 2.0 authorization code with PKCE S256)
`POST /digilocker/{login|link|documents}/start` -> returns the provider authorize URL -> user authenticates and consents at DigiLocker -> browser returns to `GET /digilocker/callback` -> the server exchanges the code, reads the identity, and finishes.

## Controls
* `state` is random, stored only as a hash, single use (atomic claim), 10-minute TTL. The PKCE verifier is AES-256-GCM encrypted with the transaction id as AAD. `redirect_uri` comes only from configuration.
* The callback validates query values and redirects to a fixed status word. Nothing from the query is reflected.
* The provider subject is stored as an HMAC (`DIGILOCKER_SUBJECT_KEY`). Raw government identifiers are not stored.
* **Login** works only for an already-linked customer account. There is no automatic link by email. Staff accounts and locked accounts cannot sign in this way. The application issues its own session cookie; DigiLocker tokens never reach the browser and are discarded or revoked after use.
* **Link** requires an existing signed-in session. Conflicts (subject linked elsewhere, user linked to another subject) are denied and audited.
* **Documents** need separate, explicit consent (`digilocker_document_retrieval`) and an issuer allowlist. Only metadata and a hash are kept; document content is not stored. `retention_until` defaults to 180 days.
* Withdrawing consent revokes the link.

## Not implemented
Creating a new account from a DigiLocker identity alone is deliberately deferred; it needs a product and legal decision.
