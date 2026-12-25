// storage.js — Wrapper sobre chrome.storage para perfiles VPN, ajustes y conexión.
//
// En storage.local (persistente):
//   "profiles" → array de objetos Profile
//   "settings" → { autoConnect, blockUntilConnected, lastProfileId }
// En storage.session (se vacía al cerrar el navegador):
//   "connection"  → { phase, profileId, server, socksPort, since, blocked, error }
//   "blockedTabs" → ids de las pestañas que fallaron mientras se bloqueaba
//
// Un Profile tiene la forma:
//   { id, name, interface: {privateKey, address, dns, mtu},
//     peer: {publicKey, endpoint, allowedIPs, presharedKey, persistentKeepalive} }

const KEY_PROFILES = "profiles";
const KEY_SETTINGS = "settings";
const KEY_LEGACY_STATE = "state";
const KEY_CONNECTION = "connection";
const KEY_BLOCKED_TABS = "blockedTabs";

const DEFAULT_SETTINGS = {
  autoConnect: true,
  blockUntilConnected: false,
  lastProfileId: null,
};

/** Genera un UUID v4 sin dependencias. */
function uuid() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  // Fallback para contextos sin crypto.randomUUID.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Devuelve una promesa que resuelve al valor almacenado en key (o fallback). */
function get(key, fallback) {
  return new Promise((resolve) => {
    chrome.storage.local.get([key], (result) => {
      resolve(result[key] ?? fallback);
    });
  });
}

/** Devuelve una promesa que resuelve al fijar key = value. */
function set(key, value) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [key]: value }, resolve);
  });
}

// --- Perfiles ---

/** Obtiene todos los perfiles. */
export async function getProfiles() {
  return (await get(KEY_PROFILES, [])).slice();
}

/** Obtiene un perfil por id, o null. */
export async function getProfile(id) {
  const profiles = await getProfiles();
  return profiles.find((p) => p.id === id) ?? null;
}

/** Crea un perfil nuevo con id autogenerado. Devuelve el perfil creado. */
export async function addProfile(profile) {
  const profiles = await getProfiles();
  const newProfile = { ...profile, id: uuid() };
  profiles.push(newProfile);
  await set(KEY_PROFILES, profiles);
  return newProfile;
}

/** Actualiza un perfil existente (por id). Devuelve true si se encontró. */
export async function updateProfile(profile) {
  const profiles = await getProfiles();
  const idx = profiles.findIndex((p) => p.id === profile.id);
  if (idx === -1) return false;
  profiles[idx] = { ...profiles[idx], ...profile, id: profiles[idx].id };
  await set(KEY_PROFILES, profiles);
  return true;
}

/** Elimina un perfil por id. */
export async function deleteProfile(id) {
  const profiles = await getProfiles();
  const next = profiles.filter((p) => p.id !== id);
  await set(KEY_PROFILES, next);
}

// --- Ajustes ---

/** Obtiene los ajustes de conexión automática. */
export async function getSettings() {
  const settings = { ...DEFAULT_SETTINGS, ...(await get(KEY_SETTINGS, {})) };
  if (!settings.lastProfileId) {
    // Hasta la 0.2.x el último perfil vivía en "state" mientras estaba conectado.
    settings.lastProfileId = (await get(KEY_LEGACY_STATE, null))?.activeProfileId ?? null;
  }
  return settings;
}

/** Fusiona los ajustes con los campos proporcionados y devuelve el resultado. */
export async function setSettings(patch) {
  const next = { ...(await getSettings()), ...patch };
  await set(KEY_SETTINGS, next);
  return next;
}

/** Perfil que se conecta al abrir el navegador: el último usado o el primero. */
export async function getStartupProfile() {
  const { lastProfileId } = await getSettings();
  const profiles = await getProfiles();
  return profiles.find((p) => p.id === lastProfileId) ?? profiles[0] ?? null;
}

// --- Conexión de esta sesión del navegador ---
//
// chrome.storage.session sobrevive a la muerte del service worker, pero se vacía
// al cerrar el navegador o recargar la extensión. Que no haya nada guardado es
// la señal de que el navegador se acaba de abrir.

export async function getConnection() {
  return (await chrome.storage.session.get(KEY_CONNECTION))[KEY_CONNECTION] ?? null;
}

export function setConnection(connection) {
  return chrome.storage.session.set({ [KEY_CONNECTION]: connection });
}

export async function getBlockedTabs() {
  return (await chrome.storage.session.get(KEY_BLOCKED_TABS))[KEY_BLOCKED_TABS] ?? [];
}

export function setBlockedTabs(tabIds) {
  return chrome.storage.session.set({ [KEY_BLOCKED_TABS]: tabIds });
}

/** Avisa de cada cambio de la conexión. */
export function onConnectionChanged(cb) {
  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes[KEY_CONNECTION]?.newValue) cb(changes[KEY_CONNECTION].newValue);
  });
}
