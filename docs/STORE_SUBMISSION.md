# Chrome Web Store — Submission guide

Step-by-step guide to publishing WireGuardExt on the Chrome Web Store (CWS). The
fields are written to pass **human review**, which is stricter for extensions with
the `proxy` + `nativeMessaging` permissions.

> This guide comes from the original project, and its links point there. To publish
> a fork, replace them with your own. The fixed ID and its key belong to the
> original store item, so a new item gets a different ID.

> Before you start, enable **GitHub Pages** in this repo (Settings → Pages →
> Source: `main` / `/docs` folder). This publishes the privacy policy at
> `https://yoprogramo.github.io/wireguardext/`, a URL needed in step 3.

---

## 0. Developer account

- Go to <https://chrome.google.com/webstore/devportal/>.
- Sign in with the Google account that will publish the extension.
- Pay the **one-time 5 USD fee** (identity verification is mandatory; card and,
  depending on the region, phone verification).

---

## 1. Create the item and upload the .zip

```bash
./build/package.sh extension     # generates dist/wireguardext-extension-vX.Y.Z.zip
```

- In the dashboard → **Add new item** → drag in
  `dist/wireguardext-extension-vX.Y.Z.zip`.
- **Important:** upload the `.zip` (not "load unpacked"). Only the published zip
  goes through review and receives a stable ID.

---

## 2. Store listing

| Field | Value |
|---|---|
| **Name** | `WireGuardExt` (taken from the manifest's `name`; the listing can override it) |
| **Summary** (≤132 chars) | `Route only this browser's traffic through a WireGuard tunnel, without affecting the rest of the system.` |
| **Category** | `Productivity` |
| **Language** | `English`; add `Spanish` as an additional translation |
| **Icon** (128×128) | `extension/icons/icon-128.png` |
| **Screenshots** | 1–5 images (see `store/README.md`). At least 1 is mandatory. |
| **Small promo tile** (440×280) | Optional but recommended. |
| **Marquee promo** (1400×560) | Optional. |

### Description text

Use the draft in `store/README.md` ("Description" section). Paste it here.

---

## 3. Privacy practices  ⚠️ **the most critical part**

The item's **Privacy practices** tab. This is what the Chrome team reviews most
closely for sensitive permissions.

### 3a. Privacy policy URL

```
https://yoprogramo.github.io/wireguardext/
```

(Served by GitHub Pages from `docs/index.html`; the content is in
`docs/PRIVACY.md`.)

### 3b. Permission justification

For **each** permission, state why it is needed and whether it exposes sensitive data:

- **`proxy`** — *To route the browser's traffic through the user's own
  WireGuard SOCKS5 tunnel running locally, and to restore the direct
  connection when the user disconnects. Does not intercept or read page
  content.* — Collects no data.
- **`storage`** — *To save the user's WireGuard profiles and connection
  state locally on their device, so the configuration persists across
  browser restarts.* — Stores the user's credentials locally; they are not
  sent to any developer server.
- **`nativeMessaging`** — *To communicate with the local companion host
  application (the user installs it separately) that runs the userspace
  wireproxy WireGuard client. Communication is local (stdin/stdout), not a
  network socket.* — Collects no data.
- **`webNavigation`** — *To notice which tabs failed to load while waiting for
  the VPN to connect, so that only those tabs are reloaded. Page addresses are
  not used or stored.* — Collects no data.

### 3c. Single purpose

Mandatory field (≤132 chars). One sentence describing the single purpose:

```
Route browser traffic through a user-configured WireGuard VPN tunnel, without affecting system-wide networking.
```

### 3d. Data usage declarations

- **Authentication:** No — *This extension does not require authentication
  and does not request accounts.*
- **Personally identifiable information:** No.
- **Financial / payment:** No.
- **Personal communications:** No.
- **Location:** No.
- **Web history:** No.
- **User activity / website content:** No.
- Check **"I do not sell or transfer user data to third parties."**
- Check **"I do not use or transfer user data for purposes unrelated to my
  item's single purpose."**

> Since you declare no permission that uses data, you will appear in the category
> of extensions that **do not require disclosure of data sales**. This helps pass
> the review.

### 3e. Remote code

- Check **"No, I am not using remote code."** — The extension neither loads nor
  runs external code (no `eval`, no remote scripts).

---

## 4. Distribution

- **Visibility:** choose `Public` (appears in searches) or `Unlisted`
  (installable only with a direct link). `Unlisted` is useful for testing with
  chosen users before making it public.
- **Regions:** all by default; you can limit them.

---

## 5. The host ID: already solved

WireGuardExt's extension ID is **fixed**:
`ngfheojelhaaceelejicpkdfagmhkoam`. It is baked into the host manifest generated
by `wireguardext-host install`, so the user never enters an ID.

The host installation flow (handled by the self-installing binary itself):

```bash
# One-command installer (what the extension's onboarding page shows)
curl -fsSL https://yoprogramo.github.io/wireguardext/install.sh | bash   # Linux/macOS
irm https://yoprogramo.github.io/wireguardext/install.ps1 | iex          # Windows
```

> On Windows, the one-command installer runs through `Invoke-Expression`, so the
> ExecutionPolicy (restricted by default) blocks nothing. Manual installation does
> not need PowerShell either: run `wireguardext-host.exe install` directly from cmd.

> **Note on the fixed ID:** it is achieved with the public key (`"key"`) in
> `extension/manifest.json`, extracted from the `.crx` published by the CWS. The
> `.zip` uploaded to the store is generated without that field (see
> `build/package.sh`), because Google rejects packages with an embedded `key`; the
> key is only kept in the source tree, for unpacked loads.

---

## 6. Final checklist

- [ ] `manifest.json` with `version`, `default_locale`, `homepage_url`.
- [ ] `.zip` regenerated with `./build/package.sh extension`.
- [ ] GitHub Pages active and the privacy URL responds (`200 OK`).
- [ ] Privacy practices filled in (single purpose + justifications + all data
      declarations set to "No").
- [ ] At least 1 screenshot uploaded (1280×800 or 640×400).
- [ ] 128×128 icon uploaded.
- [ ] No remote code (manual review).
