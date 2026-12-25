// conf.js — Import and export profiles from/to WireGuard .conf files.
//
// .conf format (INI with [Interface] and [Peer] sections):
//   [Interface]
//   PrivateKey = <base64>
//   Address = 10.0.0.2/32
//   DNS = 1.1.1.1
//   MTU = 1280
//
//   [Peer]
//   PublicKey = <base64>
//   Endpoint = vpn.example.com:51820
//   AllowedIPs = 0.0.0.0/0
//   PresharedKey = <base64>
//   PersistentKeepalive = 25
//
// If there are several [Peer] sections, several profiles are created (all sharing
// the same interface). wg-quick keys that are not relevant (Table, PostUp,
// ListenPort...) are silently ignored.

import { validateProfile } from "./validate.js";

/**
 * Parses the contents of a WireGuard .conf file.
 * @param {string} text File contents.
 * @returns {object[]} Array of profiles (1 per [Peer]). If there is no [Peer],
 *                     returns one profile with an empty peer.
 */
export function parseWireGuardConf(text) {
  const { interface: iface, peers } = tokenize(text);

  const baseInterface = {
    privateKey: iface.PrivateKey ?? "",
    address: iface.Address ?? "",
    dns: firstDNS(iface.DNS) ?? "",
    mtu: toInt(iface.MTU) || 0,
  };

  // If there is no [Peer], return a profile with a blank peer for the user to
  // fill in.
  if (peers.length === 0) {
    return [
      {
        name: "",
        interface: baseInterface,
        peer: { publicKey: "", endpoint: "", allowedIPs: "0.0.0.0/0", presharedKey: "", persistentKeepalive: 0 },
      },
    ];
  }

  return peers.map((peer, i) => ({
    name: "",
    interface: baseInterface,
    peer: {
      publicKey: peer.PublicKey ?? "",
      endpoint: peer.Endpoint ?? "",
      allowedIPs: peer.AllowedIPs ?? "0.0.0.0/0",
      presharedKey: peer.PresharedKey ?? "",
      persistentKeepalive: toInt(peer.PersistentKeepalive) || 0,
    },
  }));
}

/**
 * Tokenizes the text into sections {interface, peers}.
 * @param {string} text
 */
function tokenize(text) {
  const lines = text.split(/\r?\n/);
  let current = null; // "interface" | "peer" | null
  const iface = {};
  const peers = [];
  let peer = null;

  for (const raw of lines) {
    let line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;

    // [Interface] / [Peer] section
    const section = line.match(/^\[(.+)\]$/);
    if (section) {
      const name = section[1].toLowerCase();
      if (name === "interface") {
        current = "interface";
      } else if (name === "peer") {
        if (peer) peers.push(peer);
        peer = {};
        current = "peer";
      } else {
        current = null; // unknown section
      }
      continue;
    }

    // Key = value
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();

    if (current === "interface") {
      if (key === "Address" && iface[key]) {
        iface[key] += ", " + value;
      } else {
        iface[key] = value;
      }
    } else if (current === "peer") {
      peer[key] = value;
    }
  }
  if (peer) peers.push(peer);

  return { interface: iface, peers };
}

/**
 * Converts a profile to WireGuard .conf text.
 * @param {object} profile
 * @returns {string}
 */
export function profileToConf(profile) {
  const i = profile.interface ?? {};
  const p = profile.peer ?? {};
  const out = ["[Interface]"];
  if (i.privateKey) out.push(`PrivateKey = ${i.privateKey}`);
  if (i.address) out.push(`Address = ${i.address}`);
  if (i.dns) out.push(`DNS = ${i.dns}`);
  if (i.mtu) out.push(`MTU = ${i.mtu}`);
  out.push("");
  out.push("[Peer]");
  if (p.publicKey) out.push(`PublicKey = ${p.publicKey}`);
  if (p.endpoint) out.push(`Endpoint = ${p.endpoint}`);
  if (p.allowedIPs) out.push(`AllowedIPs = ${p.allowedIPs}`);
  if (p.presharedKey) out.push(`PresharedKey = ${p.presharedKey}`);
  if (p.persistentKeepalive) out.push(`PersistentKeepalive = ${p.persistentKeepalive}`);
  out.push("");
  return out.join("\n");
}

/**
 * Imports .conf files: parses, validates and returns results per file.
 * Does not modify storage; the caller decides what to save.
 * @param {File[]} files
 * @returns {Promise<{file: string, profile?: object, error?: string}[]>}
 */
export async function importConfFiles(files) {
  const results = [];
  for (const file of files) {
    try {
      const text = await file.text();
      const profiles = parseWireGuardConf(text);
      const baseName = file.name.replace(/\.conf$/i, "");

      // One .conf can produce several profiles (multiple [Peer] sections).
      for (const profile of profiles) {
        // Default name: the file name (with a suffix if there are several peers).
        if (!profile.name) {
          profile.name = profiles.length > 1 ? `${baseName} (${profiles.indexOf(profile) + 1})` : baseName;
        }
        const { valid, errors } = validateProfile(profile);
        if (!valid) {
          results.push({ file: file.name, error: formatErrors(errors) });
          continue;
        }
        delete profile.id;
        results.push({ file: file.name, profile });
      }
    } catch (e) {
      results.push({ file: file.name, error: e.message });
    }
  }
  return results;
}

// --- Helpers ---

/** From "1.1.1.1, 8.8.8.8" takes the first DNS (ignores ports such as 1.1.1.1:53). */
function firstDNS(dns) {
  if (!dns) return null;
  return dns.split(",")[0].trim();
}

function toInt(v) {
  const n = Number(v);
  return Number.isInteger(n) ? n : 0;
}

function formatErrors(errors) {
  return Object.values(errors).join("; ");
}
