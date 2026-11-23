#!/usr/bin/env bash
# CPU architecture detection and container-platform checks. The host may differ from the build/target machine.
detect_arch() {
  HOST_MACHINE="$(uname -m)"
  case "$HOST_MACHINE" in
    x86_64|amd64) HOST_ARCH="amd64" ;;
    aarch64|arm64) HOST_ARCH="arm64" ;;
    *) die "Unsupported CPU architecture '$HOST_MACHINE'. Supported: x86_64 (amd64) and aarch64 (arm64)." ;;
  esac
  TARGET_ARCH="${TARGET_ARCH_OPT:-$HOST_ARCH}"
  [[ "$TARGET_ARCH" == "amd64" || "$TARGET_ARCH" == "arm64" ]] || die "--architecture must be amd64 or arm64 (got '$TARGET_ARCH')."
  HOST_PLATFORM="linux/$HOST_ARCH"; TARGET_PLATFORM="linux/$TARGET_ARCH"
  if [[ "$TARGET_ARCH" == "$HOST_ARCH" ]]; then CROSS=0; else CROSS=1; fi
  ok "Architecture: host $HOST_PLATFORM, target $TARGET_PLATFORM$([[ $CROSS == 1 ]] && echo ' (cross build: binaries are NOT run on this host)')"
}

# Node base image used by the Dockerfile (read from it, not assumed).
base_image() { awk 'toupper($1)=="FROM" {print $2; exit}' "$SRS_APP_DIR/Dockerfile"; }

# Confirms that a registry image publishes the target platform. Needs network + a Docker client.
verify_image_platform() {
  local image="$1" platform="$2"
  have docker || { warn "docker not installed yet; cannot check $image for $platform"; return 0; }
  local out; out="$(docker buildx imagetools inspect "$image" 2>/dev/null || docker manifest inspect "$image" 2>/dev/null || true)"
  [[ -n "$out" ]] || { warn "Could not read the manifest of $image (offline or registry blocked). Platform $platform not verified."; return 0; }
  grep -q "$platform" <<<"$out" && ok "$image publishes $platform" || die "$image does not publish $platform. Choose another base image; nothing was changed."
}

# Runs the native-module smoke test INSIDE the built image, only when it matches the host (never emulated silently).
verify_native_deps() {
  local image="$1"
  if [[ "${CROSS:-0}" == 1 ]]; then warn "Cross build: argon2 (native) cannot be executed here. It must be verified on a $TARGET_PLATFORM host with: deploy.sh --verify-native"; return 0; fi
  [[ "$DRY_RUN" == 1 ]] && { log "[dry-run] would run the argon2 native smoke test in $image"; return 0; }
  docker run --rm --network none --read-only --entrypoint node "$image" -e \
    "const a=require('argon2');a.hash('x',{type:a.argon2id,memoryCost:19456,timeCost:2,parallelism:1}).then(h=>a.verify(h,'x')).then(v=>{if(!v)process.exit(1);console.log('argon2 ok '+process.arch)})" \
    && ok "argon2 native module works on $HOST_PLATFORM" || die "argon2 failed to load/run in the image on $HOST_PLATFORM. Do not deploy."
}
