#!/usr/bin/env bash
# Offline tests for the installer: OS/arch classification from fixture os-release files, safety refusals, idempotence,
# redaction. Needs no root, no Docker daemon, no network. Run: bash deploy/linux/test/run-tests.sh
set -u
T_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; LINUX="$T_DIR/.."
PASS=0; FAIL=0
eq() { if [[ "$2" == "$3" ]]; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); echo "FAIL: $1 (expected '$3', got '$2')"; fi; }
has() { if grep -q -- "$3" <<<"$2"; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); echo "FAIL: $1 (output lacks '$3')"; fi; }
hasnt() { if grep -q -- "$3" <<<"$2"; then FAIL=$((FAIL+1)); echo "FAIL: $1 (output unexpectedly has '$3')"; else PASS=$((PASS+1)); fi; }

# --- OS classification (each in a subshell so state cannot leak) ---
cls() { ( export OS_RELEASE_FILE="$T_DIR/fixtures/$1" SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/os-detection.sh"; detect_os 2>/dev/null; echo "$OS_ID|$OS_FAMILY|$SUPPORT|$DOCKER_METHOD" ); }
eq "ubuntu 24.04"   "$(cls ubuntu-24.04)"   "ubuntu|debian|supported|docker-ce-apt"
eq "ubuntu 18.04"   "$(cls ubuntu-18.04)"   "ubuntu|debian|best-effort|docker-ce-apt"
eq "debian 12"      "$(cls debian-12)"      "debian|debian|supported|docker-ce-apt"
eq "kali uses distro packages (no Docker CE repo, no codename substitution)" "$(cls kali-rolling)" "kali|debian|supported|distro-apt"
eq "oracle linux best effort" "$(cls oracle-linux-9)" "ol|rhel|best-effort|docker-ce-dnf"
eq "alpine unsupported"  "$(cls alpine-3.20)"   "alpine|alpine|unsupported|none"
eq "debian derivative (mint) is NOT treated as debian" "$(cls linuxmint-22)" "linuxmint|debian|unsupported|none"

# --- explain_support stops safely on unsupported / best-effort ---
out="$( export OS_RELEASE_FILE="$T_DIR/fixtures/alpine-3.20" SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/os-detection.sh"; detect_os; explain_support 2>&1 )"; rc=$?
eq "unsupported exits non-zero" "$rc" "1"; has "unsupported message" "$out" "not supported"
out="$( export OS_RELEASE_FILE="$T_DIR/fixtures/oracle-linux-9" SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/os-detection.sh"; detect_os; explain_support 2>&1 )"; rc=$?
eq "best-effort needs flag" "$rc" "1"; has "best-effort hint" "$out" "allow-experimental"
out="$( export OS_RELEASE_FILE="$T_DIR/fixtures/oracle-linux-9" SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init --allow-experimental; source "$LINUX/lib/os-detection.sh"; detect_os; explain_support 2>&1 )"; rc=$?
eq "best-effort allowed with flag" "$rc" "0"

# --- architecture mapping; a foreign target is a cross build and is never executed ---
arch() { ( m="$1"; uname() { echo "$m"; }; export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; shift_args=("${@:2}"); srs_init "${shift_args[@]}"; source "$LINUX/lib/architecture.sh"; detect_arch >/dev/null 2>&1; echo "$HOST_ARCH|$TARGET_PLATFORM|$CROSS" ); }
eq "x86_64 host"            "$(arch x86_64)"                               "amd64|linux/amd64|0"
eq "aarch64 host"           "$(arch aarch64)"                              "arm64|linux/arm64|0"
eq "x86_64 -> arm64 cross"  "$(arch x86_64 --architecture arm64)"          "amd64|linux/arm64|1"
eq "arm64 -> amd64 cross"   "$(arch aarch64 --architecture amd64)"         "arm64|linux/amd64|1"
out="$( uname() { echo riscv64; }; export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/architecture.sh"; detect_arch 2>&1 )"; rc=$?
eq "unsupported CPU stops" "$rc" "1"; has "cpu message" "$out" "Unsupported CPU"

# --- memory check is swap-aware (small cloud VMs) but never accepts too little physical RAM ---
mem() { local f; f="$(mktemp)"; printf 'MemTotal: %d kB\nSwapTotal: %d kB\n' $(( $1 * 1024 )) $(( $2 * 1024 )) >"$f"
  ( export SRS_CONFIG=/nonexistent MEMINFO_FILE="$f" OS_RELEASE_FILE="$T_DIR/fixtures/ubuntu-24.04"; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/os-detection.sh"; source "$LINUX/lib/architecture.sh"; source "$LINUX/lib/dependency-check.sh"
    detect_os >/dev/null 2>&1; detect_arch >/dev/null 2>&1; preflight 2>&1 | grep -E "Memory:" | sed -E 's/^ +//' | cut -d' ' -f1 ); rm -f "$f"; }
eq "1 GB RAM, no swap fails"        "$(mem 1024 0)"    "FAIL"
eq "1 GB RAM + 2 GB swap passes"    "$(mem 1024 2048)" "ok"
eq "2 GB RAM passes"                "$(mem 2048 0)"    "ok"
eq "600 MB RAM + 4 GB swap fails"   "$(mem 600 4096)"  "FAIL"

# --- environment validation never prints secrets and rejects unsafe files ---
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
good="$tmp/env"; mig="$tmp/migrate"
cat >"$good" <<'E'
NODE_ENV=production
PUBLIC_URL=https://emarket.sri-ranga.com
DATABASE_URL=postgresql://srs_emarket_app:SUPERSECRETPW@ep-a-pooler.ap-southeast-1.aws.neon.tech/db?sslmode=verify-full
PAYMENT_WEBHOOK_SECRET=0123456789abcdef0123456789abcdef
SMTP_URL=smtp://u:SMTPSECRET@mail.example.com:587?requireTLS=true
RAZORPAY_KEY_ID=rzp_test_abc
E
printf 'DATABASE_URL=postgresql://emarket_owner:OWNERPW@ep-a.ap-southeast-1.aws.neon.tech/db?sslmode=verify-full\n' >"$mig"; chmod 600 "$good" "$mig"
venv() { ( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/environment.sh"; ENV_FILE="$1"; MIGRATE_ENV_FILE="${2:-$mig}"; validate_env 2>&1 && echo rc=0 || echo rc=1 ); }
o="$(venv "$good")"; has "good env passes" "$o" "rc=0"; if grep -q "SUPERSECRETPW\|SMTPSECRET\|OWNERPW\|0123456789abcdef" <<<"$o"; then FAIL=$((FAIL+1)); echo "FAIL: validate_env leaked a secret"; else PASS=$((PASS+1)); fi
sed 's/verify-full/require/' "$good" >"$tmp/e2"; chmod 600 "$tmp/e2"; has "sslmode=require rejected" "$(venv "$tmp/e2")" "rc=1"
sed 's#emarket.sri-ranga.com#evil.example#' "$good" >"$tmp/e3"; chmod 600 "$tmp/e3"; has "wrong PUBLIC_URL rejected" "$(venv "$tmp/e3")" "rc=1"
sed 's/^NODE_ENV=.*/NODE_ENV=production\nCHANGE_ME=x/' "$good" >"$tmp/e4"; chmod 600 "$tmp/e4"; has "placeholder rejected" "$(venv "$tmp/e4")" "rc=1"
cp "$good" "$tmp/e5"; chmod 644 "$tmp/e5"; has "world-readable env rejected" "$(venv "$tmp/e5")" "rc=1"
{ cat "$good"; echo "DATABASE_URL_OWNER=postgresql://x"; } >"$tmp/e6"; chmod 600 "$tmp/e6"; has "owner credential inside the app env rejected" "$(venv "$tmp/e6")" "rc=1"
cp "$good" "$tmp/same"; chmod 600 "$tmp/same"; sed 's#^DATABASE_URL=.*#'"$(grep ^DATABASE_URL= "$good" | sed 's#[\\&|]#\\&#g')"'#' "$mig" >/dev/null; has "app role == migration role rejected" "$(venv "$good" "$good")" "rc=1"

# --- local PostgreSQL mode (DB_MODE=local) ---
lenv() { ( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; DB_MODE=local; finalize_config; source "$LINUX/lib/environment.sh"; ENV_FILE="$1"; MIGRATE_ENV_FILE="$2"; DB_ENV_FILE="$3"; validate_env 2>&1 && echo rc=0 || echo rc=1 ); }
lgood="$tmp/lenv"; lmig="$tmp/lmig"; ldb="$tmp/ldb"
sed -e 's#^DATABASE_URL=.*#DATABASE_URL=postgresql://srs_emarket_app:APPPW123456@db:5432/emarket#' "$good" >"$lgood"
printf 'DATABASE_URL=postgresql://emarket_owner:OWNPW123456@db:5432/emarket\n' >"$lmig"; printf 'POSTGRES_PASSWORD=aaaa\nOWNER_PASSWORD=bbbb\nAPP_PASSWORD=cccc\n' >"$ldb"; chmod 600 "$lgood" "$lmig" "$ldb"
o="$(lenv "$lgood" "$lmig" "$ldb")"; has "local env passes" "$o" "rc=0"
if grep -q "APPPW123456\|OWNPW123456\|SMTPSECRET" <<<"$o"; then FAIL=$((FAIL+1)); echo "FAIL: local validate leaked a secret"; else PASS=$((PASS+1)); fi
sed 's#@db:5432#@somewhere.example:5432#' "$lgood" >"$tmp/l2"; chmod 600 "$tmp/l2"; has "local mode rejects a non-local database host" "$(lenv "$tmp/l2" "$lmig" "$ldb")" "rc=1"
sed 's#srs_emarket_app:#postgres:#' "$lgood" >"$tmp/l3"; chmod 600 "$tmp/l3"; has "local mode rejects a superuser/other role for the app" "$(lenv "$tmp/l3" "$lmig" "$ldb")" "rc=1"
sed 's#emarket_owner#postgres#' "$lmig" >"$tmp/lm2"; chmod 600 "$tmp/lm2"; has "local mode rejects a non-owner migration role" "$(lenv "$lgood" "$tmp/lm2" "$ldb")" "rc=1"
cp "$ldb" "$tmp/ldb2"; chmod 644 "$tmp/ldb2"; has "world-readable database password file rejected" "$(lenv "$lgood" "$lmig" "$tmp/ldb2")" "rc=1"
has "DB_MODE is validated" "$( export SRS_CONFIG="$tmp/badmode.conf"; echo 'DB_MODE="mysql"' >"$tmp/badmode.conf"; source "$LINUX/lib/common.sh"; srs_init 2>&1 )" "DB_MODE must be"
prep="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; DB_MODE=local; source "$LINUX/lib/environment.sh"; source "$LINUX/lib/localdb.sh"
  DB_ENV_FILE="$tmp/p/.env.db"; ENV_FILE="$tmp/p/.env.production"; MIGRATE_ENV_FILE="$tmp/p/.env.migrate"; mkdir -p "$tmp/p"
  out1="$(localdb_prepare 2>&1)"; h1="$(sha256sum "$DB_ENV_FILE" "$ENV_FILE" "$MIGRATE_ENV_FILE" | awk '{print $1}' | tr -d '\n')"; out2="$(localdb_prepare 2>&1)"; h2="$(sha256sum "$DB_ENV_FILE" "$ENV_FILE" "$MIGRATE_ENV_FILE" | awk '{print $1}' | tr -d '\n')"
  ap="$(env_get "$DB_ENV_FILE" APP_PASSWORD)"; op="$(env_get "$DB_ENV_FILE" OWNER_PASSWORD)"
  echo "perm=$(stat -c %a "$DB_ENV_FILE" "$ENV_FILE" "$MIGRATE_ENV_FILE" | tr '\n' ,) idem=$([[ $h1 == $h2 ]] && echo yes || echo no) len=${#ap}/${#op} appurl=$([[ "$(env_get "$ENV_FILE" DATABASE_URL)" == "postgresql://srs_emarket_app:$ap@db:5432/emarket" ]] && echo ok || echo bad) ownurl=$([[ "$(env_get "$MIGRATE_ENV_FILE" DATABASE_URL)" == "postgresql://emarket_owner:$op@db:5432/emarket" ]] && echo ok || echo bad) leak=$(grep -c "$ap\|$op" <<<"$out1$out2")" )"
eq "localdb_prepare: generated files are 600, idempotent, 48-char passwords, URLs wired, nothing printed" "$prep" "perm=600,600,600, idem=yes len=48/48 appurl=ok ownurl=ok leak=0"
setc="$( export SRS_CONFIG="$tmp/set.conf"; source "$LINUX/lib/common.sh"; srs_init; set_conf_value DB_MODE local; set_conf_value DB_MODE local; set_conf_value NEWKEY x; grep -c '^DB_MODE="local"$' "$tmp/set.conf"; grep -c '^NEWKEY="x"$' "$tmp/set.conf" )"
eq "set_conf_value is idempotent" "$(tr '\n' ' ' <<<"$setc")" "1 1 "
if command -v docker >/dev/null && docker compose version >/dev/null 2>&1; then
  base="$LINUX/docker/docker-compose.production.yml"; ov="$LINUX/docker/docker-compose.localdb.yml"; vars=(env APP_IMAGE=x DATA_DIR=/tmp/d ENV_FILE=/etc/hostname MIGRATE_ENV_FILE=/etc/hostname APP_PORT=4000 DB_ENV_FILE=/etc/hostname DB_DATA_DIR=/tmp/dbd)
  neon="$("${vars[@]}" docker compose -f "$base" config 2>&1)"; has "compose (neon mode) renders" "$neon" "services:"; if grep -q "^  db:" <<<"$neon"; then FAIL=$((FAIL+1)); echo "FAIL: neon mode must not define a db service"; else PASS=$((PASS+1)); fi
  loc="$("${vars[@]}" docker compose -f "$base" -f "$ov" config 2>&1)"; has "compose (local mode) has a db service" "$loc" "^  db:"
  dbsec="$(sed -n '/^  db:/,/^  [a-z]*:$/p' <<<"$loc")"; if grep -q "ports:\|published" <<<"$dbsec"; then FAIL=$((FAIL+1)); echo "FAIL: the local database must publish no port"; else PASS=$((PASS+1)); fi
  has "api waits for a healthy db" "$(sed -n '/^  api:/,/^  [a-z]*:$/p' <<<"$loc")" "service_healthy"
else echo "note: docker compose not available, compose rendering tests skipped"; fi
for f in "$LINUX"/sql/*.sql; do [[ -s "$f" ]] && PASS=$((PASS+1)) || { FAIL=$((FAIL+1)); echo "FAIL: missing $f"; }; done

# --- redaction ---
red="$( source "$LINUX/lib/common.sh" 2>/dev/null; printf 'DATABASE_URL=postgres://u:pw123@h/db\nconnect postgres://bob:hunter2@host:5432/x\nSMTP_URL=smtp://a:b@c:587\nMY_API_KEY=abc\nok line\n' | redact )"
if grep -q "pw123\|hunter2\|abc\|smtp://a:b" <<<"$red"; then FAIL=$((FAIL+1)); echo "FAIL: redact leaked: $red"; else PASS=$((PASS+1)); fi; has "redact keeps normal lines" "$red" "ok line"

# --- write_if_changed is idempotent and backs up ---
w="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; f="$tmp/out.conf"; echo a | write_if_changed 644 "$f" 2>/dev/null; m1=$(stat -c %Y "$f"); sleep 1; echo a | write_if_changed 644 "$f" 2>/dev/null; m2=$(stat -c %Y "$f"); echo b | write_if_changed 644 "$f" 2>/dev/null; echo "$([[ $m1 == $m2 ]] && echo same || echo changed)|$(cat "$f")|$(ls "$tmp"/out.conf.bak.* 2>/dev/null | wc -l)" )"
eq "idempotent write + backup on change" "$w" "same|b|1"
dr="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init --dry-run; echo x | write_if_changed 644 "$tmp/never" 2>/dev/null; [[ -e "$tmp/never" ]] && echo created || echo untouched )"
eq "dry-run writes nothing" "$dr" "untouched"

# --- safety refusals ---
out="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/networking.sh"; have() { [[ $1 == ufw ]] && return 0; command -v "$1" >/dev/null; }; configure_ufw 2>&1 )"; rc=$?
eq "UFW refuses without SSH_ALLOW_CIDR" "$rc" "1"; has "ufw lock-out message" "$out" "lock you out"
out="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init </dev/null; confirm_typed MIGRATE "Apply?" 2>&1 )"; rc=$?
eq "typed confirmation refuses without a terminal" "$rc" "1"
out="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init </dev/null --yes; confirm_typed MIGRATE "Apply?" 2>&1 )"; rc=$?
eq "--yes does not satisfy a typed confirmation" "$rc" "1"
out="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/environment.sh"; source "$LINUX/lib/backup.sh"; EXTRA_ARGS=(--from "$tmp"); unset RESTORE_DATABASE_URL; restore_all 2>&1 )"; rc=$?
eq "restore refuses a dir without checksums" "$rc" "1"
mkdir "$tmp/bk"; echo x >"$tmp/bk/database.sql.gz"; ( cd "$tmp/bk" && sha256sum database.sql.gz >SHA256SUMS ); gzip -c </dev/null >"$tmp/bk/database.sql.gz"; ( cd "$tmp/bk" && sha256sum database.sql.gz >SHA256SUMS )
out="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/environment.sh"; source "$LINUX/lib/backup.sh"; EXTRA_ARGS=(--from "$tmp/bk"); unset RESTORE_DATABASE_URL; restore_all 2>&1 )"; rc=$?
eq "restore refuses without an explicit empty target" "$rc" "1"; has "restore target message" "$out" "never restores over production"
vol="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/storage.sh"; DATA_VOLUME_UUID="00000000-0000-0000-0000-000000000000"; blkid() { return 1; }; mount_data_volume 2>&1 )"; rc=$?
eq "missing volume UUID stops, formats nothing" "$rc" "1"; has "volume message" "$vol" "Nothing was changed"
if grep -rnE '\bmkfs|\bparted\b|\bfdisk\b|\bwipefs\b|dd if=' "$LINUX/lib" "$LINUX"/*.sh >/dev/null 2>&1; then FAIL=$((FAIL+1)); echo "FAIL: a disk-formatting command exists in the installer"; else PASS=$((PASS+1)); fi
if grep -rnE 'curl[^|]*\|[[:space:]]*(ba)?sh|wget[^|]*\|[[:space:]]*(ba)?sh' "$LINUX/lib" "$LINUX"/*.sh >/dev/null 2>&1; then FAIL=$((FAIL+1)); echo "FAIL: piped installer script found"; else PASS=$((PASS+1)); fi
if grep -rnE 'oci |ocid1\.|169\.254\.169\.254|oraclecloud' "$LINUX/lib" "$LINUX"/*.sh >/dev/null 2>&1; then FAIL=$((FAIL+1)); echo "FAIL: Oracle-specific hardcoding in the installer"; else PASS=$((PASS+1)); fi

# --- Cloudflare-only firewall (F-11): ranges validated, nothing changes on a bad download, default stays open, opt-in restricts 80/443 ---
cfd="$tmp/cf"; mkdir -p "$cfd"; printf '173.245.48.0/20\n103.21.244.0/22\n' >"$cfd/ips-v4"; printf '2400:cb00::/32\n2606:4700::/32\n' >"$cfd/ips-v6"
cfsrc='export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/networking.sh"; have() { [[ $1 == ufw ]] && return 0; command -v "$1" >/dev/null; }; SSH_ALLOW_CIDR=203.0.113.7/32; DRY_RUN=1'
out="$( LINUX="$LINUX" CF_IPS_BASE="file://$cfd" bash -c "$cfsrc; cloudflare_ranges" 2>&1 )"
has "cloudflare ranges: IPv4 listed" "$out" "173.245.48.0/20"; has "cloudflare ranges: IPv6 listed" "$out" "2606:4700::/32"
out="$( LINUX="$LINUX" CF_IPS_BASE="file://$cfd" bash -c "$cfsrc; configure_ufw" 2>&1 )"
has "default: 80 stays open to everyone" "$out" "allow 80/tcp"; hasnt "default: no per-range rules" "$out" "173.245.48.0/20"
out="$( LINUX="$LINUX" CF_IPS_BASE="file://$cfd" bash -c "$cfsrc; CLOUDFLARE_ONLY=1; configure_ufw" 2>&1 )"
has "opt-in: rule for a Cloudflare range" "$out" "173.245.48.0/20"; has "opt-in: IPv6 range too" "$out" "2606:4700::/32"; hasnt "opt-in: no rule opening 80 to everyone" "$out" "allow 80/tcp"; has "opt-in: SSH still restricted" "$out" "203.0.113.7/32"; has "opt-in: proxied warning" "$out" "proxied"
printf '999.1.1.1/xx\nrm -rf /\n' >"$cfd/ips-v4"
out="$( LINUX="$LINUX" CF_IPS_BASE="file://$cfd" bash -c "$cfsrc; CLOUDFLARE_ONLY=1; configure_ufw" 2>&1 )"; rc=$?
eq "bad Cloudflare list: refuses" "$rc" "1"; hasnt "bad Cloudflare list: no firewall command ran" "$out" "ufw allow"
out="$( LINUX="$LINUX" CF_IPS_BASE="file:///nonexistent" bash -c "$cfsrc; CLOUDFLARE_ONLY=1; configure_ufw" 2>&1 )"; rc=$?
eq "failed download: refuses" "$rc" "1"; hasnt "failed download: nothing changed" "$out" "ufw allow"

# --- optional backup encryption (F-09): roundtrip, plaintext removed, verify accepts it, plain backups unchanged ---
if command -v gpg >/dev/null 2>&1; then
  gh="$tmp/gnupg"; mkdir -m 700 "$gh"
  GNUPGHOME="$gh" gpg --batch --quiet --passphrase '' --quick-generate-key "backup-test" default default never >/dev/null 2>&1
  enc="$( export GNUPGHOME="$gh" SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/environment.sh"; source "$LINUX/lib/backup.sh"
    BACKUP_GPG_RECIPIENT="backup-test"; d="$tmp/enc"; mkdir "$d"; printf 'secret-dump-%s' 42 | gzip -c >"$d/database.sql.gz"
    bk_encrypt_file "$d/database.sql.gz" || echo ENCFAIL
    [[ -e "$d/database.sql.gz" ]] && echo plaintext-left || echo plaintext-removed
    ( cd "$d" && sha256sum ./* >SHA256SUMS ); verify_backup_dir "$d" >/dev/null 2>&1 && echo verify-ok || echo verify-bad
    bk_open "$d/database.sql.gz" 2>/dev/null | zcat
    grep -q "secret-dump" "$d/database.sql.gz.gpg" && echo leak-in-ciphertext || echo ciphertext-clean )"
  has "encrypted backup: plaintext removed" "$enc" "plaintext-removed"
  has "encrypted backup: verify accepts it" "$enc" "verify-ok"
  has "encrypted backup: decrypts to the original" "$enc" "secret-dump-42"
  has "encrypted file does not contain the plaintext" "$enc" "ciphertext-clean"
  plain="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; source "$LINUX/lib/environment.sh"; source "$LINUX/lib/backup.sh"
    d="$tmp/plainbk"; mkdir "$d"; printf 'plain-dump' | gzip -c >"$d/database.sql.gz"; bk_open "$d/database.sql.gz" | zcat )"
  eq "unencrypted backups still read as before" "$plain" "plain-dump"
else echo "note: gpg not installed, backup encryption tests skipped"; fi

# --- entry points: syntax, --help, check-only without side effects ---
for f in "$LINUX"/*.sh "$LINUX"/lib/*.sh; do bash -n "$f" 2>/dev/null && PASS=$((PASS+1)) || { FAIL=$((FAIL+1)); echo "FAIL: syntax $f"; }; done
for s in install validate deploy update rollback configure healthcheck backup restore diagnostics uninstall; do
  h="$(SRS_CONFIG=/nonexistent bash "$LINUX/$s.sh" --help 2>&1)"; has "$s --help" "$h" "Usage"; has "$s --help lists --dry-run" "$h" "dry-run"
done
# --- storefront publish: build id stamped into the page and onto the asset links; assets published ---
sf="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; DB_MODE=local; finalize_config; source "$LINUX/lib/environment.sh"; source "$LINUX/lib/deployment.sh"
  export SRS_APP_DIR="$T_DIR/../../.."; STOREFRONT_DIR="$tmp/web"; DRY_RUN=0; run() { "$@"; }; publish_legal_pages() { :; }
  publish_storefront >/dev/null 2>&1; echo "ID=$(storefront_build_id)"; grep -o 'name="emarket-build" content="[0-9a-f]*"' "$STOREFRONT_DIR/index.html"; grep -o '/assets/store/store.css?v=[0-9a-f]*' "$STOREFRONT_DIR/index.html" | head -1; ls "$STOREFRONT_DIR/assets/store" | tr '\n' ' ' )"
bid="$(sed -n 's/^ID=//p' <<<"$sf")"
eq "build id is 10 hex chars" "$(grep -cE '^[0-9a-f]{10}$' <<<"$bid")" "1"
has "page carries the build id" "$sf" "emarket-build\" content=\"$bid\""
has "stylesheet link is versioned" "$sf" "/assets/store/store.css?v=$bid"
has "product dialog stylesheet is published" "$sf" "product-details.css"
grep -Fq "/assets/store/product-details.css?v=$bid" "$tmp/web/index.html" && PASS=$((PASS+1)) || { FAIL=$((FAIL+1)); echo "FAIL: product dialog stylesheet versioned"; }
has "all four storefront assets are published" "$sf" "store-nav.js store-theme.js store.css store.js"

# --- the one-off migration container must be able to load the app config (production requires PUBLIC_URL and a webhook secret) ---
mg="$( export SRS_CONFIG=/nonexistent; source "$LINUX/lib/common.sh"; srs_init; DB_MODE=local; finalize_config; source "$LINUX/lib/environment.sh"; source "$LINUX/lib/deployment.sh"
  printf 'PUBLIC_URL=https://shop.example.test\n' >"$tmp/mg.env"; printf 'DATABASE_URL=postgresql://emarket_owner:x@db:5432/emarket\n' >"$tmp/mg.migrate"; ENV_FILE="$tmp/mg.env"; MIGRATE_ENV_FILE="$tmp/mg.migrate"
  pending_migrations() { echo 001_init.sql; }; confirm_typed() { :; }; run() { echo "RUN $*"; }
  run_migrations 2>/dev/null )"
has "migrate container gets the public https URL" "$mg" "PUBLIC_URL=https://shop.example.test"
has "migrate container gets a webhook placeholder so config loads" "$mg" "PAYMENT_WEBHOOK_SECRET=migrate-only"
has "migrate container uses the owner env file" "$mg" "--env-file $tmp/mg.migrate"
if grep -q -- "--env-file $tmp/mg.env" <<<"$mg"; then FAIL=$((FAIL+1)); echo "FAIL: migrate container must not receive the app env file"; else PASS=$((PASS+1)); fi
if command -v shellcheck >/dev/null; then shellcheck -S warning -x "$LINUX"/*.sh "$LINUX"/lib/*.sh && PASS=$((PASS+1)) || { FAIL=$((FAIL+1)); echo "FAIL: shellcheck"; }; else echo "note: shellcheck not installed, skipped"; fi

echo "installer tests: $PASS passed, $FAIL failed"; [[ $FAIL -eq 0 ]]
