const platformConfirmStylesheetId = "platform-confirm-dialog-styles";
const confirmIdentityResolvers = new WeakMap();
let activeConfirmDialog = null;

export function configurePlatformConfirmIdentity(win, getIdentity) {
  if (win && typeof getIdentity === "function") confirmIdentityResolvers.set(win, getIdentity);
}

function escapeHtml(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeTone(tone = "default") {
  return tone === "danger" || tone === "warning" ? tone : "default";
}

function normalizeConfirmConfig(input = {}, options = {}) {
  const source = typeof input === "string" ? { message: input, ...options } : { ...input, ...options };
  const tone = normalizeTone(source.tone);
  const checkboxLabel = String(source.checkbox?.label || "").trim();
  return {
    cancelLabel: source.cancelLabel || "Cancel",
    checkbox: checkboxLabel && typeof source.checkbox.onConfirm === "function" ? {
      label: checkboxLabel,
      description: String(source.checkbox.description || "").trim(),
      onConfirm: source.checkbox.onConfirm,
    } : null,
    confirmLabel: source.confirmLabel || (tone === "danger" ? "Delete" : "Confirm"),
    eyebrow: source.eyebrow || "Confirmation",
    logoInitials: String(source.logoInitials || "").trim(),
    logoLabel: String(source.logoLabel || "").trim(),
    logoUrl: String(source.logoUrl || "").trim(),
    message: source.message || "This action cannot be undone.",
    parentDialog: source.parentDialog,
    signal: source.signal,
    title: source.title || "Are you sure?",
    tone,
    win: source.win || options.win || globalThis.window || globalThis,
  };
}

function ensurePlatformConfirmDialogStyles(win = globalThis.window || globalThis) {
  const doc = win?.document || globalThis.document;
  if (!doc?.head || doc.getElementById(platformConfirmStylesheetId)) return;
  const link = doc.createElement("link");
  link.id = platformConfirmStylesheetId;
  link.rel = "stylesheet";
  const stylesheet = new URL("./platform-confirm-dialog.css", import.meta.url);
  stylesheet.searchParams.set("v", win?.__assetVersion || Date.now());
  link.href = stylesheet.href;
  doc.head.appendChild(link);
}

function fallbackConfirm(config) {
  if (typeof config.win?.confirm === "function") {
    return Promise.resolve(Boolean(config.win.confirm(config.message)));
  }
  return Promise.resolve(false);
}

function messageMarkup(message = "") {
  return String(message || "")
    .split(/\n{1,}/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
}

function focusableElements(dialog) {
  return Array.from(
    dialog?.querySelectorAll?.(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    ) || []
  ).filter((element) => !element.disabled && element.getAttribute("aria-hidden") !== "true");
}

function resolveConfirmIdentity(config) {
  let identity;
  try {
    identity = confirmIdentityResolvers.get(config.win)?.();
  } catch {
    // An unavailable club identity should not block the confirmation.
  }
  const initials = String(config.logoInitials || identity?.logoInitials || "FS")
    .trim()
    .slice(0, 4)
    .toUpperCase() || "FS";
  return {
    initials,
    label: config.logoLabel || identity?.logoLabel || "Club logo",
    logoUrl: config.logoUrl || identity?.logoUrl || "",
  };
}

function createConfirmIdentityMarkup(identity) {
  const hasLogo = Boolean(identity.logoUrl);
  return `
    <span
      class="platform-confirm-mark ${hasLogo ? "has-logo" : "is-fallback"}"
      data-platform-confirm-club-mark
      title="${escapeHtml(identity.label)}"
    >
      ${hasLogo ? `<img class="platform-confirm-logo" data-platform-confirm-logo src="${escapeHtml(identity.logoUrl)}" alt="" />` : ""}
      <strong class="platform-confirm-mark-fallback" data-platform-confirm-logo-fallback ${hasLogo ? "hidden" : ""}>
        ${escapeHtml(identity.initials)}
      </strong>
    </span>
  `;
}

function bindConfirmIdentityFallback(layer) {
  const logo = layer?.querySelector?.("[data-platform-confirm-logo]");
  if (!logo) return;
  logo.addEventListener("error", () => {
    const mark = layer.querySelector("[data-platform-confirm-club-mark]");
    const fallback = layer.querySelector("[data-platform-confirm-logo-fallback]");
    logo.hidden = true;
    mark?.classList?.remove("has-logo");
    mark?.classList?.add("is-fallback");
    if (fallback) fallback.hidden = false;
  }, { once: true });
}

function createConfirmCheckboxMarkup(checkbox, id) {
  if (!checkbox) return "";
  return `
    <label class="platform-confirm-checkbox">
      <input type="checkbox" data-platform-confirm-checkbox aria-labelledby="${id}-label"${checkbox.description ? ` aria-describedby="${id}-description"` : ""} />
      <span class="platform-confirm-checkbox-copy">
        <span id="${id}-label">${escapeHtml(checkbox.label)}</span>
        ${checkbox.description ? `<small id="${id}-description">${escapeHtml(checkbox.description)}</small>` : ""}
      </span>
    </label>
  `;
}

function createConfirmMarkup(config, ids, identity) {
  return `
    <article
      class="platform-confirm-dialog"
      role="${config.tone === "danger" ? "alertdialog" : "dialog"}"
      aria-modal="true"
      aria-labelledby="${ids.title}"
      aria-describedby="${ids.message}"
      data-platform-confirm-tone="${escapeHtml(config.tone)}"
      tabindex="-1"
    >
      <button class="platform-confirm-close" type="button" data-platform-confirm-cancel aria-label="Close confirmation">
        <span aria-hidden="true">×</span>
      </button>
      <div class="platform-confirm-identity" aria-hidden="true">
        ${createConfirmIdentityMarkup(identity)}
      </div>
      <div class="platform-confirm-copy">
        <span class="platform-confirm-eyebrow">${escapeHtml(config.eyebrow)}</span>
        <h2 id="${ids.title}">${escapeHtml(config.title)}</h2>
        <div id="${ids.message}" class="platform-confirm-message">
          ${messageMarkup(config.message)}
        </div>
        ${createConfirmCheckboxMarkup(config.checkbox, ids.checkbox)}
      </div>
      <div class="platform-confirm-actions">
        <button class="platform-confirm-button is-secondary" type="button" data-platform-confirm-cancel>
          ${escapeHtml(config.cancelLabel)}
        </button>
        <button class="platform-confirm-button is-primary" type="button" data-platform-confirm-ok>
          ${escapeHtml(config.confirmLabel)}
        </button>
      </div>
    </article>
  `;
}

export function confirmPlatformAction(input = {}, options = {}) {
  const config = normalizeConfirmConfig(input, options);
  if (config.signal?.aborted) return Promise.resolve(false);
  const doc = config.win?.document || globalThis.document;
  if (!doc?.body) return fallbackConfirm(config);
  ensurePlatformConfirmDialogStyles(config.win);

  if (activeConfirmDialog?.close) {
    activeConfirmDialog.close(false);
  }

  const previousFocus = doc.activeElement;
  const parentDialog = config.parentDialog?.open ? config.parentDialog : null;
  const uid = `platform-confirm-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const layer = doc.createElement(parentDialog ? "dialog" : "section");
  if (parentDialog) layer.setAttribute("role", "presentation");
  layer.className = "platform-confirm-layer";
  layer.dataset.platformConfirmLayer = "true";
  layer.innerHTML = createConfirmMarkup(config, {
    title: `${uid}-title`,
    message: `${uid}-message`,
    checkbox: `${uid}-checkbox`,
  }, resolveConfirmIdentity(config));
  bindConfirmIdentityFallback(layer);

  return new Promise((resolve) => {
    const dialog = layer.querySelector(".platform-confirm-dialog");
    let settled = false;

    const close = (confirmed) => {
      if (settled) return;
      settled = true;
      activeConfirmDialog = null;
      parentDialog?.removeEventListener("close", cancelConfirmation);
      config.signal?.removeEventListener("abort", cancelConfirmation);
      if (parentDialog) layer.close();
      layer.classList.remove("is-open");
      config.win?.setTimeout?.(() => layer.remove(), 140);
      if (previousFocus && typeof previousFocus.focus === "function") {
        config.win?.setTimeout?.(() => {
          if (!activeConfirmDialog && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
        }, 0);
      }
      resolve(Boolean(confirmed));
      if (confirmed && config.checkbox) {
        config.checkbox.onConfirm(Boolean(layer.querySelector("[data-platform-confirm-checkbox]")?.checked));
      }
    };

    const cancelConfirmation = () => close(false);
    parentDialog?.addEventListener("close", cancelConfirmation, { once: true });
    config.signal?.addEventListener("abort", cancelConfirmation, { once: true });
    if (parentDialog) {
      layer.addEventListener("cancel", (event) => {
        event.preventDefault();
        close(false);
      });
    }
    activeConfirmDialog = { close };

    layer.addEventListener("click", (event) => {
      if (event.target === layer || event.target.closest?.("[data-platform-confirm-cancel]")) {
        close(false);
        return;
      }
      if (event.target.closest?.("[data-platform-confirm-ok]")) {
        close(true);
      }
    });

    layer.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        close(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = focusableElements(dialog);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && doc.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && doc.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    doc.body.appendChild(layer);
    if (parentDialog) layer.showModal();
    config.win?.requestAnimationFrame?.(() => {
      if (!settled) layer.classList.add("is-open");
    });
    const primary = layer.querySelector("[data-platform-confirm-ok]");
    (primary || dialog)?.focus?.({ preventScroll: true });
  });
}
