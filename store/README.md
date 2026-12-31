# Store assets — WireGuardExt

Assets for the Chrome Web Store listing: the screenshots, what each one shows, and
the listing text. The links in the text point to the original project.

---

## Screenshots

The CWS asks for **between 1 and 5** screenshots (1280×800 or 640×400, PNG/JPEG).
They are kept in this folder under these names:

| File | What to show | How to get it |
|---|---|---|
| `screenshots/01-popup-connected.png` | The popup with a connected profile (green "PLAYER ON" status, connection details, "STOP (disconnect)" button). | Set up a real profile, connect it and capture only the popup. |
| `screenshots/02-popup-disconnected.png` | The popup while disconnected, with the profile selector and the "START (connect)" button. | Disconnect and capture the popup. |
| `screenshots/03-options-list.png` | The options page with 2–3 profile cards (shows endpoints and addresses). | `chrome-extension://<id>/options/options.html` with several profiles created. |
| `screenshots/04-options-form.png` | The profile editing form (PrivateKey, Address, Endpoint, AllowedIPs… fields). | Click "+ New profile" or "Edit" and capture the completed form. |
| `screenshots/05-onboarding.png` (optional) | The onboarding page with the host install command (a single command for the user's OS) and the check button. | Open the popup without the host installed → "Install the host component" → capture the tab. |

**Tips:**
- Set the **browser language to English** (`chrome://settings/languages`) so that
  the screenshots come out in English and work for the global listing.
- Hide or blur any real private key / endpoint before uploading.
- Crop to exactly **1280×800** (the CWS scales it well to 640×400).

### Templates with the brand background (optional but recommended)

`store/make-templates.py` generates 5 **1280×800** SVG templates in
`store/screenshots/`, with the WireGuardExt brand background and a dashed area
where the screenshot goes. It overwrites the SVG files that are already there:

```bash
python3 store/make-templates.py
```

Editing workflow (with [Inkscape](https://inkscape.org/), free):

1. Open `store/screenshots/01-popup-connected.svg` (etc.).
2. `File → Import…` your PNG screenshot; place it inside the dashed area.
3. Delete the dashed rectangle and the "Paste the screenshot here" text.
4. `File → Export → Export PNG` → dimensions **1280×800**, same base name (`.png`).

The popup templates (`01`, `02`) already draw a browser window in the background
and place the popup area at the top right, as in Chrome. The full-page ones (`03`,
`04`, `05`) use a clean full-width rectangle.

---

## Listing text (Description)

Paste this block into the item's **Description** field. It is in English because
the global review prioritizes that language; the Spanish listing is added as an
additional translation from the dashboard.

### English (main description)

> **WireGuardExt — Browser-only WireGuard VPN**
>
> Route **only your browser's traffic** through a WireGuard tunnel, without
> touching the rest of your system's networking. Unlike a system-wide VPN,
> WireGuardExt leaves your other apps, games, and background services on their
> normal connection.
>
> **How it works**
> The extension pairs with a small open-source companion app (a userspace
> WireGuard client, [wireproxy](https://github.com/pufferffish/wireproxy)) that
> you install on your computer. It exposes a local SOCKS5 proxy that only this
> browser uses — so DNS and traffic stay inside the tunnel, with no leaks to
> your system.
>
> **Features**
> - 🔒 Browser-only routing: the rest of your system keeps its normal network.
> - 👤 Bring your own server: configure any WireGuard peer you control.
> - 📑 Multiple profiles: keep several VPN endpoints and switch with one click.
> - ⚡ Auto-connect: connect the last used profile when the browser opens, with an
>   optional switch that blocks pages until the VPN is up.
> - 📥 Import `.conf` files exported by your WireGuard provider.
> - 🚫 No accounts, no telemetry, no tracking. Your credentials never leave
>   your device.
>
> **Privacy**
> WireGuardExt does not collect, sell, or share your data. Profiles are stored
> locally in your browser. Traffic goes only to the WireGuard server you
> configured. See the full policy: <https://yoprogramo.github.io/wireguardext/>
>
> **Requirements**
> - A working WireGuard server (peer) you can configure.
> - The companion host application, installed once from the
>   [releases page](https://github.com/yoprogramo/wireguardext/releases/latest).
>   The extension will guide you through it the first time.
>
> Open source (Apache-2.0): <https://github.com/yoprogramo/wireguardext>

### Spanish (additional translation)

> **WireGuardExt — VPN WireGuard solo para el navegador**
>
> Enruta **únicamente el tráfico de tu navegador** por un túnel WireGuard, sin
> afectar a la conexión del resto del sistema. A diferencia de una VPN global,
> WireGuardExt deja tus otras aplicaciones en su red normal.
>
> **Cómo funciona**
> La extensión se complementa con una pequeña aplicación de código abierto
> (un cliente WireGuard en espacio de usuario,
> [wireproxy](https://github.com/pufferffish/wireproxy)) que instalas en tu
> equipo. Expone un proxy SOCKS5 local que solo usa este navegador, de modo que
> el DNS y el tráfico viajan dentro del túnel, sin fugas al sistema.
>
> **Características**
> - 🔒 Enrutado solo del navegador: el resto del sistema usa su red habitual.
> - 👤 Tu propio servidor: configura cualquier peer de WireGuard que controles.
> - 📑 Varios perfiles: guarda varios endpoints y cambia con un clic.
> - ⚡ Conexión automática: conecta el último perfil al abrir el navegador, con una
>   opción para bloquear las páginas hasta que la VPN esté activa.
> - 📥 Importa archivos `.conf` de tu proveedor de WireGuard.
> - 🚫 Sin cuentas, sin telemetría, sin rastreo. Tus credenciales no salen de
>   tu dispositivo.
>
> **Privacidad**
> WireGuardExt no recopila, vende ni comparte tus datos. Los perfiles se
> guardan localmente en tu navegador. El tráfico va únicamente al servidor de
> WireGuard que hayas configurado. Consulta la política completa:
> <https://yoprogramo.github.io/wireguardext/>
>
> **Requisitos**
> - Un servidor WireGuard (peer) funcional que puedas configurar.
> - La aplicación host auxiliar, que se instala una vez desde la
>   [página de releases](https://github.com/yoprogramo/wireguardext/releases/latest).
>   La extensión te guiará la primera vez.
>
> Código abierto (Apache-2.0): <https://github.com/yoprogramo/wireguardext>

---

## Summary (short, ≤132 characters)

> EN: `Route only this browser's traffic through a WireGuard tunnel. Browser-only VPN, no telemetry.`
>
> ES: `Enruta solo el tráfico de tu navegador por un túnel WireGuard. VPN solo para el navegador.`

## Suggested category

`Productivity` (it also fits `Search Tools`, but Productivity is more visible).

## Store icon

Use `extension/icons/icon-128.png`. To replace it with a more polished one,
regenerate or swap it before packaging the `.zip`.
