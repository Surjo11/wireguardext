#!/usr/bin/env bash
#
# install.sh — One-command installer for WireGuardExt (Linux/macOS).
#
# Detects the system and architecture, downloads the host from the latest GitHub
# release, installs it (the binary is self-installing: it copies itself to
# ~/.local/share/wireguardext/, generates the Native Messaging manifest with the
# fixed extension ID and registers it in the detected browsers) and cleans up the
# temporary files. It does not require administrator rights.
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/Surjo11/wireguardext/main/docs/install.sh | bash
#
# Manual installation (without this script): download the package for your system
# from https://github.com/Surjo11/wireguardext/releases/latest, extract it
# and run  ./wireguardext-host install.

set -euo pipefail

REPO="Surjo11/wireguardext"

# --- Detect platform ---
case "$(uname -s)" in
  Linux)  OS="linux" ;;
  Darwin) OS="darwin" ;;
  *)
    echo "Error: unsupported operating system: $(uname -s)" >&2
    echo "This WireGuardExt installer only supports Linux and macOS." >&2
    exit 1
    ;;
esac
case "$(uname -m)" in
  x86_64|amd64)  ARCH="amd64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *)
    echo "Error: unsupported architecture: $(uname -m)" >&2
    exit 1
    ;;
esac

ASSET_PREFIX="wireguardext-host-${OS}-${ARCH}"

# --- Find the latest release via the GitHub API ---
echo "Looking up the latest release of ${REPO}…"
if ! command -v curl >/dev/null 2>&1; then
  echo "Error: curl is required to download the host." >&2
  exit 1
fi

LATEST_JSON="$(curl -fsSL "https://api.github.com/repos/${REPO}/releases/latest")"
URL="$(printf '%s' "$LATEST_JSON" \
  | grep -oE '"browser_download_url":[[:space:]]*"[^"]+"' \
  | grep -F "$ASSET_PREFIX" \
  | head -n1 \
  | sed -E 's/.*"(https[^"]+)"/\1/')"

if [[ -z "$URL" ]]; then
  echo "Error: asset '${ASSET_PREFIX}-*' was not found in the latest release." >&2
  echo "Download it manually from: https://github.com/${REPO}/releases/latest" >&2
  exit 1
fi

# --- Download, extract and install ---
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "Downloading $(basename "$URL")…"
curl -fsSL "$URL" -o "$TMP_DIR/host.tar.gz"
tar xzf "$TMP_DIR/host.tar.gz" -C "$TMP_DIR"

echo "Installing the host…"
"$TMP_DIR/wireguardext-host" install

echo ""
echo "Installation finished. Reload the extension in chrome://extensions."