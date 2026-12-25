// service-worker.js — Main orchestrator of the extension.
//
// Responsibilities:
//   1. Connect automatically when the browser opens, if the user has it enabled.
//   2. Expose commands to the UI (popup/onboarding) via chrome.runtime.onMessage.
//   3. Hold pages until the VPN is up and reload the ones that failed.
//   4. Reflect the state in the icon.
//
// The state lives in `conn` and is copied to chrome.storage.session on every change:
//
//   phase       browser traffic
//   ----------  ---------------------------------------------------------------
//   off         normal connection
//   connecting  normal connection, or held if conn.blocked
//   connected   through the VPN
//   failed      normal connection, or held if conn.blocked
//
// "Held" means that the proxy points to a tunnel that is not running.
//
// The browser loads the first tabs before this script starts, so to block on
// open, the saved proxy configuration must already be a blocking one. When the
// browser closes with the VPN connected, it is (the tunnel dies with the browser);
// when it closes on the normal connection, useDirect() takes care of it.

import * as storage from "../lib/storage.js";
import * as native from "../lib/native.js";
import { applyProxy, applyPac, clearProxy } from "../lib/proxy.js";
import { endpointHost } from "../lib/endpoint.js";

// WireGuard retries the handshake every 5 s: this leaves room for three attempts.
const HANDSHAKE_TIMEOUT_MS = 12000;
// After the computer is turned on, the network may take a while to be ready.
const STARTUP_RETRY_MS = 20000;
const RETRY_DELAY_MS = 2000;

// Port the host uses by default (defaultSocksPort in wireproxy.go).
const DEFAULT_SOCKS_PORT = 8869;

const HELD_ERRORS = new Set([
  "net::ERR_PROXY_CONNECTION_FAILED",
  "net::ERR_SOCKS_CONNECTION_FAILED",
  "net::ERR_MANDATORY_PROXY_CONFIGURATION_FAILED",
]);

const OFF = {
  phase: "off",
  profileId: null,
  server: null,
  socksPort: null,
  since: null,
  blocked: false,
  error: null,
};

let conn = OFF;
let blockedTabs = new Set();
// When traffic last stopped being held.
let releasedAt = 0;
// Each connect or disconnect invalidates earlier operations still in progress.
let operation = 0;
// The normal connection goes through the host's PAC (see useDirect).
let usingPac = false;

// --- Startup ---

// Without a listener, Chrome would not wake the service worker when the browser opens.
chrome.runtime.onStartup.addListener(() => {});
chrome.runtime.onInstalled.addListener(() => {});

native.init();
const ready = boot();

async function boot() {
  const saved = await storage.getConnection();
  if (saved) {
    // The SW died and came back within the same browser session. The host closed
    // with it, and so did the tunnel: if there was one, it must be rebuilt.
    conn = saved;
    blockedTabs = new Set(await storage.getBlockedTabs());
    if (conn.phase === "connected" || conn.phase === "connecting") {
      const profile = await storage.getProfile(conn.profileId);
      if (profile) open(profile, { hold: conn.phase === "connected" || conn.blocked });
      else await useNormalConnection();
    } else if (!conn.blocked) {
      await useDirect();
    }
    return;
  }

  // The browser has just opened (or the extension has just been loaded).
  const settings = await storage.getSettings();
  const profile = settings.autoConnect ? await storage.getStartupProfile() : null;
  if (!profile) {
    await useNormalConnection();
    return;
  }
  // The proxy configuration persists: it may still point to the previous tunnel.
  if (settings.blockUntilConnected) await applyProxy(DEFAULT_SOCKS_PORT);
  else await clearProxy();
  open(profile, { hold: settings.blockUntilConnected, retryFor: STARTUP_RETRY_MS });
}

// --- Connection ---

/**
 * Connects a profile. Does not throw: the outcome is stored in `conn`.
 * @param {object} profile
 * @param {{hold: boolean, retryFor?: number}} options hold = do not let traffic
 *   out over the normal connection until it connects or the user decides.
 */
async function open(profile, { hold, retryFor = 0 }) {
  const id = ++operation;
  const isCurrent = () => id === operation;
  const giveUpAt = Date.now() + retryFor;

  await setConn({
    ...OFF,
    phase: "connecting",
    profileId: profile.id,
    server: endpointHost(profile.peer?.endpoint),
    blocked: hold,
  });

  while (isCurrent()) {
    try {
      const socksPort = await startTunnel(profile, isCurrent);
      if (!isCurrent()) return;
      await applyProxy(socksPort);
      if (!isCurrent()) return;
      usingPac = false;
      await setConn({ phase: "connected", socksPort, since: Date.now(), blocked: false });
      await storage.setSettings({ lastProfileId: profile.id });
      await reloadBlockedTabs();
      return;
    } catch (e) {
      if (!isCurrent()) return;
      if (native.isHostMissing() || Date.now() >= giveUpAt) {
        console.warn("Could not connect:", e.message);
        native.stop().catch(() => {});
        await setConn({ phase: "failed", error: describeError(e) });
        if (!conn.blocked) {
          await useDirect();
          await reloadBlockedTabs();
        }
        return;
      }
      await sleep(RETRY_DELAY_MS);
    }
  }
}

/** Starts the tunnel and waits for the server to respond. Returns the port. */
async function startTunnel(profile, isCurrent) {
  native.init();
  const { socksPort } = await native.start(profile, 0);
  const deadline = Date.now() + HANDSHAKE_TIMEOUT_MS;
  while (isCurrent()) {
    const status = await native.status();
    // An old host does not report the handshake: assume it succeeded.
    if (status.handshake !== "pending") break;
    if (Date.now() >= deadline) {
      throw Object.assign(new Error("The VPN server is not responding"), { code: "no_response" });
    }
    await sleep(250);
  }
  return socksPort;
}

/** Returns to the normal connection until the user connects or reopens the browser. */
async function useNormalConnection() {
  operation++;
  native.stop().catch(() => {});
  await useDirect();
  await setConn(OFF);
  await reloadBlockedTabs();
}

/**
 * Switches the browser to a direct connection. If the next open has to block, it
 * does so through a PAC served by the host, which is gone once the browser closes.
 */
async function useDirect() {
  usingPac = false;
  await clearProxy();
  if (blocksOnOpen(await storage.getSettings())) armBlockOnOpen();
}

async function armBlockOnOpen() {
  const id = operation;
  try {
    native.init();
    const { url } = await native.directPac();
    // Meanwhile, a connection may have started or the setting may have changed.
    if (id !== operation || !blocksOnOpen(await storage.getSettings())) return;
    await applyPac(url);
    usingPac = true;
  } catch (e) {
    // Old or missing host: on the next open, the first tabs are not blocked.
    console.warn("Could not prepare blocking on open:", e.message);
  }
}

async function setConn(patch) {
  conn = { ...conn, ...patch };
  await Promise.all([storage.setConnection(conn), updateIcon()]);
}

function describeError(e) {
  if (native.isHostMissing()) return { code: "host_missing" };
  return { code: e.code ?? "other", message: e.message };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// --- Tabs that failed while traffic was held ---

//
// If the extension was loaded unpacked over the store version, reloading it makes
// the browser use the store version's permissions, and chrome.webNavigation does
// not exist. The VPN must still work; only the automatic reload is lost.

chrome.webNavigation?.onErrorOccurred.addListener(async ({ tabId, frameId, error, timeStamp }) => {
  if (frameId !== 0 || !HELD_ERRORS.has(error)) return;
  await ready;
  if (timeStamp < releasedAt) {
    // It failed just before traffic was released and the event arrived afterwards.
    reloadTab(tabId);
  } else if (conn.blocked || conn.phase === "connecting") {
    blockedTabs.add(tabId);
    await storage.setBlockedTabs([...blockedTabs]);
  }
});

// If the tab has already loaded something else, leave it alone.
chrome.webNavigation?.onCommitted.addListener(async ({ tabId, frameId }) => {
  if (frameId !== 0) return;
  await ready;
  if (blockedTabs.delete(tabId)) await storage.setBlockedTabs([...blockedTabs]);
});

async function reloadBlockedTabs() {
  releasedAt = Date.now();
  const tabs = [...blockedTabs];
  blockedTabs.clear();
  await storage.setBlockedTabs([]);
  tabs.forEach(reloadTab);
}

function reloadTab(tabId) {
  chrome.tabs.reload(tabId).catch(() => {}); // it may have been closed
}

// --- Icon ---

async function updateIcon() {
  const { phase } = conn;
  const suffix = phase === "connected" ? "-connected" : "";
  const status = { off: "disconnected", failed: "error" }[phase] ?? phase;
  try {
    await Promise.all([
      chrome.action.setIcon({
        path: {
          16: chrome.runtime.getURL(`icons/icon-16${suffix}.png`),
          48: chrome.runtime.getURL(`icons/icon-48${suffix}.png`),
          128: chrome.runtime.getURL(`icons/icon-128${suffix}.png`),
        },
      }),
      chrome.action.setBadgeText({ text: { failed: "!", connecting: "…" }[phase] ?? "" }),
      chrome.action.setBadgeBackgroundColor({ color: phase === "failed" ? "#d32f2f" : "#757575" }),
      chrome.action.setTitle({ title: `WireGuardExt: ${chrome.i18n.getMessage(`status_${status}`)}` }),
    ]);
  } catch (e) {
    console.error("Could not update the icon:", e);
  }
}

// --- Commands from the UI ---

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  // We use async: return true to keep sendResponse alive.
  handleCommand(message)
    .then((result) => sendResponse({ ok: true, data: result }))
    .catch((err) => sendResponse({ ok: false, error: err.message }));
  return true; // asynchronous response
});

async function handleCommand(message) {
  await ready;
  switch (message.command) {
    case "connect": {
      const profile = await storage.getProfile(message.profileId);
      if (!profile) throw new Error("Profile not found");
      // If traffic was going through the VPN or was held, a failure must not send
      // it over the normal connection without the user deciding so.
      open(profile, { hold: conn.phase === "connected" || conn.blocked });
      return;
    }

    case "disconnect":
      return useNormalConnection();

    case "getConnection":
      return conn;

    case "setSettings":
      return changeSettings(message.settings);

    // Checks the host. If it is not installed, says so explicitly so that the UI
    // can show the onboarding instead of a generic error.
    case "checkHost":
      native.init();
      try {
        const { version } = await native.ping();
        return { version, hostMissing: false };
      } catch (e) {
        if (native.isHostMissing()) return { hostMissing: true };
        throw e;
      }

    default:
      throw new Error("Unknown command: " + message.command);
  }
}

function blocksOnOpen(settings) {
  return settings.autoConnect && settings.blockUntilConnected;
}

async function changeSettings(patch) {
  const settings = await storage.setSettings(patch);
  if (!conn.blocked) {
    // Does not affect what is already open, only the next time the browser opens.
    if (conn.phase === "off" || conn.phase === "failed") await useDirect();
  } else if (!blocksOnOpen(settings)) {
    // Turning it off while traffic is held releases it; if it was connecting, it goes on.
    const profile = conn.phase === "connecting" ? await storage.getProfile(conn.profileId) : null;
    await useNormalConnection();
    if (profile) open(profile, { hold: false });
  }
  return settings;
}

// --- Host notifications ---

native.subscribe((msg) => {
  if (msg.type === "log") {
    console.log(`[wireproxy ${msg.level}]`, msg.message);
  } else if (msg.type === "disconnected") {
    console.warn("[host] disconnected", msg.message || "");
    // The proxy still points to the dead tunnel: nothing goes out over the normal
    // connection until the user chooses.
    if (conn.phase === "connected") {
      setConn({ phase: "failed", since: null, blocked: true, error: { code: "lost" } });
    } else if (usingPac) {
      useDirect(); // the PAC died with the host
    }
  } else if (msg.type === "error") {
    console.error("[host] error:", msg.message);
  }
});
