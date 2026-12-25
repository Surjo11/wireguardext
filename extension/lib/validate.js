// validate.js — Validation of the fields of a WireGuard profile.
//
// WireGuard keys are standard base64 of 32 bytes (44 chars with padding).
// Returns an object {valid: bool, errors: {field: message}}.

/** Checks that a string is base64 of 32 bytes (a valid WireGuard key). */
export function isValidKey(key) {
  if (typeof key !== "string") return false;
  const trimmed = key.trim();
  // standard base64 of 32 bytes = 44 characters ending in '='
  if (!/^[A-Za-z0-9+/]{43}=$/.test(trimmed)) return false;
  return true;
}

/** Validates a "host:port" endpoint (host = IP or domain, port 1-65535). */
export function isValidEndpoint(endpoint) {
  if (typeof endpoint !== "string") return false;
  const trimmed = endpoint.trim();
  // Accepts [ipv6]:port, ipv4:port or domain:port
  const m = trimmed.match(/^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/);
  if (!m) return false;
  const port = Number(m[3]);
  return port >= 1 && port <= 65535;
}

/** Validates an "ip/prefix" CIDR mask. */
export function isValidCIDR(cidr) {
  if (typeof cidr !== "string") return false;
  const trimmed = cidr.trim();
  const slash = trimmed.lastIndexOf("/");
  if (slash === -1) return false;
  const ip = trimmed.slice(0, slash);
  const prefixText = trimmed.slice(slash + 1);
  if (!/^\d+$/.test(prefixText)) return false;
  const prefix = Number(prefixText);
  if (!Number.isInteger(prefix)) return false;
  // IPv4: prefix 0-32, IPv6: 0-128
  if (ip.includes(":")) {
    return isValidIPv6(ip) && prefix >= 0 && prefix <= 128;
  }
  return isValidIPv4(ip) && prefix >= 0 && prefix <= 32;
}

function isValidIPv6(ip) {
  if (!/^[0-9a-fA-F:.]+$/.test(ip) || !ip.includes(":")) return false;
  try {
    new URL(`http://[${ip}]/`);
    return true;
  } catch (_) {
    return false;
  }
}

function isValidIPv4(ip) {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    const n = Number(p);
    return Number.isInteger(n) && n >= 0 && n <= 255 && String(n) === p;
  });
}

/**
 * Validates a complete profile.
 * @param {object} profile
 * @returns {{valid: boolean, errors: Record<string, string>}}
 */
export function validateProfile(profile) {
  const errors = {};
  if (!profile) {
    return { valid: false, errors: { _: "Empty profile" } };
  }

  if (!profile.name || !profile.name.trim()) {
    errors.name = "Name is required";
  }

  // Interface
  const iface = profile.interface ?? {};
  if (!isValidKey(iface.privateKey)) {
    errors.privateKey = "Invalid private key (must be base64 of 32 bytes)";
  }
  if (typeof iface.address !== "string" || !iface.address.split(",").every(isValidCIDR)) {
    errors.address = "Invalid Address (e.g. 10.0.0.2/32, fd00::2/128)";
  }
  if (iface.dns && iface.dns.trim() !== "") {
    const dnsHost = iface.dns.trim();
    if (!isValidIPv4(dnsHost) && !isValidIPv6(dnsHost)) {
      errors.dns = "Invalid DNS (must be an IP)";
    }
  }
  if (iface.mtu && (iface.mtu < 576 || iface.mtu > 65535)) {
    errors.mtu = "MTU must be between 576 and 65535";
  }

  // Peer
  const peer = profile.peer ?? {};
  if (!isValidKey(peer.publicKey)) {
    errors.publicKey = "Invalid public key (must be base64 of 32 bytes)";
  }
  if (!isValidEndpoint(peer.endpoint)) {
    errors.endpoint = "Invalid Endpoint (host:port format)";
  }
  if (peer.allowedIPs && peer.allowedIPs.trim() !== "" && !peer.allowedIPs.split(",").every(isValidCIDR)) {
    errors.allowedIPs = "Invalid AllowedIPs (e.g. 0.0.0.0/0, ::/0)";
  }
  if (peer.presharedKey && peer.presharedKey.trim() !== "" && !isValidKey(peer.presharedKey)) {
    errors.presharedKey = "Invalid PresharedKey (base64 of 32 bytes)";
  }
  if (peer.persistentKeepalive && (peer.persistentKeepalive < 0 || peer.persistentKeepalive > 65535)) {
    errors.persistentKeepalive = "Keepalive must be between 0 and 65535";
  }

  return { valid: Object.keys(errors).length === 0, errors };
}
