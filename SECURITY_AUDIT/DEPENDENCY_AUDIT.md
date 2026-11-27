# Dependency audit

| Item | Result | Source |
|---|---|---|
| Direct runtime dependencies | small set (express, pg, zod, argon2, helmet, nodemailer, multer-style upload handling, etc., see `package.json`) | read |
| `npm audit` | 0 vulnerabilities, recorded in `docs/SECURITY_REVIEW.md` by an earlier session with network access | **not re-run here (no registry access)** |
| SBOM | CycloneDX, 281 components, `SECURITY_AUDIT/sbom.cdx.json`, generated from the lockfile (`npm sbom`) | run here |
| Lockfile | present, CI uses `npm ci` | read |
| Automation added | Dependabot (npm, Docker, Actions, weekly), OSV scanner, Trivy image scan, CodeQL, SBOM artifact | YAML parsed; **jobs not yet executed** |
| Semgrep | last log available (ci run on `b67b4db`): "Found 0 findings (0 blocking) from 235 rules"; `ci.yml` was later deleted on `main`, so Semgrep no longer runs | CI history |
| Licences | not reviewed | |
| Pinning | actions and images pinned by version tag, not digest (recommend digest pinning later) | read |

Dependabot ignores major-version bumps (a planned upgrade with tests is needed for those) and stays on the Node 22 LTS image; security updates still open PRs. On 26 Nov 2026 a major bump (express-rate-limit 7 to 8) was merged from Dependabot before any test could run; the code only uses options that version still supports, but it should be confirmed after deployment.

Policy: critical/high advisories patched within 7 days, medium within 30; review Dependabot PRs weekly; never merge on a red check.
