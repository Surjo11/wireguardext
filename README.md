# WireGuardExt

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

**Put only your browser on a WireGuard VPN and leave the rest of your computer alone.**

WireGuardExt sends your browser's traffic through your own WireGuard server, while your games and other apps keep their normal connection. It works in Chrome, Brave, Edge and other Chromium browsers.

- **Connects by itself** when you open the browser.
- **Blocks pages until the VPN is up**, if you want, then reloads the ones that failed.
- **Keeps several VPN profiles** to choose from, with `.conf` import.
- **Goes back to your normal connection** with one press of Disconnect.
- **Shows what is happening**: status, server and connection time.

**It needs a small helper program on your computer.** Browsers do not let an extension open a WireGuard connection by itself, so the extension has the buttons and the helper (the "host", `wireguardext-host.exe` on Windows) makes the connection. You install it once, without administrator rights, and the browser starts it when the VPN needs it. See [Installing this version](#installing-this-version).

It uses [wireproxy](https://github.com/windtf/wireproxy), a **user-space** WireGuard client (no root, no network interface), which the extension controls through a *native messaging host* written in Go.

> This is a fork of [yoprogramo/wireguardext](https://github.com/yoprogramo/wireguardext), which did the original work. See [What this fork adds](#what-this-fork-adds).

![The popup while connected, with the connection details and the two switches](store/screenshots/01-popup-connected.png)

## What this fork adds

Everything here was added on top of version 0.2.8 of the original project.

**1.0.0**

- First release published from this fork, with ready-made downloads for Windows, macOS and Linux.
- The install commands and the extension's "Install the host component" page now install this fork's host.

**0.3.1**

- Fixed the extension failing to start when the browser withholds the `webNavigation` permission. This happened after refreshing an unpacked copy loaded over the store version. In that case, only the automatic tab reload is lost until the browser restarts.
- Removed an unrecognized manifest field that caused a warning.

**0.3.0**

- **Auto-connect**: the last used profile connects when the browser opens. It keeps trying for about 20 seconds, because the network may not be ready right after the computer starts.
- **Block until connected**: an optional switch that holds pages until the VPN is up, then reloads only the tabs that failed.
- **Easy way back to the normal connection**: Disconnect always returns to it and stays there until you open the browser again. If the VPN fails while pages are blocked, you choose between **Try again** and **Use normal connection**.
- **New popup**: shows how long you have been connected, the server and the local proxy, along with the profile selector and both switches. It follows the browser's light or dark theme.
- **A real "Connected"**: the extension waits for the WireGuard server to respond, instead of only checking that the local proxy has started.
- **Protection if the VPN drops**: if the host stops during a session, pages stay blocked until you choose what to do.

The README, documentation, code comments and messages have also been translated from Spanish to English. The extension itself still includes a Spanish translation, used when the browser is set to Spanish.

## How it works

```
┌─ MV3 extension ──────────────────────────────┐
│  • Options page: create/edit N profiles      │
│  • Popup: connect/disconnect + status        │
│  • chrome.proxy.settings → 127.0.0.1:<SOCKS5>│
│  • connectNative ↔ Go host                   │
└───────────────────────┬──────────────────────┘
                        │ Native Messaging (stdin/stdout)
┌───────────────────────▼───────────────────────┐
│  Go host (native messaging host)              │
│  • Builds the config in memory                │
│  • Starts/stops wireproxy as a library        │
│  • Exposes SOCKS5 on 127.0.0.1                │
└───────────────────────┬───────────────────────┘
                        │ used as a library
┌───────────────────────▼───────────────────────┐
│  wireproxy (user space, no root)              │
│  • WireGuard tunnel → UDP to the peer endpoint│
│  • Local SOCKS5 exposed to the browser        │
└───────────────────────────────────────────────┘
```

Only the browser goes through the VPN; every other connection on the system is left alone.

The toolbar icon is green when the VPN is connected and red when it is not. If the
connection fails, it also shows a "!" badge. With host 0.3.0 or later, "connected"
means that the WireGuard server has responded. With an older host, it only means
that the local proxy is running.

## Requirements

- **Chrome / Chromium / Edge / Brave** (or another Chromium-based browser with MV3 support), version 116 or later.
- A working remote **WireGuard server** (with its peer configured).
- **Go 1.26+**, only if you build the host yourself.

## Installing this version

1. Download `wireguardext-extension-vX.Y.Z.zip` from the [latest release](https://github.com/Surjo11/wireguardext/releases/latest) and extract it to a folder you will keep. Do not delete or move the folder afterwards, because the browser needs it.

2. Open `chrome://extensions` (`brave://extensions` in Brave), turn on **Developer mode**, click **Load unpacked** and select the extracted folder. If you have the original WireGuardExt from the Chrome Web Store, remove it first: both use the same ID. Removing it deletes its saved profiles, so export them before.

3. Install the host, the helper program that makes the VPN connection:

   ```powershell
   # Windows (PowerShell)
   irm https://raw.githubusercontent.com/Surjo11/wireguardext/main/docs/install.ps1 | iex
   ```

   ```bash
   # Linux / macOS
   curl -fsSL https://raw.githubusercontent.com/Surjo11/wireguardext/main/docs/install.sh | bash
   ```

4. Restart the browser.

The host installer copies the binary to `~/.local/share/wireguardext/` (Linux/macOS) or `%LOCALAPPDATA%\wireguardext\` (Windows), generates the Native Messaging manifest and registers it. On Linux and macOS it registers in each browser it finds among Chrome, Chromium, Edge, Brave and Vivaldi. On Windows it writes the Chrome and Edge keys in `HKCU`. It needs neither root nor administrator rights. On macOS it removes the *quarantine* attribute from the binary so that Gatekeeper does not block it.

To undo the installation: `wireguardext-host uninstall`.

### Installing the host by hand

Instead of the command in step 3, you can download the host package for your system from the [latest release](https://github.com/Surjo11/wireguardext/releases/latest), extract it and run its `install` subcommand (`.\wireguardext-host.exe install` on Windows, `./wireguardext-host install` on Linux and macOS):

| System | Architecture | Package |
|---|---|---|
| Linux | x86_64 | `wireguardext-host-linux-amd64-vX.Y.Z.tar.gz` |
| Linux | ARM64 | `wireguardext-host-linux-arm64-vX.Y.Z.tar.gz` |
| macOS (Intel) | x86_64 | `wireguardext-host-darwin-amd64-vX.Y.Z.tar.gz` |
| macOS (Apple Silicon) | ARM64 | `wireguardext-host-darwin-arm64-vX.Y.Z.tar.gz` |
| Windows | x86_64 | `wireguardext-host-windows-amd64-vX.Y.Z.zip` |
| Windows | ARM64 | `wireguardext-host-windows-arm64-vX.Y.Z.zip` |

### Installing from the source code

You need Go 1.26 or later. Get the code, load the `extension/` folder as in step 2, and let the wrapper in `install/` build the host and install it:

```bash
git clone https://github.com/Surjo11/wireguardext.git
cd wireguardext
./install/install.sh     # Linux / macOS
.\install\install.ps1    # Windows (PowerShell)
```

### Using the original project's host

This fork's extension also works with host 0.2.8 from the [original project](https://github.com/yoprogramo/wireguardext), with two limits:

- "Connected" only means that the local proxy is running, not that the server has responded.
- With **Block until connected** on, if you closed the browser while disconnected, the first tabs may load over the normal connection when you open it again.

## Usage

1. Open the extension's options (right-click the icon → Options, or **Configure profiles** in the popup).
2. Create a profile by hand (**+ New profile**) or **import an existing WireGuard `.conf`**:
   - Use the **Import .conf** button, or drag `.conf` files onto the profile list.
   - You can import several `.conf` files at once, and `.conf` files with several `[Peer]` sections (one profile is created per peer).
   - Each profile can be **exported** back to `.conf` with its own button.
3. The fields of each profile are the standard WireGuard ones:
   - **Private key** (PrivateKey) and **Address** (comma-separated tunnel addresses, e.g. `10.0.0.2/32, fd00::2/128`).
   - **Peer public key**, **Endpoint** (`host:port`) and **AllowedIPs** (`0.0.0.0/0` for everything).
4. Click the extension icon → select the profile → **Connect**.
5. Check at `https://ifconfig.me` that your IP has changed.

### Auto-connect and blocking

The popup has two switches:

- **Auto-connect** (on by default): when the browser opens, the last used profile connects. If it fails, the icon and the popup say so. After you click **Disconnect**, it does not connect again until the next time you open the browser.
- **Block until connected** (off by default, needs Auto-connect): when the browser opens, pages do not load until the VPN connects, and the ones that failed reload by themselves. If the VPN fails, they stay blocked until you choose **Try again** or **Use normal connection**.

Blocking needs host 0.3.0 or later to cover every case. With an older one, if you closed the browser while disconnected, the first tabs may load over the normal connection when you open it again.

## Stable extension ID

The ID of **WireGuardExt** is always **`ngfheojelhaaceelejicpkdfagmhkoam`**, whether you install it from the Chrome Web Store or load the `extension/` folder unpacked.

This works because `extension/manifest.json` includes the extension's **public key** (`"key"`). Without it, Chrome would derive the ID from the folder path, giving a different ID on every machine or folder and forcing you to reinstall the host each time.

In practice, **the native host is registered once** and does not need registering again if you move the extension to another folder. The ID is baked into the manifest that `wireguardext-host install` generates, so the installation asks for nothing.

> If you need to register the host for another ID during development (for example, a copy loaded without the public key), use `wireguardext-host install --extension-id <ID>`.

> The `key` field is the **public** key and does not compromise Google's signing of the extension in the store. The release `.zip` keeps it, so it loads with the fixed ID. `build/package.sh store` makes a separate `.zip` without it, because the store rejects packages with an embedded `key`.

## Troubleshooting

### The extension stops working after refreshing it

If you loaded this version over the store version, clicking refresh in `chrome://extensions` can make the browser use the store version's permissions. Since 0.3.1 the VPN keeps working in that case, but blocked tabs do not reload by themselves. Restart the browser to fix it.

### My home LAN and the server's network use the same subnet (e.g. both `192.168.1.0/24`)

This is the classic case where a **system-level** WireGuard VPN fails: the client's routing table decides that the target IP (e.g. `192.168.1.50` at the office) belongs to the local network, and the packet never leaves the home router, so it never reaches the server.

With **WireGuardExt this works without extra configuration**, because the tunnel is **not** a system network interface. The browser sends all its traffic to a local SOCKS5 proxy (`127.0.0.1`) managed by wireproxy, which puts it, encrypted, into the UDP tunnel to the WireGuard endpoint. The routing decision is made by wireproxy **inside** the tunnel, not by the client's operating system, so the subnet collision on the client does not matter: the packet is decrypted on the server side, where that IP is on the right network.

Things to keep in mind:

- **Only the browser** goes through the tunnel. The other apps on the computer keep using the home network directly (there is no system-level WG interface, precisely to avoid the collision).
- Use the **literal IP** (`http://192.168.1.50`) in the address bar. If you also want to resolve internal names, set the office DNS server as the interface **DNS** in the profile; names such as `host.local` will then resolve through the tunnel too.
- `AllowedIPs = 0.0.0.0/0` (the usual value) is already correct: there is no need to change it.
- The **server** must allow forwarding that traffic to its LAN (`net.ipv4.ip_forward=1`), and the target machine must have the server as its gateway (or the server must do SNAT). That part is configured on the server, not in the extension.

### The connection fails with `encoding/hex: invalid byte`

The keys in a `.conf` are in base64, and the extension/host already convert them to the hex format that WireGuard's IPC requires. If you see this error, make sure you are using host binary **v0.1.2 or later** (earlier versions passed the base64 key without converting it).

## Project structure

```
wireguardext/
├── extension/      # MV3 WebExtension (vanilla JS, no build step)
│   ├── background/ # Service worker (orchestrator)
│   ├── lib/        # storage, native, proxy, validate, conf (import/export)
│   ├── options/    # Settings page (profile CRUD + .conf import)
│   ├── onboarding/ # Help page for installing the host
│   ├── popup/      # Status, profile selector and switches
│   ├── _locales/   # English and Spanish texts
│   └── icons/
├── host/           # Native messaging host in Go
├── install/        # Development install wrappers for Linux/macOS/Windows
├── build/          # Packaging and test scripts
├── store/          # Chrome Web Store listing and screenshots
└── docs/           # Architecture, protocol and privacy policy
```

## Packaging for distribution

`build/package.sh` builds the host for all platforms and packages the extension:

```bash
./build/package.sh              # everything: extension + 6 host binaries
./build/package.sh extension    # only the extension (.zip)
./build/package.sh store        # the extension for the Chrome Web Store (.zip without "key")
./build/package.sh host         # only the host binaries
```

It writes to `dist/`:

| Artifact | Description |
|---|---|
| `wireguardext-extension-vX.Y.Z.zip` | Extension to extract and load unpacked |
| `wireguardext-extension-store-vX.Y.Z.zip` | Extension to upload to the Chrome Web Store (only with `store`) |
| `wireguardext-host-{linux,darwin,windows}-{amd64,arm64}-vX.Y.Z.{tar.gz,zip}` | Native host per platform (self-installing binary, README and LICENSE) |

The host is built with `CGO_ENABLED=0` (fully static) and `-trimpath -ldflags="-s -w"` (optimized binary). The version is read automatically from the extension's `manifest.json`.

## CI and releases (GitHub Actions)

The repository includes two workflows in `.github/workflows/`:

- **`ci.yml`** runs on every push to `main` and every PR: `go vet`, tests, build and `gofmt` check of the host, a smoke test of the Native Messaging protocol, JS syntax and JSON validation, and a test packaging of the extension. It runs the host on Go 1.26 and the latest stable version.
- **`release.yml`** runs when a `v*` tag is pushed (e.g. `v1.0.0`): it checks that the tag matches the version in the code, builds the host for the 6 platforms, packages the extension, runs the smoke test on the Linux binary and **creates a GitHub Release** with all the artifacts attached and the notes from `.github/release-notes.md`.

### Publishing a release

```bash
# 1. Update the version in extension/manifest.json and host/types.go, and the
#    notes in .github/release-notes.md.
# 2. Tag it and push the tag:
git tag v1.0.0
git push origin v1.0.0
```

The workflow then creates the release with the downloadable binaries. There is no need to run `build/package.sh` by hand.

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Detailed design, and why it is not done in pure WASM.
- [`docs/PROTOCOL.md`](docs/PROTOCOL.md) — Messages between the extension and the host.
- [`docs/PRIVACY.md`](docs/PRIVACY.md) — Privacy policy.

## License

Copyright 2026 yoprogramo (yoprogramo@gmail.com). Distributed under the **Apache License 2.0**. See the [LICENSE](LICENSE) file for the full terms.

This fork modifies the original files. The changes are summarized in [What this fork adds](#what-this-fork-adds), and the git history shows every changed file.

### Third-party dependencies

This project includes or links third-party software under its own licenses:

- [wireproxy](https://github.com/windtf/wireproxy) — user-space WireGuard client (BSD-3-Clause).
- [wireguard-go](https://github.com/WireGuard/wireguard-go) — official WireGuard implementation in Go (MIT).
- [go-socks5](https://github.com/things-go/go-socks5) — SOCKS5 server (MIT).

## Credits

- [yoprogramo/wireguardext](https://github.com/yoprogramo/wireguardext) — the original project this fork is based on.
- [wireproxy](https://github.com/windtf/wireproxy) — user-space WireGuard client.
- [wireguard-go](https://github.com/WireGuard/wireguard-go) — official WireGuard implementation in Go.
