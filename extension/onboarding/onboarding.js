// onboarding.js — Help page for installing the native host component.
//
// The host is self-installing (`wireguardext-host install`) and the extension
// ID is fixed (public "key" in the manifest), so the user only needs to run one
// command for their OS. The page shows that command with a copy button, and a
// button to check the connection.

import { applyI18n, t } from "../lib/i18n.js";

applyI18n(document);

// --- Links ---
const SITE_URL = "https://raw.githubusercontent.com/Surjo11/wireguardext/main/docs";
const RELEASES_URL = "https://github.com/Surjo11/wireguardext/releases/latest";
document.getElementById("releases-link").href = RELEASES_URL;

// --- Install command for the detected OS ---
// navigator.platform is deprecated but still available; userAgentData is the
// modern alternative. We try both for robustness.
function detectOS() {
  if (navigator.userAgentData?.platform) {
    return navigator.userAgentData.platform.toLowerCase();
  }
  return (navigator.platform || "").toLowerCase();
}

const os = detectOS();
const isWindows = os.includes("win");

const installCmd = isWindows
  ? `irm ${SITE_URL}/install.ps1 | iex`
  : `curl -fsSL ${SITE_URL}/install.sh | bash`;
document.getElementById("install-cmd").textContent = installCmd;

// --- Copy button ---
const btnCopy = document.getElementById("btn-copy");
btnCopy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(installCmd);
  } catch (_) {
    // Fallback for contexts where the Clipboard API is not available.
    const ta = document.createElement("textarea");
    ta.value = installCmd;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  btnCopy.textContent = t("onboarding_copied");
  setTimeout(() => {
    btnCopy.textContent = t("onboarding_copy_btn");
  }, 2000);
});

// --- Check button ---
const btnCheck = document.getElementById("btn-check");
const statusMsg = document.getElementById("status-msg");

function sendCommand(command) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ command }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else if (!response?.ok) {
        reject(new Error(response?.error ?? "error"));
      } else {
        resolve(response.data);
      }
    });
  });
}

btnCheck.addEventListener("click", async () => {
  statusMsg.className = "status checking";
  statusMsg.textContent = t("onboarding_status_checking");
  try {
    const status = await sendCommand("checkHost");
    if (status.hostMissing) {
      statusMsg.className = "status missing";
      statusMsg.textContent = t("onboarding_status_missing");
    } else {
      statusMsg.className = "status ok";
      statusMsg.textContent = t("onboarding_status_ok");
    }
  } catch (e) {
    statusMsg.className = "status missing";
    statusMsg.textContent = t("error_no_host", e.message);
  }
});
