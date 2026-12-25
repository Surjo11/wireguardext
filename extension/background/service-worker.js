// service-worker.js — Orquestador principal de la extensión.
//
// Responsabilidades:
//   1. Conectar solo al abrir el navegador, si el usuario lo tiene activado.
//   2. Exponer comandos a la UI (popup/onboarding) vía chrome.runtime.onMessage.
//   3. Retener las páginas hasta que haya VPN y recargar las que fallaron.
//   4. Reflejar el estado en el icono.
//
// El estado vive en `conn` y se copia a chrome.storage.session en cada cambio:
//
//   phase       tráfico del navegador
//   ----------  ---------------------------------------------------------------
//   off         conexión normal
//   connecting  conexión normal, o retenido si conn.blocked
//   connected   por la VPN
//   failed      conexión normal, o retenido si conn.blocked
//
// "Retenido" significa que el proxy apunta a un túnel que no está en marcha.
//
// El navegador carga las primeras pestañas antes de que arranque este script, así
// que para bloquear al abrir, la configuración de proxy que quedó guardada ya
// tiene que bloquear. Al cerrar con la VPN conectada es así (el túnel muere con el
// navegador); al cerrar en conexión normal, de eso se encarga useDirect().

import * as storage from "../lib/storage.js";
import * as native from "../lib/native.js";
import { applyProxy, applyPac, clearProxy } from "../lib/proxy.js";
import { endpointHost } from "../lib/endpoint.js";

// WireGuard reintenta el handshake cada 5 s: esto da margen a tres intentos.
const HANDSHAKE_TIMEOUT_MS = 12000;
// Al encender el equipo la red puede tardar en estar lista.
const STARTUP_RETRY_MS = 20000;
const RETRY_DELAY_MS = 2000;

// Puerto que usa el host por defecto (defaultSocksPort en wireproxy.go).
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
// Momento en que el tráfico dejó de estar retenido por última vez.
let releasedAt = 0;
// Cada conexión o desconexión invalida las operaciones anteriores aún en curso.
let operation = 0;
// La conexión normal va por el PAC del host (ver useDirect).
let usingPac = false;

// --- Arranque ---

// Sin listener, Chrome no despertaría al service worker al abrir el navegador.
chrome.runtime.onStartup.addListener(() => {});
chrome.runtime.onInstalled.addListener(() => {});

native.init();
const ready = boot();

async function boot() {
  const saved = await storage.getConnection();
  if (saved) {
    // El SW ha muerto y revivido en la misma sesión del navegador. Con él se
    // cerró el host y por tanto el túnel: si había uno, hay que rehacerlo.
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

  // El navegador se acaba de abrir (o la extensión se acaba de cargar).
  const settings = await storage.getSettings();
  const profile = settings.autoConnect ? await storage.getStartupProfile() : null;
  if (!profile) {
    await useNormalConnection();
    return;
  }
  // La configuración de proxy persiste: puede seguir apuntando al túnel anterior.
  if (settings.blockUntilConnected) await applyProxy(DEFAULT_SOCKS_PORT);
  else await clearProxy();
  open(profile, { hold: settings.blockUntilConnected, retryFor: STARTUP_RETRY_MS });
}

// --- Conexión ---

/**
 * Conecta un perfil. No lanza errores: el resultado queda en `conn`.
 * @param {object} profile
 * @param {{hold: boolean, retryFor?: number}} options hold = no dejar pasar
 *   tráfico por la conexión normal hasta que conecte o el usuario decida.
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
        console.warn("No se pudo conectar:", e.message);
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

/** Arranca el túnel y espera a que el servidor responda. Devuelve el puerto. */
async function startTunnel(profile, isCurrent) {
  native.init();
  const { socksPort } = await native.start(profile, 0);
  const deadline = Date.now() + HANDSHAKE_TIMEOUT_MS;
  while (isCurrent()) {
    const status = await native.status();
    // Un host antiguo no informa del handshake: se da por bueno.
    if (status.handshake !== "pending") break;
    if (Date.now() >= deadline) {
      throw Object.assign(new Error("El servidor VPN no responde"), { code: "no_response" });
    }
    await sleep(250);
  }
  return socksPort;
}

/** Vuelve a la conexión normal hasta que el usuario conecte o reabra el navegador. */
async function useNormalConnection() {
  operation++;
  native.stop().catch(() => {});
  await useDirect();
  await setConn(OFF);
  await reloadBlockedTabs();
}

/**
 * Pone el navegador en conexión directa. Si hay que bloquear en la próxima
 * apertura, lo hace mediante un PAC del host que deja de existir al cerrar.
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
    // Mientras tanto se ha podido conectar o cambiar el ajuste.
    if (id !== operation || !blocksOnOpen(await storage.getSettings())) return;
    await applyPac(url);
    usingPac = true;
  } catch (e) {
    // Host antiguo o ausente: al reabrir, las primeras pestañas no se bloquean.
    console.warn("No se pudo preparar el bloqueo al abrir:", e.message);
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

// --- Pestañas que fallaron mientras se retenía el tráfico ---

//
// Si la extensión se cargó descomprimida encima de la de la tienda, al recargarla
// el navegador usa los permisos de la versión de la tienda y chrome.webNavigation
// no existe. La VPN tiene que funcionar igual; solo se pierde la recarga.

chrome.webNavigation?.onErrorOccurred.addListener(async ({ tabId, frameId, error, timeStamp }) => {
  if (frameId !== 0 || !HELD_ERRORS.has(error)) return;
  await ready;
  if (timeStamp < releasedAt) {
    // Falló justo antes de liberar el tráfico y el aviso ha llegado después.
    reloadTab(tabId);
  } else if (conn.blocked || conn.phase === "connecting") {
    blockedTabs.add(tabId);
    await storage.setBlockedTabs([...blockedTabs]);
  }
});

// Si la pestaña ya ha cargado otra cosa, no hay que tocarla.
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
  chrome.tabs.reload(tabId).catch(() => {}); // puede haberse cerrado
}

// --- Icono ---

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
    console.error("No se pudo actualizar el icono:", e);
  }
}

// --- Comandos desde la UI ---

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  // Usamos async: devolvemos true para mantener sendResponse vivo.
  handleCommand(message)
    .then((result) => sendResponse({ ok: true, data: result }))
    .catch((err) => sendResponse({ ok: false, error: err.message }));
  return true; // respuesta asíncrona
});

async function handleCommand(message) {
  await ready;
  switch (message.command) {
    case "connect": {
      const profile = await storage.getProfile(message.profileId);
      if (!profile) throw new Error("Perfil no encontrado");
      // Si el tráfico iba por la VPN o estaba retenido, un fallo no debe
      // sacarlo por la conexión normal sin que el usuario lo decida.
      open(profile, { hold: conn.phase === "connected" || conn.blocked });
      return;
    }

    case "disconnect":
      return useNormalConnection();

    case "getConnection":
      return conn;

    case "setSettings":
      return changeSettings(message.settings);

    // Comprueba el host. Si no está instalado, lo señala explícitamente para que
    // la UI pueda mostrar el onboarding en vez de un error genérico.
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
      throw new Error("Comando desconocido: " + message.command);
  }
}

function blocksOnOpen(settings) {
  return settings.autoConnect && settings.blockUntilConnected;
}

async function changeSettings(patch) {
  const settings = await storage.setSettings(patch);
  if (!conn.blocked) {
    // No afecta a lo que ya está abierto, solo a la próxima apertura.
    if (conn.phase === "off" || conn.phase === "failed") await useDirect();
  } else if (!blocksOnOpen(settings)) {
    // Desactivarlo con el tráfico retenido lo libera; si estaba conectando, sigue.
    const profile = conn.phase === "connecting" ? await storage.getProfile(conn.profileId) : null;
    await useNormalConnection();
    if (profile) open(profile, { hold: false });
  }
  return settings;
}

// --- Notificaciones del host ---

native.subscribe((msg) => {
  if (msg.type === "log") {
    console.log(`[wireproxy ${msg.level}]`, msg.message);
  } else if (msg.type === "disconnected") {
    console.warn("[host] desconectado", msg.message || "");
    // El proxy sigue apuntando al túnel caído: nada sale por la conexión normal
    // hasta que el usuario elija.
    if (conn.phase === "connected") {
      setConn({ phase: "failed", since: null, blocked: true, error: { code: "lost" } });
    } else if (usingPac) {
      useDirect(); // el PAC ha muerto con el host
    }
  } else if (msg.type === "error") {
    console.error("[host] error:", msg.message);
  }
});
