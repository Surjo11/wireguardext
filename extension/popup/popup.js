// popup.js — Popup logic: status, profile selector and connection settings.
//
// The service worker owns the state: this only renders the connection it publishes
// in storage.session and sends it commands.

import * as storage from "../lib/storage.js";
import { applyI18n, t } from "../lib/i18n.js";
import { createInvader } from "../lib/invader.js";

// Translate the static strings in the HTML.
applyI18n(document);

const $ = (id) => document.getElementById(id);
const select = $("profile-select");
const btnToggle = $("btn-toggle");
const btnNormal = $("btn-normal");
const autoConnect = $("auto-connect");
const blockUntilConnected = $("block-until-connected");
const invader = createInvader();
$("screen").append(invader);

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
  off: "arcade_status_off",
  connecting: "arcade_status_connecting",
  connected: "arcade_status_connected",
  failed: "arcade_status_failed",
};
// The plain words, shown when hovering over the arcade status.
const STATUS_HINT_KEYS = {
  off: "status_disconnected",
  connecting: "status_connecting",
  connected: "status_connected",
  failed: "status_error",
};
const SCREEN_KEYS = {
  off: "arcade_screen_off",
  connecting: "arcade_screen_connecting",
  failed: "arcade_screen_failed",
};
const TOGGLE_KEYS = {
  off: "arcade_btn_connect",
  connecting: "arcade_btn_cancel",
  connected: "arcade_btn_disconnect",
  failed: "arcade_btn_retry",
};

function render() {
  const { phase, blocked } = conn;

  $("status").className = `status ${phase}`;
  $("status").textContent = t(STATUS_KEYS[phase]);
  $("status").title = t(STATUS_HINT_KEYS[phase]);
  renderScreen(phase);

  $("details").hidden = phase !== "connected";
  if (phase === "connected") {
    $("server").textContent = conn.server;
    $("local-proxy").textContent = `127.0.0.1:${conn.socksPort}`;
  }
  renderDuration();

  const showNote = (phase === "off" && !hostMissing) || (phase === "connecting" && blocked);
  $("note").hidden = !showNote;
  if (showNote) $("note").textContent = t(phase === "off" ? "note_off" : "note_connecting_blocked");

  $("warning").hidden = phase !== "failed";
  if (phase === "failed") {
    $("warning-reason").textContent = errorText(conn.error);
    $("warning-effect").textContent = t(blocked ? "warn_blocked" : "warn_normal");
  }
  $("host-missing").hidden = !(hostMissing || (phase === "failed" && conn.error.code === "host_missing"));

  btnToggle.className = phase === "off" || phase === "failed" ? "btn btn-primary" : "btn";
  btnToggle.textContent = t(TOGGLE_KEYS[phase]);
  btnToggle.disabled = select.disabled && (phase === "off" || phase === "failed");
  btnNormal.hidden = !(phase === "failed" && blocked);
}

function renderScreen(phase) {
  $("screen").className = `screen ${phase}`;
  $("message").textContent = phase === "connected" ? "" : t(SCREEN_KEYS[phase]);
  $("message").classList.toggle("blink", phase === "connecting");
  $("lives").textContent = phase === "failed" ? "♡♡♡" : "♥♥♥";
  invader.classList.toggle("moving", phase === "connected");
  $("ground").classList.toggle("moving", phase === "connected" || phase === "connecting");
}

function errorText({ code, message }) {
  if (code === "other") return t("fail_other", message);
  return t(`fail_${code}`);
}

/** Connected time, which is also the score: one point per second. */
function renderDuration() {
  const connected = conn.phase === "connected";
  const seconds = connected ? Math.max(0, Math.floor((Date.now() - conn.since) / 1000)) : 0;
  $("score").textContent = t("arcade_score", String(seconds).padStart(6, "0"));
  if (!connected) return;
  const minutes = Math.floor(seconds / 60);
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
  setInterval(renderDuration, 1000);

  hostMissing = (await sendCommand("checkHost").catch(() => null))?.hostMissing ?? false;
  render();
}

init();
