#!/usr/bin/env bash
#
# install.sh — development wrapper for installing the WireGuardExt host.
#
# The host binary does the installation itself ("install" subcommand, see
# host/install.go): it copies the binary to ~/.local/share/wireguardext/,
# generates the Native Messaging manifest with the fixed extension ID
# (ngfheojelhaaceelejicpkdfagmhkoam) and registers it in the detected Chromium
# browsers. This script only locates the binary (or builds it with Go if needed)
# and passes it the subcommand.
#
# Usage:
#   ./install.sh                       # installs with the fixed extension ID
#   ./install.sh --extension-id <id>   # overrides the ID (development)
#
# End users: you do not need this script. Download the release package and run
# ./wireguardext-host install  directly
# (or use the one-command installer from https://github.com/Surjo11/wireguardext#installing-this-version).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# --- Locate the host binary ---
# Search order: next to this script (release package), in host/ (development
# tree) and, as a last resort, build it with Go.
HOST_BIN=""
for name in wireguardext-host wireguardext-host.exe; do
  for c in "$SCRIPT_DIR/$name" "$PROJECT_DIR/host/$name"; do
    if [[ -x "$c" ]]; then
      HOST_BIN="$c"
      break 2
    fi
  done
done

if [[ -z "$HOST_BIN" ]]; then
  if command -v go >/dev/null 2>&1; then
    echo "Building the host with Go…"
    (cd "$PROJECT_DIR/host" && go build -o "$PROJECT_DIR/host/wireguardext-host" .)
    HOST_BIN="$PROJECT_DIR/host/wireguardext-host"
  else
    echo "Error: neither the host binary nor Go to build it was found." >&2
    echo "Download the release package:" >&2
    echo "  https://github.com/Surjo11/wireguardext/releases/latest" >&2
    exit 1
  fi
fi

exec "$HOST_BIN" install "$@"