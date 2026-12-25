#!/usr/bin/env bash
#
# package.sh — Packages wireguardext for distribution.
#
# Produces:
#   dist/wireguardext-extension.zip     — the extension (load in chrome://extensions)
#   dist/wireguardext-host-linux-amd64.tar.gz
#   dist/wireguardext-host-linux-arm64.tar.gz
#   dist/wireguardext-host-darwin-amd64.tar.gz   (macOS)
#   dist/wireguardext-host-darwin-arm64.tar.gz   (macOS Apple Silicon)
#   dist/wireguardext-host-windows-amd64.zip
#   dist/wireguardext-host-windows-arm64.zip
#
# Each host package contains the self-installing binary (run
# `wireguardext-host install` after extracting it) and the README.
#
# Usage:
#   ./build/package.sh              # everything
#   ./build/package.sh extension    # only the extension
#   ./build/package.sh host         # only the host binaries
#
# Requirements:
#   - Go (in PATH or in ~/.local/go)
#   - zip
#   - tar

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
HOST_DIR="$ROOT_DIR/host"
EXT_DIR="$ROOT_DIR/extension"

# Version: read from the extension manifest (source of truth).
VERSION="$(python3 -c "import json; print(json.load(open('$EXT_DIR/manifest.json'))['version'])")"
PKG_NAME="wireguardext"

# --- Add Go to PATH if it is in ~/.local/go ---
if ! command -v go >/dev/null 2>&1 && [[ -x "$HOME/.local/go/bin/go" ]]; then
  export PATH="$HOME/.local/go/bin:$PATH"
fi

if ! command -v go >/dev/null 2>&1; then
  echo "Error: Go is not installed." >&2
  exit 1
fi

# Targets: "os/arch" -> "binary suffix"
TARGETS=(
  "linux/amd64"
  "linux/arm64"
  "darwin/amd64"
  "darwin/arm64"
  "windows/amd64"
  "windows/arm64"
)

WHAT="${1:-all}"

mkdir -p "$DIST_DIR"

# =============================================================================
# Extension
# =============================================================================
build_extension() {
  echo "📦 Packaging extension v$VERSION..."
  local out="$DIST_DIR/${PKG_NAME}-extension-v${VERSION}.zip"

  # Check that the icons exist (regenerated if missing).
  if [[ ! -f "$EXT_DIR/icons/icon-128.png" ]]; then
    echo "  Generating icons..." >&2
    "$SCRIPT_DIR/make-icons.sh" "$EXT_DIR/icons" 2>/dev/null || true
  fi

  # The repo manifest carries "key" to fix the ID in unpacked loads, but the
  # Chrome Web Store rejects a .zip with an embedded key (Google signs the .crx
  # with its own key). We package from a staging directory with a temporary
  # manifest without "key".
  local staging="$DIST_DIR/staging-extension"
  rm -rf "$staging"
  mkdir -p "$staging"
  cp -R "$EXT_DIR/." "$staging/"
  python3 -c "
import json, sys
m = json.load(open('$staging/manifest.json'))
m.pop('key', None)
json.dump(m, open('$staging/manifest.json', 'w'), indent=2, ensure_ascii=False)
print('', file=open('$staging/manifest.json', 'a'))
"
  echo "  (.zip manifest without 'key' for the store)"

  (cd "$staging" && zip -qr "$out" . \
    -x '*.DS_Store' -x '*/.*')
  rm -rf "$staging"
  echo "  ✓ $out"
}

# =============================================================================
# Host (cross-compiled per platform)
# =============================================================================
build_host() {
  echo "🔨 Building host for ${#TARGETS[@]} platforms..."

  for target in "${TARGETS[@]}"; do
    local os="${target%%/*}"
    local arch="${target##*/}"
    local ext=""
    [[ "$os" == "windows" ]] && ext=".exe"

    local bin_name="${PKG_NAME}-host${ext}"
    local staging="$DIST_DIR/staging/${PKG_NAME}-${os}-${arch}"
    rm -rf "$staging"
    mkdir -p "$staging"

    echo "  · $os/$arch..."
    ( cd "$HOST_DIR" && \
      CGO_ENABLED=0 GOOS="$os" GOARCH="$arch" go build \
        -trimpath -ldflags="-s -w" \
        -o "$staging/$bin_name" . ) || {
        echo "    Error building $os/$arch" >&2
        continue
      }

    # The binary is self-installing (`wireguardext-host install`), so the package
    # only needs the binary and the README.
    cp "$ROOT_DIR/README.md" "$staging/README.md"

    # Package according to OS.
    local archive
    if [[ "$os" == "windows" ]]; then
      archive="$DIST_DIR/${PKG_NAME}-host-${os}-${arch}-v${VERSION}.zip"
      (cd "$staging" && zip -qr "$archive" .)
    else
      archive="$DIST_DIR/${PKG_NAME}-host-${os}-${arch}-v${VERSION}.tar.gz"
      tar -C "$staging" -czf "$archive" .
    fi
    echo "    ✓ $(basename "$archive")"
  done

  rm -rf "$DIST_DIR/staging"
}

# =============================================================================
# Run
# =============================================================================
case "$WHAT" in
  all)
    build_extension
    build_host
    ;;
  extension) build_extension ;;
  host) build_host ;;
  *)
    echo "Usage: $0 [all|extension|host]" >&2
    exit 1
    ;;
esac

echo ""
echo "✅ Packaging complete in: $DIST_DIR"
ls -1 "$DIST_DIR" 2>/dev/null | head -20
