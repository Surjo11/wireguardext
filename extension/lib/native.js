// native.js — Communication with the native messaging host (com.wireguardext.host).
//
// Exposes a promise-based API over chrome.runtime.connectNative.
// Handles:
//   - Reconnection with exponential backoff.
//   - Tracking of commands awaiting a response.
//   - Dispatch of responses and asynchronous notifications (log, started, stopped).
//
// Every host message has {type, ...}. Expected types:
//   pong, started, stopped, status, error, log.
// "started"/"stopped" are responses to our start/stop commands.
// "log" is an asynchronous notification (it does not answer any command).

const HOST_NAME = "com.wireguardext.host";

// Internal module state.
let port = null;
let connected = false;
let reconnectTimer = null;
let reconnectAttempts = 0;
let connectionError;
// Chrome reports a missing registration through onDisconnect.
let hostMissing = false;

// List of pending callbacks: one per command in flight, in FIFO order.
// Each entry is { resolve, reject, match }. `match` decides whether a host
// response belongs to this command.
const pending = [];
// Subscribers to notifications (log, unsolicited started, etc.).
const listeners = new Set();

/** Connects (or reconnects) to the native host. */
function connect() {
  if (port || reconnectTimer) return;
  try {
    port = chrome.runtime.connectNative(HOST_NAME);
  } catch (e) {
    connectionError = new Error("Could not connect to the host: " + e.message);
    notifyError(connectionError.message);
    scheduleReconnect();
    return;
  }

  port.onMessage.addListener(onMessage);
  port.onDisconnect.addListener(onDisconnect);
  connected = true;
}

/** Handles the port disconnecting. */
function onDisconnect() {
  const reason = chrome.runtime.lastError?.message;
  port = null;
  connected = false;
  hostMissing = reason === "Specified native messaging host not found.";
  // Reject all pending commands: the host is gone.
  connectionError = new Error(reason || "Host connection closed");
  for (const entry of pending.splice(0)) {
    entry.reject(connectionError);
  }
  // Notify the subscribers.
  for (const cb of listeners) {
    try {
      cb({ type: "disconnected", message: reason });
    } catch (_) {
      /* ignore */
    }
  }
  scheduleReconnect();
}

/** Schedules a retry with exponential backoff. */
function scheduleReconnect() {
  if (reconnectTimer) return;
  const delay = Math.min(1000 * 2 ** reconnectAttempts, 30000); // max 30s
  reconnectAttempts++;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay);
}

/** Processes an incoming message from the host. */
function onMessage(msg) {
  reconnectAttempts = 0;
  hostMissing = false;
  connectionError = undefined;
  // Responses to commands: started, stopped, pong, status, pac, error.
  // Pair them with the next pending callback whose `match` applies.
  if (msg.type === "started" || msg.type === "stopped" || msg.type === "pong" || msg.type === "status" || msg.type === "pac" || msg.type === "error") {
    // Find the first pending entry that matches; if there is no specific match,
    // assume FIFO (the oldest one).
    for (let i = 0; i < pending.length; i++) {
      const entry = pending[i];
      if (entry.match(msg)) {
        pending.splice(i, 1);
        if (msg.type === "error") {
          entry.reject(new Error(msg.message || "host error"));
        } else {
          entry.resolve(msg);
        }
        return;
      }
    }
    // Error with no pending command: notify it as async.
  }

  // Asynchronous notifications (log, unsolicited started/lost, disconnected).
  for (const cb of listeners) {
    try {
      cb(msg);
    } catch (_) {
      /* ignore */
    }
  }
}

function notifyError(message) {
  for (const cb of listeners) {
    try {
      cb({ type: "error", message });
    } catch (_) {
      /* ignore */
    }
  }
}

/**
 * Sends a command to the host and returns a promise.
 * @param {object} message Message to send.
 * @param {(resp: object) => boolean} match Decides whether a response belongs to this command.
 * @param {number} timeoutMs Timeout in ms (0 = no timeout).
 * @returns {Promise<object>}
 */
function sendCommand(message, match, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (!connected || !port) {
      reject(connectionError || new Error("No connection to the native host"));
      return;
    }
    const entry = { resolve, reject, match };
    pending.push(entry);

    if (timeoutMs > 0) {
      const timer = setTimeout(() => {
        const idx = pending.indexOf(entry);
        if (idx !== -1) pending.splice(idx, 1);
        reject(new Error("Timed out waiting for the host to respond"));
      }, timeoutMs);
      // Clear the timer on resolve/reject.
      const origResolve = entry.resolve;
      const origReject = entry.reject;
      entry.resolve = (v) => { clearTimeout(timer); origResolve(v); };
      entry.reject = (e) => { clearTimeout(timer); origReject(e); };
    }

    try {
      port.postMessage(message);
    } catch (e) {
      const idx = pending.indexOf(entry);
      if (idx !== -1) pending.splice(idx, 1);
      entry.reject(new Error("Could not send message: " + e.message));
    }
  });
}

// --- Public API ---

/** Connects to the host if not already connected, without waiting for the next retry. */
export function init() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  connect();
}

/** Was the native host found to be not installed / not registered? */
export function isHostMissing() {
  return hostMissing;
}

/** ping → pong. Host healthcheck. */
export function ping() {
  return sendCommand({ command: "ping" }, (r) => r.type === "pong");
}

/**
 * Starts wireproxy with a profile.
 * @param {object} profile Complete VPN profile.
 * @param {number} socksPort 0 = the host's default port.
 * @returns {Promise<{type:'started', socksPort:number}>}
 */
export function start(profile, socksPort = 0) {
  return sendCommand(
    { command: "start", profile, socksPort },
    (r) => r.type === "started" || r.type === "error"
  );
}

/** Stops wireproxy. */
export function stop() {
  return sendCommand({ command: "stop" }, (r) => r.type === "stopped");
}

/**
 * Queries the tunnel status. `handshake` is "pending" or "done"; hosts older
 * than 1.0.0 do not send it.
 */
export function status() {
  return sendCommand({ command: "status" }, (r) => r.type === "status");
}

/**
 * Requests the URL of a PAC that answers "direct connection" while the host lives.
 * Hosts older than 1.0.0 do not have it and the promise is rejected.
 */
export function directPac() {
  return sendCommand({ command: "directPac" }, (r) => r.type === "pac" || r.type === "error");
}

/**
 * Subscribes to asynchronous notifications (log, disconnected, unsolicited error).
 * @param {(msg: object) => void} cb
 * @returns {() => void} function to unsubscribe.
 */
export function subscribe(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
