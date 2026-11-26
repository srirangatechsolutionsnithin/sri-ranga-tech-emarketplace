# Dependency audit

| Item | Result | Source |
|---|---|---|
| Direct runtime dependencies | small set (express, pg, zod, argon2, helmet, nodemailer, multer-style upload handling, etc., see `package.json`) | read |
| `npm audit` | 0 vulnerabilities, recorded in `docs/SECURITY_REVIEW.md` by an earlier session with network access | **not re-run here (no registry access)** |
| SBOM | CycloneDX, 281 components, `SECURITY_AUDIT/sbom.cdx.json`, generated from the lockfile (`npm sbom`) | run here |
| Lockfile | present, CI uses `npm ci` | read |
| Automation added | Dependabot (npm, Docker, Actions, weekly), OSV scanner, Trivy image scan, CodeQL, SBOM artifact | YAML parsed; **jobs not yet executed** |
| Semgrep | job red since before this work (11 findings, triage in `SECURITY_TEST_RESULTS.md`) | CI history |
| Licences | not reviewed | |
| Pinning | actions and images pinned by version tag, not digest (recommend digest pinning later) | read |

Policy: critical/high advisories patched within 7 days, medium within 30; review Dependabot PRs weekly; never merge on a red check.
