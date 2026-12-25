# Messaging protocol (extension ↔ host)

The extension and the native host communicate through **Chrome's Native Messaging**: JSON messages with a 4-byte little-endian length prefix, over the host process's stdin/stdout.

- Encoding: UTF-8 JSON.
- Prefix: little-endian `uint32` with the payload length in bytes.
- Maximum size: 1 MiB.

## Extension → Host

### `ping`

Host healthcheck.

```json
{ "command": "ping" }
```

### `start`

Starts wireproxy with the given profile and a SOCKS5 listener on `127.0.0.1`. If `socksPort` is `0`, the default port (8869) is used.

```json
{
  "command": "start",
  "socksPort": 0,
  "profile": {
    "id": "uuid",
    "name": "Work",
    "interface": {
      "privateKey": "base64...",
      "address": "10.0.0.2/32",
      "dns": "1.1.1.1",
      "mtu": 1280
    },
    "peer": {
      "publicKey": "base64...",
      "endpoint": "vpn.example.com:51820",
      "allowedIPs": "0.0.0.0/0",
      "presharedKey": "",
      "persistentKeepalive": 25
    }
  }
}
```

### `stop`

Stops the active tunnel.

```json
{ "command": "stop" }
```

### `status`

Queries the current state of the tunnel.

```json
{ "command": "status" }
```

### `directPac`

Requests a PAC that answers "direct connection" while the host lives (since 0.3.0).

```json
{ "command": "directPac" }
```

## Host → Extension

### `pong`

Response to `ping`.

```json
{ "type": "pong", "version": "0.1.0" }
```

### `started`

wireproxy is running and the SOCKS5 is listening on `socksPort`.

```json
{ "type": "started", "socksPort": 8869 }
```

### `stopped`

The tunnel has stopped.

```json
{ "type": "stopped" }
```

### `status`

Current state.

```json
{
  "type": "status",
  "running": true,
  "socksPort": 8869,
  "profileName": "Work",
  "handshake": "done"
}
```

`handshake` is `pending` until the server responds and `done` afterwards. It only appears with the tunnel active, and since host 0.3.0.

### `pac`

Response to `directPac`.

```json
{ "type": "pac", "url": "http://127.0.0.1:40065/direct.pac" }
```

### `error`

Error during an operation. `code` identifies the category.

```json
{ "type": "error", "code": "start_failed", "message": "missing PrivateKey" }
```

Known codes:

| code | meaning |
|---|---|
| `unknown_command` | The received command does not exist |
| `missing_profile` | `start` received without `profile` |
| `pac_failed` | The PAC server could not be opened |
| `start_failed` | wireproxy could not start (invalid config, unresolvable endpoint, port in use, etc.) |

### `log` (asynchronous notification)

Forwarded wireproxy logs. It does not answer any specific command.

```json
{ "type": "log", "level": "info", "message": "..." }
```

## Internal extension messages (UI ↔ service worker)

These are not Native Messaging but `chrome.runtime.sendMessage` within the extension itself:

| command | payload | response |
|---|---|---|
| `connect` | `{ profileId }` | — (the outcome is published in `storage.session`) |
| `disconnect` | — | — |
| `getConnection` | — | `{ phase, profileId, server, socksPort, since, blocked, error }` |
| `setSettings` | `{ settings }` | resulting settings |
| `checkHost` | — | `{ version, hostMissing }` |
