// storage.js — Wrapper over chrome.storage for VPN profiles, settings and connection.
//
// In storage.local (persistent):
//   "profiles" → array of Profile objects
//   "settings" → { autoConnect, blockUntilConnected, lastProfileId }
// In storage.session (cleared when the browser closes):
//   "connection"  → { phase, profileId, server, socksPort, since, blocked, error }
//   "blockedTabs" → ids of the tabs that failed while blocking
//
// A Profile has the shape:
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

/** Generates a UUID v4 without dependencies. */
function uuid() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  // Fallback for contexts without crypto.randomUUID.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Returns a promise that resolves to the value stored in key (or fallback). */
function get(key, fallback) {
  return new Promise((resolve) => {
    chrome.storage.local.get([key], (result) => {
      resolve(result[key] ?? fallback);
    });
  });
}

/** Returns a promise that resolves once key = value is set. */
function set(key, value) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [key]: value }, resolve);
  });
}

// --- Profiles ---

/** Gets all profiles. */
export async function getProfiles() {
  return (await get(KEY_PROFILES, [])).slice();
}

/** Gets a profile by id, or null. */
export async function getProfile(id) {
  const profiles = await getProfiles();
  return profiles.find((p) => p.id === id) ?? null;
}

/** Creates a new profile with an auto-generated id. Returns the created profile. */
export async function addProfile(profile) {
  const profiles = await getProfiles();
  const newProfile = { ...profile, id: uuid() };
  profiles.push(newProfile);
  await set(KEY_PROFILES, profiles);
  return newProfile;
}

/** Updates an existing profile (by id). Returns true if it was found. */
export async function updateProfile(profile) {
  const profiles = await getProfiles();
  const idx = profiles.findIndex((p) => p.id === profile.id);
  if (idx === -1) return false;
  profiles[idx] = { ...profiles[idx], ...profile, id: profiles[idx].id };
  await set(KEY_PROFILES, profiles);
  return true;
}

/** Deletes a profile by id. */
export async function deleteProfile(id) {
  const profiles = await getProfiles();
  const next = profiles.filter((p) => p.id !== id);
  await set(KEY_PROFILES, next);
}

// --- Settings ---

/** Gets the auto-connect settings. */
export async function getSettings() {
  const settings = { ...DEFAULT_SETTINGS, ...(await get(KEY_SETTINGS, {})) };
  if (!settings.lastProfileId) {
    // Up to 0.2.x the last profile lived in "state" while it was connected.
    settings.lastProfileId = (await get(KEY_LEGACY_STATE, null))?.activeProfileId ?? null;
  }
  return settings;
}

/** Merges the given fields into the settings and returns the result. */
export async function setSettings(patch) {
  const next = { ...(await getSettings()), ...patch };
  await set(KEY_SETTINGS, next);
  return next;
}

/** Profile to connect when the browser opens: the last used one, or the first. */
export async function getStartupProfile() {
  const { lastProfileId } = await getSettings();
  const profiles = await getProfiles();
  return profiles.find((p) => p.id === lastProfileId) ?? profiles[0] ?? null;
}

// --- Connection for this browser session ---
//
// chrome.storage.session survives the death of the service worker, but is cleared
// when the browser closes or the extension is reloaded. Finding nothing saved is
// the sign that the browser has just opened.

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

/** Notifies of every change to the connection. */
export function onConnectionChanged(cb) {
  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes[KEY_CONNECTION]?.newValue) cb(changes[KEY_CONNECTION].newValue);
  });
}
