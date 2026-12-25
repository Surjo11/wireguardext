# Architecture

## Overview

WireGuardExt routes **only the browser's traffic** through a WireGuard tunnel. It does so with three pieces:

1. **MV3 extension** — configures the browser proxy (`chrome.proxy.settings`) to point to a local SOCKS5, and provides the UI.
2. **Native messaging host (Go)** — receives commands from the extension over stdin/stdout and starts/stops wireproxy in the same process.
3. **wireproxy** — user-space WireGuard client (no root, no kernel TUN) that exposes the SOCKS5 and encrypts the traffic to the remote peer.

```
Browser ──(web traffic)──▶ SOCKS5 (127.0.0.1:8869)
                                  │
                                  ▼
                          wireproxy (userspace)
                                  │ Noise crypto (WireGuard)
                                  ▼
                          UDP to the peer endpoint ──▶ Internet
```

The other applications on the system do **not** go through the browser proxy, so their connections are unchanged.

## Connection flow

1. The user selects a profile in the popup and clicks **Connect**. With auto-connect on, the service worker does this by itself when the browser opens.
2. The extension sends `{command:"start", profile:{...}}` to the host over Native Messaging.
3. The host builds wireproxy's `Configuration` in memory (no temporary files).
4. The host calls `wireproxy.StartWireguard(conf, logLevel)`, which starts the tunnel, and serves SOCKS5 on its own listener.
5. The host responds `{type:"started", socksPort:8869}`.
6. The extension queries `status` until the WireGuard server has responded (see [Connection state](#connection-state)).
7. The extension applies `chrome.proxy.settings` → `fixed_servers` with the `socks5` scheme pointing to `127.0.0.1:8869`.
8. From then on, all the browser's HTTP/HTTPS traffic goes through the tunnel.

Disconnecting reverses the process: `{command:"stop"}` → the host stops wireproxy → the extension restores a direct connection.

## Why not pure WASM inside the browser?

The initial idea was to run wireproxy directly inside the extension, compiled to WebAssembly. **This is not viable** because of an architectural blocker:

- WireGuard carries its Noise cryptography in **UDP packets** to the peer endpoint. This is intrinsic to the protocol.
- MV3 WebExtensions **do not expose raw UDP or TCP sockets**. Only `fetch` (HTTP request/response) and `WebSocket`.
- `chrome.sockets.udp` belonged to *Chrome Apps*, a deprecated platform; it is **not available in MV3 extensions**. ([Chromium issue 40068590](https://issues.chromium.org/40068590))
- Compiling Go/WireGuard to WASM does not get around the browser sandbox: the runtime would fail when trying to open the UDP socket. ([WebAssembly/design#1251](https://github.com/WebAssembly/design/issues/1251))

The only real case of `wireguard-go` running in WASM inside a browser is the **NetBird Browser Client**, but it solves a different use case (a corporate P2P network with its own signaling) and does not apply as a VPN proxy to an arbitrary WireGuard endpoint. ([NetBird docs](https://docs.netbird.io/manage/peers/browser-client/architecture))

**Conclusion:** a native process with access to sockets is needed. Native Messaging is the standard mechanism for extensions to interact with native processes, and wireproxy, being user-space, needs neither root nor a kernel network interface. The combination meets the goal: a VPN for the browser only, without privileges.

## wireproxy as a library

wireproxy exposes a public Go API that allows integrating it **in the same process** as the host (not as a subprocess):

- `StartWireguard(conf *Configuration, logLevel int) (*VirtualTun, error)` — starts the tunnel.
- `Configuration{Device *DeviceConfig, Routines []RoutineSpawner}` — in-memory config.
- `Socks5Config{BindAddress, Username, Password}` implements `RoutineSpawner` and brings up the SOCKS5 listener.

This gives a single binary and direct control of the life cycle.

### Life cycle management (a real Start/Stop)

`Socks5Config.SpawnRoutine` uses `server.ListenAndServe`, which blocks and does not expose the `net.Listener` (it also calls `log.Fatal` if accept fails, which would kill the whole host). To have a **real** `Stop`, the host **does not use** wireproxy's routines. Instead:

1. It creates the TCP `net.Listener` itself (`net.Listen("tcp", "127.0.0.1:port")`).
2. It builds a `socks5.Server` with the `VirtualTun`'s dial and resolver (`vt.Tnet.DialContext`, `vt` as resolver).
3. It serves it in a goroutine with `server.Serve(ln)`.
4. On `Stop`: it closes the listener (stops accepting) and calls `vt.Dev.Close()` (closes the UDP binds and stops the wireguard-go goroutines).

This makes disconnecting clean: the browser stops routing through the SOCKS5 and the WireGuard tunnel is really closed.

## Connection state

The service worker is the sole owner of the state (`off`, `connecting`, `connected`, `failed`). It publishes it in `chrome.storage.session`, and the popup only renders it and sends commands.

`chrome.storage.session` is cleared when the browser closes or the extension is reloaded. Finding it empty when the SW starts is the signal that auto-connect must be applied; if it has data, the SW has merely come back mid-session. In that case the host died with it (its stdin closes), so the tunnel is rebuilt if it was connected.

After starting the tunnel, the extension queries `status` until `handshake` is `done`; if it does not arrive within 12 s, the attempt is considered failed. When the browser opens, attempts are repeated for about 20 s.

## Block until connected

The browser loads the first tabs before the SW starts, and also before `declarativeNetRequest` rules are loaded. The only thing applied from the very first request is the saved proxy configuration, so it has to be left in a blocking state when the browser closes:

- **Closed with the VPN connected:** the proxy points to a SOCKS5 that no longer exists.
- **Closed on the normal connection:** the proxy is a mandatory PAC served by the host that answers `DIRECT`. On reopening, the host is not there, the PAC cannot be downloaded and Chrome does not fall back to a direct connection.

Tabs whose main frame failed in the meantime are recorded with `chrome.webNavigation.onErrorOccurred` and reloaded when traffic is released. The others are left alone.

## Security

- **Private keys**: stored in `chrome.storage.local` (inside the browser profile) and only sent to the host in the `start` command. They are not logged.
- **Native Messaging**: the manifest restricts `allowed_origins` to the extension's specific ID. No other origin can communicate with the host.
- **SOCKS5 without credentials**: it listens on `127.0.0.1`, so only local processes can use it. It is not exposed to the network.

## Known limitations

- **One active VPN at a time.** Switching profiles stops the current tunnel (closes listener + device) and starts the new one.
- **No hot-swap** in wireproxy: switching means restarting the tunnel.
- **DNS**: with the `socks5` scheme, DNS resolution goes through the tunnel (avoids leaks). The DNS configured in the profile (`Interface.DNS`) is used internally by wireproxy.
