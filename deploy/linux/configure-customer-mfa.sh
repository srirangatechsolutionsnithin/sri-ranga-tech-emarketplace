#!/usr/bin/env bash
# One-time, local operator provisioning. Never print or send the key to GitHub.
set +x
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/lib/common.sh"
usage() { cat <<U
Usage: sudo bash deploy/linux/configure-customer-mfa.sh [--config FILE]
Enable encrypted customer MFA on a running installation (migration 049 applied).
Keeps existing keyrings. Refuses to generate a replacement if encrypted secrets
already exist or the database cannot be checked. Recreate the API using the normal
deployment process afterward. Back up the keyring separately in protected storage.
$(usage_common)
U
}
srs_init "$@"
require_root
[[ ${#EXTRA_ARGS[@]} == 0 ]] || die "Unknown option"
srs_load environment deployment
[[ -f "$ENV_FILE" && ! -L "$ENV_FILE" ]] || die "A regular production environment file is required."
[[ "$(stat -c '%u:%a' "$ENV_FILE")" =~ ^0:(400|600)$ ]] || die "Production environment must be root-owned with mode 600 or 400."
have python3 || die "python3 is required."
have flock || die "flock is required."
# Never source the .env, print its values, or put a key in process arguments.
# The parser checks duplicate/malformed assignments instead of appending an
# ambiguous second value. During an actual write the previous bytes are compared.
lock="$ENV_FILE.mfa-provision.lock"
if [[ "$DRY_RUN" != 1 && "$CHECK_ONLY" != 1 ]]; then
  umask 077
  exec 9>"$lock"
  flock -n 9 || die "Another MFA provisioning operation is running."
fi
inspect_keyring() {
  python3 - "$ENV_FILE" "$1" <<'PY'
import base64, os, re, secrets, stat, sys, tempfile
path, action = sys.argv[1:]
def stop(message):
    print(message, file=sys.stderr)
    sys.exit(1)
try:
    with open(path, "rb") as f:
        data = f.read()
        info = os.fstat(f.fileno())
    if info.st_uid != 0 or stat.S_IMODE(info.st_mode) not in (0o400, 0o600):
        stop("Production environment permissions changed; aborting.")
    lines = data.splitlines(keepends=True)
    hits = [(i, m.group(1).strip()) for i, line in enumerate(lines)
            if (m := re.match(rb"^[ \t]*(?:export[ \t]+)?MFA_ENCRYPTION_KEYS[ \t]*=([^\r\n]*)", line))]
    if len(hits) > 1:
        stop("Duplicate MFA_ENCRYPTION_KEYS assignments; resolve securely before proceeding.")
    value = hits[0][1] if hits else b""
    if value[:1] in (b'"', b"'") and value[-1:] == value[:1]:
        value = value[1:-1]
    if value:
        ids = set()
        for item in value.split(b","):
            match = re.fullmatch(rb"\s*(\d{1,3}):([A-Za-z0-9+/_=-]+)\s*", item)
            if not match:
                stop("Existing MFA keyring is malformed; restore or correct it securely.")
            key_id = int(match[1])
            key = match[2].replace(b"-", b"+").replace(b"_", b"/")
            try:
                decoded = base64.b64decode(key + b"=" * (-len(key) % 4), validate=True)
            except ValueError:
                stop("Existing MFA keyring is malformed; restore or correct it securely.")
            if not 1 <= key_id <= 255 or key_id in ids or len(decoded) != 32:
                stop("Existing MFA keyring is malformed; restore or correct it securely.")
            ids.add(key_id)
        print("configured")
        sys.exit(0)
    if action == "inspect":
        print("missing")
        sys.exit(0)
    line = b"MFA_ENCRYPTION_KEYS=1:" + base64.b64encode(secrets.token_bytes(32)) + b"\n"
    if hits:
        lines[hits[0][0]] = line
        updated = b"".join(lines)
    else:
        updated = data + (b"\n" if data and not data.endswith(b"\n") else b"") + line
    # Atomic replacement, mode 0600, no plaintext temporary files left behind.
    fd, temp = tempfile.mkstemp(prefix=".mfa-env-", dir=os.path.dirname(path) or ".")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(updated)
            f.flush()
            os.fsync(f.fileno())
        with open(path, "rb") as f:
            if f.read() != data:
                stop("Production environment changed during provisioning; retry.")
        os.replace(temp, path)
        print("created")
    finally:
        if os.path.exists(temp):
            os.unlink(temp)
except (OSError, ValueError):
    stop("Unable to safely inspect or update the production environment.")
PY
}
state="$(inspect_keyring inspect)" || die "MFA configuration was not changed."
if [[ "$state" == configured ]]; then
  ok "Existing MFA keyring retained (values not shown)."
  exit 0
fi
if [[ "$CHECK_ONLY" == 1 || "$DRY_RUN" == 1 ]]; then warn "MFA keyring is missing; no changes made."; exit 0; fi
# Query through the running API's existing, restricted connection; never dump
# secrets or query values. A configured runtime with missing host file could be
# the last copy of a key: do not replace it. A query failure is also fail-closed.
status="$(compose exec -T api node --input-type=module - 2>/dev/null <<'JS'
import pg from 'pg';
if (process.env.MFA_ENCRYPTION_KEYS?.trim()) { console.log('runtime-keyring'); process.exit(0); }
const pool = new pg.Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
try {
  const {rows:[row]} = await pool.query("SELECT EXISTS(SELECT 1 FROM users WHERE mfa_secret LIKE 'enc1:%') OR EXISTS(SELECT 1 FROM customer_mfa_pending) AS sealed");
  console.log(row.sealed ? 'encrypted-records' : 'empty');
} catch { process.exitCode=1; }
finally { await pool.end(); }
JS
)" || die "Could not verify the running database. Check API health and migration 049; no key was generated."
[[ "$status" == empty ]] || die "Existing runtime keyring or encrypted MFA records found. Recover the original keyring securely; no replacement generated."
state="$(inspect_keyring create)" || die "MFA configuration was not changed."
[[ "$state" == created || "$state" == configured ]] || die "Unexpected provisioning status."
ok "MFA keyring configured in the protected production environment (value not shown)."
log "Securely back up the keyring separately. Recreate the API with the normal deployment/update procedure."
