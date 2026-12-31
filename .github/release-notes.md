**Put only your browser on a WireGuard VPN and leave the rest of your computer alone.**

WireGuardExt sends your browser's traffic through your own WireGuard server, while your games and other apps keep their normal connection. It works in Chrome, Brave, Edge and other Chromium browsers.

![The popup while connected](https://raw.githubusercontent.com/Surjo11/wireguardext/main/store/screenshots/01-popup-connected.png)

**It needs a small helper program on your computer.** Browsers do not let an extension open a WireGuard connection by itself, so the extension has the buttons and the helper (the "host", `wireguardext-host.exe` on Windows) makes the connection. You install it once, without administrator rights, and the browser starts it when the VPN needs it.

This is a fork of [yoprogramo/wireguardext](https://github.com/yoprogramo/wireguardext), based on its version 0.2.8.

## New in 1.1.0

- **Retro arcade look:** the popup is now a small game screen with a pixel alien and a score that counts the seconds you have been connected.
- **The alien's color is your status:** green when connected, yellow when not connected and red when something failed.
- **Profiles as player cards:** the profiles page shows which one is connected, with an empty slot to add another.
- **Always dark:** the extension no longer follows the browser's light theme.

Connecting, blocking and your profiles work as before.

### Updating from 1.0.0

1. Download `wireguardext-extension-v….zip` below and extract it over the folder you loaded in the browser, replacing the files.
2. Restart the browser.

Your profiles stay. You do not need to install the helper program again, because it works the same as in 1.0.0.

## What this fork adds to the original

- **Auto-connect:** your last used profile connects when the browser opens.
- **Block until connected:** an optional switch that holds pages until the VPN is up, then reloads only the tabs that failed.
- **Easy way back:** Disconnect always returns you to your normal connection.
- **New popup:** shows how long you have been connected and to which server.
- **A real "Connected":** it waits for the VPN server to respond before saying so.
- **Protection if the VPN drops:** pages stay blocked until you choose what to do.

## How to install

You need a WireGuard server or a `.conf` file from your VPN provider, and Chrome, Brave, Edge or another Chromium browser.

1. Download `wireguardext-extension-v….zip` below and extract it to a folder you will keep.
2. Open `chrome://extensions` (`brave://extensions` in Brave), turn on **Developer mode**, click **Load unpacked** and select that folder.
3. Install the host, the helper program that makes the VPN connection. On Windows, open PowerShell and run:

   ```powershell
   irm https://raw.githubusercontent.com/Surjo11/wireguardext/main/docs/install.ps1 | iex
   ```

   On Linux or macOS, open a terminal and run:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/Surjo11/wireguardext/main/docs/install.sh | bash
   ```

4. Restart the browser.

If you have the original WireGuardExt from the Chrome Web Store, export your profiles and remove it first, because both use the same extension ID. The [README](https://github.com/Surjo11/wireguardext#readme) has more details.
