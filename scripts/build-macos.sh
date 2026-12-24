#!/usr/bin/env bash
# Build a Peppermint disk image you can install on macOS.
#
# The image contains Peppermint.app and a shortcut to the Applications
# folder. Open the image and drag Peppermint into Applications.
#
#   ./scripts/build-macos.sh
#   ./scripts/build-macos.sh --package-only
#   ./scripts/build-macos.sh --dev
#
# The app is optimized like a published release (npm run build:fast), because
# it is the one you install and use: a development build has no link-time or
# profile-guided optimization. An optimized build takes an hour or more; it has
# its own object directory, so development builds are not affected.
#
# --package-only skips the compile and packages the newest build on disk, the
# optimized or the development one (npm run build).
# --dev builds and packages the development build, to try a change quickly.
#
# An optimized app is written to dist/Peppermint.dmg and a development one to
# dist/Peppermint-dev.dmg, so neither replaces the other.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PACKAGE_ONLY=0
FAST=1
for arg in "$@"; do
  case "$arg" in
    --package-only) PACKAGE_ONLY=1 ;;
    --dev) FAST=0 ;;
    *)
      echo "Usage: $0 [--package-only] [--dev]" >&2
      exit 1
      ;;
  esac
done
# ZEN_RELEASE=1 builds with CI's release rules, in the usual object directory.
if [[ -n "${ZEN_RELEASE:-}" ]]; then
  FAST=0
fi

log() {
  printf '\n==> %s\n' "$*"
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1
}

# Local release builds have no PGO profile. Any non-empty value skips it.
if [[ -n "${ZEN_RELEASE:-}" && -z "${ZEN_GA_DISABLE_PGO:-}" ]]; then
  export ZEN_GA_DISABLE_PGO=1
  log "PGO profile data is not available locally, so this release build skips PGO"
fi

if [[ "$PACKAGE_ONLY" -eq 0 ]]; then
  if ! xcode-select -p >/dev/null 2>&1 || ! xcodebuild -version >/dev/null 2>&1; then
    echo "Full Xcode is required. Install it from the App Store, then run:" >&2
    echo "  sudo xcode-select --switch /Applications/Xcode.app" >&2
    echo "  sudo xcodebuild -license" >&2
    exit 1
  fi

  if ! need_cmd brew; then
    log "Installing Homebrew"
    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  fi

  if [[ -x /opt/homebrew/bin/brew ]]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
  elif [[ -x /usr/local/bin/brew ]]; then
    eval "$(/usr/local/bin/brew shellenv)"
  fi

  log "Checking Homebrew packages"
  for pkg in git gnu-tar watchman yasm terminal-notifier sccache python@3.11 node@22; do
    if ! brew list --formula "$pkg" >/dev/null 2>&1; then
      brew install "$pkg"
    fi
  done

  export PATH="$(brew --prefix python@3.11)/libexec/bin:$(brew --prefix node@22)/bin:$PATH"

  if ! need_cmd rustup; then
    log "Installing Rust"
    curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs | sh -s -- -y --default-toolchain stable
  fi
  if [[ -f "$HOME/.cargo/env" ]]; then
    # shellcheck disable=SC1090
    source "$HOME/.cargo/env"
  fi
  # Only when it is missing: updating Rust here would change it for every other
  # project on this machine, and break it when the script is interrupted.
  if ! rustup run stable rustc --version >/dev/null 2>&1; then
    rustup toolchain install stable >/dev/null
    rustup default stable >/dev/null
  fi

  install_cbindgen=0
  if ! need_cmd cbindgen; then
    install_cbindgen=1
  else
    cbindgen_version="$(cbindgen --version | awk '{print $NF}')"
    if ! python3 - "$cbindgen_version" <<'PY'
import sys
parts = [int(piece) for piece in sys.argv[1].split(".")[:3]]
while len(parts) < 3:
    parts.append(0)
sys.exit(0 if tuple(parts) >= (0, 29, 4) else 1)
PY
    then
      install_cbindgen=1
    fi
  fi
  if [[ "$install_cbindgen" -eq 1 ]]; then
    log "Installing cbindgen"
    cargo install cbindgen --version 0.29.4 --locked
  fi

  free_gb="$(df -g "$ROOT" | awk 'NR==2 {print $4}')"
  if [[ "${free_gb:-0}" -lt 40 ]]; then
    echo "Warning: only ${free_gb}GB free on this disk. A packaged build needs about 40GB." >&2
  fi

  log "Checking Node dependencies"
  if [[ ! -x node_modules/.bin/surfer ]]; then
    npm ci
  fi

  if [[ ! -f mozconfig ]]; then
    log "Writing a local mozconfig"
    cat > mozconfig <<'EOF'
# Created by scripts/build-macos.sh for a local build.
ac_add_options --without-wasm-sandboxed-libraries
ac_add_options --disable-debug-symbols
ac_add_options --enable-bootstrap=-sccache
EOF
  fi

  if [[ ! -f engine/mach ]]; then
    log "Downloading the Firefox engine"
    npm run download
  fi

  if [[ ! -f engine/browser/branding/release/locales/en-US/brand.ftl ]] || ! grep -q 'Peppermint' engine/browser/branding/release/locales/en-US/brand.ftl; then
    log "Importing Peppermint patches"
    npm run import
  fi

  python3 - <<'PY'
from pathlib import Path

linker = Path("engine/build/moz.configure/toolchain.configure")
text = linker.read_text()
old = '''            if retcode == 1 and "Logging ld64 options" in stderr:
                kind = "ld64"
'''
new = '''            if retcode == 1 and (
                "Logging ld64 options" in stderr
                or (
                    target.kernel == "Darwin"
                    and "unknown options: --version" in stderr
                )
            ):
                kind = "ld64"
'''
if "unknown options: --version" not in text and old in text:
    linker.write_text(text.replace(old, new, 1))
    print("Patched Xcode 27 linker detection")

PY

  log "Selecting the Peppermint release brand"
  npm run surfer -- set brand release

  log "Bootstrapping the Firefox build environment"
  (
    cd engine
    ./mach --no-interactive bootstrap --application-choice browser
  )

  log "Copying English language packs"
  python3 ./scripts/update_en_US_packs.py

  mem_bytes="$(sysctl -n hw.memsize)"
  cpus="$(sysctl -n hw.ncpu)"
  jobs=$(( mem_bytes / 1024 / 1024 / 1024 / 4 ))
  if [[ "$jobs" -lt 2 ]]; then
    jobs=2
  fi
  if [[ "$jobs" -gt "$cpus" ]]; then
    jobs="$cpus"
  fi

  ulimit -n 4096
  log "Building Peppermint ($jobs jobs). The first build can take a few hours."
  if [[ "$FAST" -eq 1 ]]; then
    npm run build:fast -- --jobs "$jobs"
  else
    npm run build -- --jobs "$jobs"
  fi
fi

dev_obj=""
if [[ -f "$ROOT/mozconfig" ]]; then
  dev_obj="$(sed -n 's/^mk_add_options MOZ_OBJDIR=//p' "$ROOT/mozconfig" | tail -1 | tr -d '"')"
fi

# Every full build rewrites build/application.ini in its object directory.
newest_stamp() {
  local newest="" stamp
  for stamp in "$@"; do
    if [[ -f "$stamp" && ( -z "$newest" || "$stamp" -nt "$newest" ) ]]; then
      newest="$stamp"
    fi
  done
  printf '%s' "$newest"
}

if [[ "$FAST" -eq 1 ]]; then
  # Packaging reads the same configuration as the build.
  fast_env="$(node peppermint/scripts/build.mjs --fast --print-env)"
  fast_obj="$(eval "$fast_env" && printf '%s' "$PM_OBJDIR")"
  if [[ "$PACKAGE_ONLY" -eq 1 ]]; then
    fast_stamp="$fast_obj/build/application.ini"
    stamp="$(newest_stamp "$fast_stamp" "${dev_obj:-/nonexistent}/build/application.ini" "$ROOT"/engine/obj-*/build/application.ini)"
    if [[ -z "$stamp" ]]; then
      echo "There is no build to package. Run $0 without --package-only." >&2
      exit 1
    fi
    if [[ "$stamp" != "$fast_stamp" ]]; then
      FAST=0
    fi
  fi
fi

obj_roots=("$ROOT/engine")
output="$ROOT/dist/Peppermint.dmg"
if [[ "$FAST" -eq 1 ]]; then
  eval "$fast_env"
  obj_roots=("$PM_OBJDIR")
  log "Using the optimized build in $PM_OBJDIR"
else
  if [[ -n "$dev_obj" ]]; then
    obj_roots+=("$dev_obj")
  fi
  if [[ -z "${ZEN_RELEASE:-}" ]]; then
    output="$ROOT/dist/Peppermint-dev.dmg"
    log "Using the development build in ${dev_obj:-engine}. It is less optimized than npm run build:fast"
  fi
fi

# The packaged bundle lives in dist/peppermint (older builds used dist/zen).
# Other Peppermint.app copies are the unpackaged build output, and their
# parent folder is not a disk-image stage.
find_app() {
  local root candidate
  for root in "${obj_roots[@]}"; do
    [[ -d "$root" ]] || continue
    while IFS= read -r candidate; do
      parent="$(basename "$(dirname "$candidate")")"
      if [[ -d "$candidate" && ( "$parent" == "peppermint" || "$parent" == "zen" ) ]]; then
        printf '%s\n' "$candidate"
        return 0
      fi
    done < <(find "$root" -maxdepth 6 -type d -name 'Peppermint.app' \( -path '*/dist/peppermint/Peppermint.app' -o -path '*/dist/zen/Peppermint.app' \) 2>/dev/null)
  done
  return 1
}

# The Xcode 27 linker adds an LC_DYLD_ENVIRONMENT load command to the main
# executable, which Mozilla's pinned llvm-strip rejects ("unsupported load
# command"). When that happens, strip with Apple's strip for this package run.
# Configure rewrites config.status on the next build, so this is redone here
# on every run.
use_apple_strip() {
  local root config configured_strip built apple_strip probe
  apple_strip="$(xcrun --find strip 2>/dev/null)" || return 0
  for root in "${obj_roots[@]}"; do
    config="$root/config.statusd/substs/STRIP"
    [[ -f "$config" ]] || continue
    configured_strip="$(tr -d '"' < "$config")"
    [[ "$configured_strip" == *llvm-strip ]] || continue
    built="$(find "$root/dist" -maxdepth 4 -type f -path '*/Peppermint.app/Contents/MacOS/peppermint' 2>/dev/null | head -1)"
    [[ -n "$built" ]] || continue
    probe="$(mktemp)"
    cp "$built" "$probe"
    if ! "$configured_strip" -x -S "$probe" >/dev/null 2>&1; then
      log "llvm-strip cannot process this build, stripping with $apple_strip"
      # The tool is recorded in three files and buildconfig reads
      # config.statusd/substs, so all of them are rewritten.
      python3 - "$root" "$configured_strip" "$apple_strip" <<'PY'
import sys
from pathlib import Path

root, old, new = sys.argv[1:4]
for name in ("config.status", "config.status.json", "config.statusd/substs/STRIP"):
    path = Path(root, name)
    if path.exists():
        path.write_text(path.read_text().replace(old, new))
PY
    fi
    rm -f "$probe"
  done
}

use_apple_strip

log "Packaging the disk image"
(
  cd engine
  ./mach package
)

app=""
if app="$(find_app)"; then
  log "Ad-hoc signing $app so macOS will launch the installed copy"
  if ! codesign --force --deep --sign - "$app"; then
    echo "Warning: ad-hoc signing failed. The disk image is still usable; Gatekeeper may ask you to approve the app." >&2
    app=""
  fi
fi

mkdir -p "$ROOT/dist"
rm -f "$output"

if [[ -n "$app" ]]; then
  stage="$(cd "$(dirname "$app")" && pwd)"
  log "Creating $output"
  (
    cd engine
    ./mach python -m mozbuild.action.make_dmg \
      --volume-name "Peppermint" \
      "$stage" \
      "$output"
  )
else
  dmg=""
  for root in "${obj_roots[@]}"; do
    [[ -d "$root" ]] || continue
    while IFS= read -r found; do
      if [[ -z "$dmg" || "$found" -nt "$dmg" ]]; then
        dmg="$found"
      fi
    done < <(find "$root" -maxdepth 6 -type f -name '*.dmg' -path '*/dist/*.dmg' 2>/dev/null)
    if [[ -n "$dmg" ]]; then
      break
    fi
  done
  if [[ -z "$dmg" ]]; then
    echo "Packaging finished, but no Peppermint.app or .dmg was found." >&2
    exit 1
  fi
  log "Copying $dmg"
  cp "$dmg" "$output"
fi

log "Disk image ready: $output"
echo "Open it and drag Peppermint into the Applications folder."
