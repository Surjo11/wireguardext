// proxy.js — Browser proxy control via chrome.proxy.settings.
//
// We use "fixed_servers" with the "socks5" scheme so that DNS is resolved through
// the tunnel (avoids DNS leaks). On disconnect, we go back to "direct".

function setProxy(value) {
  return new Promise((resolve, reject) => {
    chrome.proxy.settings.set({ value, scope: "regular" }, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve();
      }
    });
  });
}

/**
 * Configures the browser proxy to route everything through a local SOCKS5.
 * @param {number} port Port where wireproxy listens for SOCKS5 (127.0.0.1).
 * @returns {Promise<void>}
 */
export function applyProxy(port) {
  return setProxy({
    mode: "fixed_servers",
    rules: {
      singleProxy: { scheme: "socks5", host: "127.0.0.1", port },
      // empty bypassList = everything goes through the proxy, including localhost
      // (wireproxy listens on 127.0.0.1; there is no risk of a loop because
      // the proxy itself is the listener, not a URL).
      bypassList: [],
    },
  });
}

/**
 * Applies a mandatory PAC: if it cannot be downloaded, Chrome lets nothing out
 * instead of falling back to a direct connection.
 * @param {string} url
 * @returns {Promise<void>}
 */
export function applyPac(url) {
  return setProxy({ mode: "pac_script", pacScript: { url, mandatory: true } });
}

/**
 * Disables the proxy: the browser goes back to a direct connection.
 * @returns {Promise<void>}
 */
export function clearProxy() {
  return setProxy({ mode: "direct" });
}

/**
 * Returns the current proxy configuration.
 * @returns {Promise<{mode: string, rules?: object}>}
 */
export function getProxy() {
  return new Promise((resolve) => {
    chrome.proxy.settings.get({}, (details) => {
      resolve(details.value ?? { mode: "system" });
    });
  });
}

/**
 * Listener for proxy errors. Useful for diagnostics.
 * @param {(details: object) => void} cb
 */
export function onProxyError(cb) {
  chrome.proxy.onProxyError.addListener(cb);
}
