// i18n.js — Fills in translated strings in the DOM.
//
// Usage:
//   1. In the HTML, mark elements with `data-i18n="key"` (textContent) or
//      `data-i18n-ph="key"` (placeholder).
//   2. When the page loads, call `applyI18n(document)`: it replaces the texts
//      with chrome.i18n.getMessage(key).
//   3. For dynamic strings in JS, use `chrome.i18n.getMessage` directly.

/**
 * Replaces the data-i18n / data-i18n-ph / data-i18n-title attributes in the tree
 * with their translations. Safe to call several times.
 * @param {ParentNode} root
 */
export function applyI18n(root) {
  for (const el of root.querySelectorAll("[data-i18n]")) {
    el.textContent = chrome.i18n.getMessage(el.dataset.i18n) || el.textContent;
  }
  for (const el of root.querySelectorAll("[data-i18n-ph]")) {
    el.placeholder = chrome.i18n.getMessage(el.dataset.i18nPh) || el.placeholder;
  }
  for (const el of root.querySelectorAll("[data-i18n-title]")) {
    el.title = chrome.i18n.getMessage(el.dataset.i18nTitle) || el.title;
  }
}

/** Shortcut with optional _PLACEHOLDER_. */
export function t(key, ...substitutions) {
  return chrome.i18n.getMessage(key, substitutions);
}
