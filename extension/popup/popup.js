// popup.js — Popup logic: status, profile selector and connection settings.
//
// The service worker owns the state: this only renders the connection it publishes
// in storage.session and sends it commands.

import * as storage from "../lib/storage.js";
import { applyI18n, t } from "../lib/i18n.js";

// Translate the static strings in the HTML.
applyI18n(document);

const $ = (id) => document.getElementById(id);
const select = $("profile-select");
const btnToggle = $("btn-toggle");
const btnNormal = $("btn-normal");
const autoConnect = $("auto-connect");
const blockUntilConnected = $("block-until-connected");

let conn = null;
let hostMissing = false;

/** Sends a command to the service worker. */
async function sendCommand(command, payload = {}) {
  const response = await chrome.runtime.sendMessage({ command, ...payload });
  if (!response?.ok) throw new Error(response?.error ?? "unknown error");
  return response.data;
}

// --- Render ---

function renderProfiles(profiles, selectedId) {
  select.replaceChildren(
    ...profiles.map((p) => new Option(p.name, p.id, false, p.id === selectedId))
  );
  if (profiles.length === 0) select.append(new Option(t("no_profiles"), ""));
  select.disabled = profiles.length === 0;
}

const STATUS_KEYS = {
  off: "status_disconnected",
  connecting: "status_connecting",
  connected: "status_connected",
  failed: "status_error",
};
const TOGGLE_KEYS = {
  off: "btn_connect",
  connecting: "btn_cancel",
  connected: "btn_disconnect",
  failed: "btn_retry",
};

function render() {
  const { phase, blocked } = conn;

  $("status").className = `status ${phase}`;
  $("status").textContent = t(STATUS_KEYS[phase]);

  $("details").hidden = phase !== "connected";
  if (phase === "connected") {
    $("server").textContent = conn.server;
    $("local-proxy").textContent = `127.0.0.1:${conn.socksPort}`;
    renderDuration();
  }

  const showNote = (phase === "off" && !hostMissing) || (phase === "connecting" && blocked);
  $("note").hidden = !showNote;
  if (showNote) $("note").textContent = t(phase === "off" ? "note_off" : "note_connecting_blocked");

  $("warning").hidden = phase !== "failed";
  if (phase === "failed") {
    $("warning-reason").textContent = errorText(conn.error);
    $("warning-effect").textContent = t(blocked ? "warn_blocked" : "warn_normal");
  }
  $("host-missing").hidden = !(hostMissing || (phase === "failed" && conn.error.code === "host_missing"));

  btnToggle.textContent = t(TOGGLE_KEYS[phase]);
  btnToggle.disabled = select.disabled && (phase === "off" || phase === "failed");
  btnNormal.hidden = !(phase === "failed" && blocked);
}

function errorText({ code, message }) {
  if (code === "other") return t("fail_other", message);
  return t(`fail_${code}`);
}

function renderDuration() {
  if (conn?.phase !== "connected") return;
  const minutes = Math.floor((Date.now() - conn.since) / 60000);
  $("connected-for").textContent =
    minutes < 1
      ? t("duration_under_minute")
      : minutes < 60
        ? t("duration_minutes", String(minutes))
        : t("duration_hours", String(Math.floor(minutes / 60)), String(minutes % 60));
}

function renderSettings(settings) {
  autoConnect.checked = settings.autoConnect;
  blockUntilConnected.checked = settings.blockUntilConnected;
  // Without auto-connect there is nothing to wait for when the browser opens.
  blockUntilConnected.disabled = !settings.autoConnect;
}

// --- Actions ---

btnToggle.addEventListener("click", () => {
  if (conn.phase === "connected" || conn.phase === "connecting") sendCommand("disconnect");
  else sendCommand("connect", { profileId: select.value });
});
btnNormal.addEventListener("click", () => sendCommand("disconnect"));

for (const [input, key] of [
  [autoConnect, "autoConnect"],
  [blockUntilConnected, "blockUntilConnected"],
]) {
  input.addEventListener("change", async () => {
    renderSettings(await sendCommand("setSettings", { settings: { [key]: input.checked } }));
  });
}

$("btn-options").addEventListener("click", () => chrome.runtime.openOptionsPage());

// Opens the onboarding page (host installation) in a new tab.
$("btn-install-host").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("onboarding/onboarding.html") });
});

// --- Init ---

async function init() {
  const [profiles, settings, connection] = await Promise.all([
    storage.getProfiles(),
    storage.getSettings(),
    sendCommand("getConnection"),
  ]);
  renderSettings(settings);
  renderProfiles(profiles, connection.profileId ?? settings.lastProfileId);
  conn = connection;
  render();

  storage.onConnectionChanged((next) => {
    conn = next;
    if (conn.phase === "connected") hostMissing = false;
    render();
  });
  setInterval(renderDuration, 5000);

  hostMissing = (await sendCommand("checkHost").catch(() => null))?.hostMissing ?? false;
  render();
}

init();
