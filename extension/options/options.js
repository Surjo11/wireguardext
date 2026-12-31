// options.js — Settings page logic: profile CRUD.
import * as storage from "../lib/storage.js";
import { validateProfile } from "../lib/validate.js";
import { importConfFiles, profileToConf } from "../lib/conf.js";
import { applyI18n, t } from "../lib/i18n.js";
import { createInvader } from "../lib/invader.js";

// Translate the static strings in the HTML.
applyI18n(document);

// --- DOM references ---
const $ = (id) => document.getElementById(id);
const profileList = $("profile-list");
const emptyHint = $("empty-hint");
const formSection = $("form-section");
const formTitle = $("form-title");
const form = $("profile-form");

// --- List rendering ---

async function renderList() {
  const [profiles, conn] = await Promise.all([storage.getProfiles(), storage.getConnection()]);
  profileList.innerHTML = "";
  emptyHint.classList.toggle("hidden", profiles.length > 0);

  for (const [i, p] of profiles.entries()) {
    const connected = conn?.phase === "connected" && conn.profileId === p.id;
    const li = document.createElement("li");
    li.className = connected ? "profile-item connected" : "profile-item";

    const top = document.createElement("div");
    top.className = "player";
    top.innerHTML = `
      <span>P${i + 1}</span>
      <span class="state">${escapeHtml(t(connected ? "status_connected" : "status_disconnected"))}</span>
    `;

    const invader = createInvader();
    invader.classList.toggle("moving", connected);

    const info = document.createElement("div");
    info.className = "info";
    info.innerHTML = `
      <div class="name">${escapeHtml(p.name)}</div>
      <div class="meta">${escapeHtml(p.peer?.endpoint ?? "")}</div>
      <div class="meta">${escapeHtml(p.interface?.address ?? "")}</div>
    `;

    const actions = document.createElement("div");
    actions.className = "actions";

    const editBtn = document.createElement("button");
    editBtn.className = "btn btn-sm";
    editBtn.textContent = t("btn_edit");
    editBtn.addEventListener("click", () => startEdit(p));

    const exportBtn = document.createElement("button");
    exportBtn.className = "btn btn-sm";
    exportBtn.textContent = t("btn_export");
    exportBtn.title = t("export_title");
    exportBtn.addEventListener("click", () => exportProfile(p));

    const delBtn = document.createElement("button");
    delBtn.className = "btn btn-sm btn-danger";
    delBtn.textContent = t("btn_delete");
    delBtn.addEventListener("click", () => removeProfile(p));

    actions.append(editBtn, exportBtn, delBtn);
    li.append(top, invader, info, actions);
    profileList.append(li);
  }
  profileList.append(createEmptySlot());
}

/** Last card of the list: a shortcut to create a profile. */
function createEmptySlot() {
  const li = document.createElement("li");
  li.className = "profile-item empty-slot";

  const label = document.createElement("div");
  label.className = "slot-label";
  label.textContent = t("arcade_empty_slot");

  const addBtn = document.createElement("button");
  addBtn.className = "btn btn-sm";
  addBtn.textContent = t("arcade_add_profile");
  addBtn.addEventListener("click", () => showForm(null));

  li.append(label, addBtn);
  return li;
}

function escapeHtml(s) {
  const div = document.createElement("div");
  div.textContent = String(s ?? "");
  return div.innerHTML;
}

// --- Form (create / edit) ---

function showForm(profile) {
  // Fill in the fields.
  $("id").value = profile?.id ?? "";
  $("name").value = profile?.name ?? "";
  $("privateKey").value = profile?.interface?.privateKey ?? "";
  $("address").value = profile?.interface?.address ?? "";
  $("dns").value = profile?.interface?.dns ?? "";
  $("mtu").value = profile?.interface?.mtu ?? "";
  $("publicKey").value = profile?.peer?.publicKey ?? "";
  $("endpoint").value = profile?.peer?.endpoint ?? "";
  $("allowedIPs").value = profile?.peer?.allowedIPs ?? "";
  $("presharedKey").value = profile?.peer?.presharedKey ?? "";
  $("persistentKeepalive").value = profile?.peer?.persistentKeepalive ?? "";

  formTitle.textContent = profile ? t("form_edit") : t("form_new");
  formSection.classList.remove("hidden");
  clearErrors();
  $("name").focus();
}

function hideForm() {
  formSection.classList.add("hidden");
  form.reset();
  clearErrors();
}

function clearErrors() {
  for (const el of form.querySelectorAll(".error")) el.textContent = "";
  for (const el of form.querySelectorAll("input.invalid")) el.classList.remove("invalid");
}

function showErrors(errors) {
  clearErrors();
  for (const [field, msg] of Object.entries(errors)) {
    const small = form.querySelector(`.error[data-for="${field}"]`);
    const input = $(field);
    if (small) small.textContent = msg;
    if (input) input.classList.add("invalid");
  }
}

function readForm() {
  return {
    id: $("id").value || undefined,
    name: $("name").value.trim(),
    interface: {
      privateKey: $("privateKey").value.trim(),
      address: $("address").value.trim(),
      dns: $("dns").value.trim(),
      mtu: $("mtu").value ? Number($("mtu").value) : 0,
    },
    peer: {
      publicKey: $("publicKey").value.trim(),
      endpoint: $("endpoint").value.trim(),
      allowedIPs: $("allowedIPs").value.trim(),
      presharedKey: $("presharedKey").value.trim(),
      persistentKeepalive: $("persistentKeepalive").value ? Number($("persistentKeepalive").value) : 0,
    },
  };
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = readForm();

  const { valid, errors } = validateProfile(data);
  if (!valid) {
    showErrors(errors);
    return;
  }

  if (data.id) {
    await storage.updateProfile(data);
  } else {
    delete data.id;
    await storage.addProfile(data);
  }
  hideForm();
  await renderList();
});

$("btn-cancel").addEventListener("click", hideForm);
$("btn-new").addEventListener("click", () => showForm(null));

function startEdit(profile) {
  showForm(profile);
}

async function removeProfile(profile) {
  if (!confirm(t("confirm_delete", profile.name))) return;
  await storage.deleteProfile(profile.id);
  await renderList();
}

// --- Import .conf ---

$("btn-import").addEventListener("click", () => $("import-file").click());

$("import-file").addEventListener("change", async (e) => {
  const files = [...e.target.files];
  if (files.length === 0) return;
  await doImport(files);
  e.target.value = ""; // allows re-importing the same file
});

/** Supports drag & drop onto the profile list. */
const listEl = $("profile-list");
listEl.addEventListener("dragover", (e) => {
  e.preventDefault();
  listEl.classList.add("drag");
});
listEl.addEventListener("dragleave", () => listEl.classList.remove("drag"));
listEl.addEventListener("drop", async (e) => {
  e.preventDefault();
  listEl.classList.remove("drag");
  const files = [...e.dataTransfer.files].filter((f) => /\.conf$/i.test(f.name));
  if (files.length === 0) return;
  await doImport(files);
});

async function doImport(files) {
  const results = await importConfFiles(files);
  let ok = 0;
  const failed = [];
  for (const r of results) {
    if (r.profile) {
      await storage.addProfile(r.profile);
      ok++;
    } else {
      failed.push(`${r.file}: ${r.error}`);
    }
  }
  await renderList();
  if (failed.length > 0) {
    alert(t("import_summary", String(ok), String(failed.length), failed.join("\n")));
  }
}

// --- Export .conf ---

function exportProfile(profile) {
  const conf = profileToConf(profile);
  const blob = new Blob([conf], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = sanitizeFilename(profile.name || t("fallback_profile")) + ".conf";
  a.click();
  URL.revokeObjectURL(url);
}

function sanitizeFilename(name) {
  return name.replace(/[^\w\-]+/g, "_").replace(/^_+|_+$/g, "") || t("fallback_profile");
}

// --- Init ---
renderList();
storage.onConnectionChanged(renderList);
