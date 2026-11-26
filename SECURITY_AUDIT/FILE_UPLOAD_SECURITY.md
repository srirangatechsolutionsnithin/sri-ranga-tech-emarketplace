# File upload security

Controls found in code: size caps per upload type; extension allow-list plus magic-byte sniffing (PDF, PNG, JPEG, and similar); generated server-side file names (original name stored only as metadata); files stored outside the web root and streamed through an authenticated route with ownership check; `Content-Disposition: attachment` and `nosniff`; optional ClamAV scan with fail-closed behaviour (a scanner error refuses the upload); no archive extraction; no image processing library that parses attacker input.

Gaps / not tested: no live test with polyglot, zip-bomb, oversized or malformed files; ClamAV is optional so deployments without it rely on sniffing alone; no per-user storage quota; storage is local disk on the VM (not covered by the DB backup unless the files directory is included, see F-09).

Status: PARTIAL.
