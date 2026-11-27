#!/usr/bin/env bash
# shellcheck disable=SC2034  # variables here are read by the scripts that source this file
# Shared helpers: logging, flag parsing, dry-run, confirmation, config loading.
# Sourced by every entry script. Never executed directly.
[[ -n "${SRS_COMMON_LOADED:-}" ]] && return 0
SRS_COMMON_LOADED=1
set -Eeuo pipefail

SRS_LINUX_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRS_APP_DIR="$(cd "$SRS_LINUX_DIR/../.." && pwd)"
export SRS_LINUX_DIR SRS_APP_DIR

DRY_RUN=0; VERBOSE=0; CHECK_ONLY=0; ASSUME_YES=0; ALLOW_EXPERIMENTAL=0
TARGET_ARCH_OPT=""; ENVIRONMENT="production"; CONFIG_FILE="${SRS_CONFIG:-/etc/sri-ranga-emarket/install.conf}"
EXTRA_ARGS=()

if [[ -t 2 ]]; then C_R=$'\e[31m'; C_G=$'\e[32m'; C_Y=$'\e[33m'; C_B=$'\e[34m'; C_0=$'\e[0m'; else C_R=""; C_G=""; C_Y=""; C_B=""; C_0=""; fi
log()  { printf '%s[%s]%s %s\n' "$C_B" "$(basename "$0")" "$C_0" "$*" >&2; }
ok()   { printf '%s  ok%s   %s\n' "$C_G" "$C_0" "$*" >&2; }
warn() { printf '%s  warn%s %s\n' "$C_Y" "$C_0" "$*" >&2; }
fail() { printf '%s  FAIL%s %s\n' "$C_R" "$C_0" "$*" >&2; }
die()  { fail "$*"; exit 1; }
debug(){ [[ "$VERBOSE" == 1 ]] && printf '  .. %s\n' "$*" >&2 || true; }

# Run a command; in --dry-run mode only print it. Arguments are never passed through a shell.
run() {
  if [[ "$DRY_RUN" == 1 ]]; then printf '  [dry-run] %q' "$1" >&2; shift; printf ' %q' "$@" >&2; printf '\n' >&2; return 0; fi
  debug "run: $*"; "$@"
}

usage_common() {
  cat <<'USAGE'
Common options (every command):
  --help               Show help and exit
  --dry-run            Print what would change; change nothing
  --check-only         Run the checks only, change nothing
  --verbose            Show extra detail
  --architecture ARCH  Target architecture: amd64 | arm64 (default: this machine)
  --environment NAME   Environment label (default: production)
  --config FILE        Installer config (default: /etc/sri-ranga-emarket/install.conf)
  --yes                Answer yes to safe prompts (never to destructive ones)
  --allow-experimental Allow best-effort distributions (see README)
USAGE
}

# Parses the common flags; unknown flags are kept in EXTRA_ARGS for the calling script.
parse_common_flags() {
  EXTRA_ARGS=()
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --help|-h) if declare -F usage >/dev/null; then usage; else usage_common; fi; exit 0 ;;
      --dry-run) DRY_RUN=1 ;;
      --check-only) CHECK_ONLY=1 ;;
      --verbose|-v) VERBOSE=1 ;;
      --yes|-y) ASSUME_YES=1 ;;
      --allow-experimental) ALLOW_EXPERIMENTAL=1 ;;
      --architecture) [[ $# -ge 2 ]] || die "--architecture needs a value"; TARGET_ARCH_OPT="$2"; shift ;;
      --environment)  [[ $# -ge 2 ]] || die "--environment needs a value";  ENVIRONMENT="$2"; shift ;;
      --config)       [[ $# -ge 2 ]] || die "--config needs a file";        CONFIG_FILE="$2"; shift ;;
      *) EXTRA_ARGS+=("$1") ;;
    esac
    shift
  done
}

# Defaults first, then the config file overrides them. Nothing here is Oracle- or host-specific.
config_defaults() {
  DOMAIN="emarket.sri-ranga.com"; APP_PORT=4000; DATA_DIR="/var/lib/sri-ranga-emarket"; BACKUP_DIR="/var/backups/sri-ranga-emarket"
  ENV_FILE="/etc/sri-ranga-emarket/.env.production"; MIGRATE_ENV_FILE="/etc/sri-ranga-emarket/.env.migrate"
  STOREFRONT_DIR="/var/www/emarket-storefront"; APP_IMAGE="srs-emarket"; BACKUP_KEEP_DAYS=14; BACKUP_REMOTE=""; BACKUP_GPG_RECIPIENT=""
  DATA_VOLUME_UUID=""; SSH_ALLOW_CIDR=""; CLOUDFLARE_ONLY=0; MIN_RAM_MB=1500; MIN_PHYS_RAM_MB=900; DB_MODE="neon"; DB_DATA_DIR="/var/lib/sri-ranga-emarket-db"; DB_ENV_FILE="/etc/sri-ranga-emarket/.env.db"; DB_NET=(); MIN_DISK_MB=5000; APP_UID=1000
}

load_config() {
  if [[ -f "$CONFIG_FILE" ]]; then
    local mode; mode="$(stat -c '%a' "$CONFIG_FILE")"
    (( (8#$mode & 8#022) == 0 )) || warn "$CONFIG_FILE is writable by group/others (mode $mode); it is sourced as shell, so run: chmod 640 $CONFIG_FILE"
    # shellcheck disable=SC1090
    source "$CONFIG_FILE"
    debug "loaded $CONFIG_FILE"
  else
    debug "no config file at $CONFIG_FILE, using defaults"
  fi
}

require_root() { [[ "$EUID" -eq 0 || "$DRY_RUN" == 1 || "$CHECK_ONLY" == 1 ]] || die "Run with sudo (root is needed to change the system). Use --dry-run or --check-only to preview."; }
have() { command -v "$1" >/dev/null 2>&1; }

# Ask for a typed confirmation. --yes never satisfies this; it is for destructive or hard-to-undo actions.
confirm_typed() {
  local expected="$1" prompt="$2" reply
  [[ "$DRY_RUN" == 1 ]] && { warn "[dry-run] would ask: $prompt (type: $expected)"; return 0; }
  [[ -t 0 ]] || die "$prompt requires an interactive terminal. Nothing was changed."
  read -r -p "$prompt Type '$expected' to continue: " reply
  [[ "$reply" == "$expected" ]] || die "Not confirmed. Nothing was changed."
}
confirm_yes() {
  [[ "$ASSUME_YES" == 1 || "$DRY_RUN" == 1 ]] && return 0
  [[ -t 0 ]] || die "$1 needs confirmation, but there is no terminal. Re-run with --yes if you accept."
  local r; read -r -p "$1 [y/N] " r; [[ "$r" =~ ^[Yy]$ ]]
}

# Write a file only if its content differs (idempotent). Usage: write_if_changed MODE DEST <<'EOF' ... EOF
write_if_changed() {
  local mode="$1" dest="$2" tmp; tmp="$(mktemp)"; cat >"$tmp"
  if [[ -f "$dest" ]] && cmp -s "$tmp" "$dest"; then rm -f "$tmp"; debug "unchanged: $dest"; return 0; fi
  if [[ "$DRY_RUN" == 1 ]]; then log "[dry-run] would write $dest"; rm -f "$tmp"; return 0; fi
  [[ -f "$dest" ]] && cp -p "$dest" "$dest.bak.$(date +%Y%m%d%H%M%S)"
  install -D -m "$mode" "$tmp" "$dest"; rm -f "$tmp"; ok "wrote $dest"
}

# Redact secrets from anything printed for diagnostics.
redact() { sed -E 's#(://[^:/@ ]+:)[^@ ]+@#\1***@#g; s#((PASSWORD|SECRET|KEY|TOKEN|SMTP_URL|DATABASE_URL)[A-Z_]*=).*#\1***#gI'; }

srs_load() { local m; for m in "$@"; do # shellcheck disable=SC1090
  source "$SRS_LINUX_DIR/lib/$m.sh"; done; }

# Validates the database mode and prepares the Docker network flag used by one-off containers that must reach the local database.
finalize_config() {
  case "$DB_MODE" in neon) DB_NET=() ;; local) DB_NET=(--network sri-ranga-emarket_default) ;; *) die "DB_MODE must be 'neon' or 'local' (got '$DB_MODE') in $CONFIG_FILE" ;; esac
}
# Sets KEY="VALUE" in the installer config (creating it from the example if needed). Used by install.sh --db-mode.
set_conf_value() {
  local key="$1" val="$2"
  if [[ "$DRY_RUN" == 1 ]]; then log "[dry-run] would set $key=\"$val\" in $CONFIG_FILE"; return 0; fi
  [[ -f "$CONFIG_FILE" ]] || install -D -m 0640 "$SRS_LINUX_DIR/config/install.conf.example" "$CONFIG_FILE"
  if grep -qE "^[[:space:]]*$key=" "$CONFIG_FILE"; then sed -i -E "s#^[[:space:]]*$key=.*#$key=\"$val\"#" "$CONFIG_FILE"; else printf '%s="%s"\n' "$key" "$val" >>"$CONFIG_FILE"; fi
}

srs_init() { config_defaults; parse_common_flags "$@"; load_config; finalize_config; }
