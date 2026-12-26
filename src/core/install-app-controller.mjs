export const platformInstallAppPreferenceStorageKey = "footballscience-install-app-prefs-v1";
export const platformInstallAppReminderDelayMs = 7 * 24 * 60 * 60 * 1000;

const installedDisplayModes = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"];
const installActionLabels = Object.freeze({
  prompt: "Install app",
  guide: "Show guide",
  installed: "Installed",
  unavailable: "Open in Safari",
});

function escapeHtml(value = "") {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function safeJsonParse(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function readInstallAppPreferences(storage) {
  if (!storage?.getItem) return {};
  return safeJsonParse(storage.getItem(platformInstallAppPreferenceStorageKey) || "{}", {});
}

export function writeInstallAppPreferences(storage, preferences = {}) {
  if (!storage?.setItem) return preferences;
  const nextPreferences = {
    remindedAt: "",
    remindAfter: 0,
    dismissedAt: "",
    installedAt: "",
    ...preferences,
  };
  try {
    storage.setItem(platformInstallAppPreferenceStorageKey, JSON.stringify(nextPreferences));
  } catch {
  }
  return nextPreferences;
}

export function detectInstallAppEnvironment(win = globalThis) {
  const nav = win.navigator || {};
  const userAgent = String(nav.userAgent || "");
  const platform = String(nav.platform || "");
  const maxTouchPoints = Number(nav.maxTouchPoints || 0);
  const isIpadLikeMac = platform === "MacIntel" && maxTouchPoints > 1;
  const isIos = /iPad|iPhone|iPod/i.test(userAgent) || isIpadLikeMac;
  const isMac = /Mac/i.test(platform) && !isIos;
  const isAndroid = /Android/i.test(userAgent);
  const isEdge = /Edg\//i.test(userAgent);
  const isChrome = /Chrome|Chromium|CriOS/i.test(userAgent) && !/OPR|Opera/i.test(userAgent);
  const isFirefox = /Firefox|FxiOS/i.test(userAgent);
  const isSafari = /Safari/i.test(userAgent) && !/Chrome|Chromium|CriOS|Edg|OPR|Opera|Firefox|FxiOS/i.test(userAgent);
  const standaloneFromMedia = installedDisplayModes.some((mode) => {
    try {
      return Boolean(win.matchMedia?.(`(display-mode: ${mode})`)?.matches);
    } catch {
      return false;
    }
  });
  return {
    isAndroid,
    isChrome,
    isChromiumLike: isChrome || isEdge,
    isEdge,
    isFirefox,
    isIos,
    isMac,
    isSafari,
    isStandalone: Boolean(standaloneFromMedia || nav.standalone),
    maxTouchPoints,
    platform,
    userAgent,
  };
}

export function getInstallAppCapability(options = {}) {
  const {
    deferredPrompt = null,
    environment = detectInstallAppEnvironment(options.win),
    preferences = {},
    now = Date.now(),
  } = options;
  if (environment.isStandalone || preferences.installedAt) {
    return {
      action: "installed",
      actionLabel: installActionLabels.installed,
      body: "Football Science already opens as an app on this device.",
      canPrompt: false,
      guideSteps: [],
      isInstalled: true,
      status: "installed",
      title: "App installed",
    };
  }
  if (preferences.dismissedAt) {
    return {
      action: "dismissed",
      actionLabel: "",
      body: "Install suggestion hidden for this device.",
      canPrompt: false,
      guideSteps: [],
      isDismissed: true,
      status: "dismissed",
      title: "Hidden",
    };
  }
  if (Number(preferences.remindAfter || 0) > now) {
    return {
      action: "remind-later",
      actionLabel: "",
      body: "Install suggestion will return later on this device.",
      canPrompt: false,
      guideSteps: [],
      isSnoozed: true,
      status: "snoozed",
      title: "Reminder paused",
    };
  }
  if (deferredPrompt) {
    return {
      action: "prompt",
      actionLabel: installActionLabels.prompt,
      body: "Install Football Science as a focused app window for this device.",
      canPrompt: true,
      guideSteps: [],
      status: "ready",
      title: "Install Football Science",
    };
  }
  if (environment.isIos) {
    return {
      action: "guide",
      actionLabel: installActionLabels.guide,
      body: environment.isSafari
        ? "Use Safari to put Football Science on your Home Screen."
        : "Open footballscience.xyz in Safari first.",
      canPrompt: false,
      guideSteps: [
        "Open Share in Safari.",
        "Select Add to Home Screen.",
        "If Open as Web App is available, turn it on.",
        "Tap Add.",
      ],
      status: environment.isSafari ? "guide-ios" : "open-safari",
      title: "Add to Home Screen",
    };
  }
  if (environment.isMac && environment.isSafari) {
    return {
      action: "guide",
      actionLabel: installActionLabels.guide,
      body: "Open Football Science from the Dock on your Mac.",
      canPrompt: false,
      guideSteps: ["In Safari, open File or Share.", "Select Add to Dock.", "Click Add."],
      status: "guide-mac-safari",
      title: "Add to Dock",
    };
  }
  if (environment.isChromiumLike) {
    return {
      action: "waiting",
      actionLabel: "",
      body: "Your browser will show the install action when Football Science is eligible on this device.",
      canPrompt: false,
      guideSteps: ["Use the browser install icon near the address bar when it appears."],
      status: "waiting",
      title: "Install from browser",
    };
  }
  return {
    action: "unsupported",
    actionLabel: "",
    body: "Install support depends on this browser. Use Chrome, Edge, or Safari for the best app experience.",
    canPrompt: false,
    guideSteps: [],
    status: "unsupported",
    title: "Install support limited",
  };
}

function renderInstallAppLoginEntry(capability) {
  const nativeInstall = capability.action === "prompt";
  if (!nativeInstall && capability.action !== "guide") return "";
  const instruction = nativeInstall ? "Install app" : capability.title || "How to install";
  return `
    <button type="button" class="platform-install-login-action"
      data-install-app-action="${nativeInstall ? "install" : "guide"}"${nativeInstall ? "" : ' aria-haspopup="dialog"'}>
      <img src="/assets/pwa/icon-192.png" alt="" width="32" height="32">
      <span class="platform-install-login-copy">
        <strong>Football Science app</strong>
        <span>${escapeHtml(instruction)}</span>
      </span>
      <span class="platform-install-login-arrow" aria-hidden="true"></span>
    </button>
  `;
}

function renderSettingsInstallEntry(capability) {
  const { isInstalled, action, status } = capability;
  const glyph = isInstalled ? "m5 12 4 4L19 6" : "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5";
  const subtitle = isInstalled ? "Football Science is installed on this device"
    : action === "prompt" ? "Open Football Science in its own window"
    : action === "guide" ? capability.title
    : action === "waiting" ? "How to install from your browser"
    : "Check browser support";
  const content = `
    <span class="settings-glyph"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyph}"/></svg></span>
    <span><strong>${isInstalled ? "App installed" : "Install app"}</strong>
      <span class="settings-detail">${escapeHtml(subtitle)}</span></span>`;
  if (isInstalled) return `<div class="settings-link" role="status" data-install-app-status="installed">${content}</div>`;
  return `<button type="button" class="settings-link" data-install-app-status="${escapeHtml(status)}"
    data-install-app-action="${action === "prompt" ? "install" : "guide"}" aria-haspopup="dialog">
    ${content}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
  </button>`;
}

export function renderInstallAppSurfaceContent(surface = "settings", capability = {}) {
  if (surface === "login") return renderInstallAppLoginEntry(capability);
  if (surface === "settings") return renderSettingsInstallEntry(capability);
  const status = capability.status || "waiting";
  const isAdmin = surface === "admin";
  const isPrompt = surface === "prompt";
  const title = escapeHtml(capability.title || "Install Football Science");
  const body = escapeHtml(capability.body || "Install Football Science on this device.");
  const actionLabel = escapeHtml(capability.actionLabel || installActionLabels.guide);
  const shouldShowPrimary = ["prompt", "guide"].includes(capability.action);
  const action = capability.action === "prompt" ? "install" : "guide";
  const steps = Array.isArray(capability.guideSteps) ? capability.guideSteps : [];
  const stepMarkup = steps.length
    ? `<ol class="platform-install-steps">${steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>`
    : "";
  const detailMarkup = isAdmin || isPrompt ? `${stepMarkup}<p>${body}</p>` : `<p>${body}</p>`;
  const controls = capability.isInstalled
    ? `<span class="platform-install-chip is-installed">Installed</span>`
    : shouldShowPrimary
      ? `<button type="button" class="platform-install-primary" data-install-app-action="${action}">${actionLabel}</button>`
      : `<span class="platform-install-chip">${escapeHtml(capability.status || "Info")}</span>`;
  const reminderControls = !capability.isInstalled && !capability.isDismissed && !isAdmin
    ? `
      <button type="button" class="platform-install-muted" data-install-app-action="later">Remind later</button>
      <button type="button" class="platform-install-muted" data-install-app-action="dismiss">Don't show again</button>
    `
    : "";

  return `
    <div class="platform-install-card is-${escapeHtml(surface)}" data-install-app-status="${escapeHtml(status)}">
      <div class="platform-install-icon" aria-hidden="true"></div>
      <div class="platform-install-copy">
        <strong>${title}</strong>
        ${detailMarkup}
      </div>
      <div class="platform-install-actions">
        ${controls}
        ${reminderControls}
      </div>
    </div>
  `;
}

export function renderPlatformInstallAppAdminPanel() {
  return `
    <article class="admin-card platform-install-admin-panel" data-install-app-surface="admin">
      ${renderInstallAppSurfaceContent("admin", getInstallAppCapability())}
    </article>
  `;
}

export function renderInstallAppGuideModal(capability = {}) {
  const steps = Array.isArray(capability.guideSteps) ? capability.guideSteps : [];
  return `
    <div class="platform-install-modal-backdrop" data-install-app-action="close-guide" role="presentation">
      <article class="platform-install-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(capability.title || "Install Football Science")}">
        <header>
          <h2>${escapeHtml(capability.title || "Install Football Science")}</h2>
          <button type="button" data-install-app-action="close-guide" aria-label="Close install guide">Close</button>
        </header>
        ${capability.body ? `<p>${escapeHtml(capability.body)}</p>` : ""}
        <ol class="platform-install-modal-steps">${steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>
      </article>
    </div>
  `;
}

export function createInstallAppController(options = {}) {
  const {
    documentRef = globalThis.document,
    storage = globalThis.localStorage,
    ui = {},
    win = globalThis,
  } = options;
  let deferredPrompt = null;
  let guideOpen = false;
  let guideReturnFocus = null;
  let renderedGuideHtml = "";
  let renderQueued = false;
  let mutationObserver = null;
  const renderedSurfaceHtml = new WeakMap();

  function getPreferences() {
    return readInstallAppPreferences(storage);
  }

  function setPreferences(nextPreferences) {
    return writeInstallAppPreferences(storage, { ...getPreferences(), ...nextPreferences });
  }

  function getCapability() {
    return getInstallAppCapability({
      deferredPrompt,
      environment: detectInstallAppEnvironment(win),
      preferences: getPreferences(),
      now: Date.now(),
      win,
    });
  }

  function shouldShowSurface(surface, capability) {
    if (surface === "admin" || surface === "settings") return true;
    if (surface === "login") return ["prompt", "guide"].includes(capability.action);
    return surface === "prompt" && !guideOpen && !ui.hubShell?.hidden && ["prompt", "guide"].includes(capability.action);
  }

  function renderSurface(surfaceElement, capability, settings) {
    if (!surfaceElement) return;
    const surface = surfaceElement.dataset.installAppSurface;
    const visible = !(settings && surface === "prompt") && shouldShowSurface(surface, capability);
    if (surfaceElement.hidden === visible) {
      surfaceElement.hidden = !visible;
    }
    if (!visible) {
      if (surfaceElement.firstChild) surfaceElement.innerHTML = "";
      renderedSurfaceHtml.delete(surfaceElement);
      return;
    }
    const html = renderInstallAppSurfaceContent(surface, capability);
    if (renderedSurfaceHtml.get(surfaceElement) !== html) {
      surfaceElement.innerHTML = html;
      renderedSurfaceHtml.set(surfaceElement, html);
    }
  }

  function render() {
    renderQueued = false;
    if (!documentRef?.querySelectorAll) return;
    const capability = getCapability();
    // Reminder preferences only affect suggestions. Settings is a manual entry point.
    const surfaces = Array.from(documentRef.querySelectorAll("[data-install-app-surface]"));
    const settings = surfaces.find(element => element.dataset.installAppSurface === "settings");
    const manual = (capability.isDismissed || capability.isSnoozed) && (guideOpen || settings)
      ? getInstallAppCapability({ deferredPrompt, win }) : capability;
    for (const element of surfaces) {
      renderSurface(element, element === settings ? manual : capability, settings);
    }
    const guideHost = ui.platformInstallGuideHost || documentRef.getElementById?.("platformInstallGuideHost");
    const guideHtml = guideOpen ? renderInstallAppGuideModal(manual) : "";
    if (!guideHost || renderedGuideHtml === guideHtml) return;
    guideHost.innerHTML = guideHtml;
    renderedGuideHtml = guideHtml;
    if (guideOpen) {
      guideHost.querySelector("button")?.focus();
    } else {
      if (guideReturnFocus?.isConnected) guideReturnFocus.focus();
      else if (guideReturnFocus) documentRef.querySelector("#loginScreen:not([hidden]) #loginUsername")?.focus();
      guideReturnFocus = null;
    }
  }

  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    win.setTimeout?.(render, 0);
  }

  function rememberLater() {
    const now = Date.now();
    setPreferences({ remindedAt: new Date(now).toISOString(), remindAfter: now + platformInstallAppReminderDelayMs });
    guideOpen = false;
    queueRender();
  }

  function dismiss() {
    setPreferences({ dismissedAt: new Date().toISOString(), remindAfter: 0 });
    guideOpen = false;
    queueRender();
  }

  function showGuide(trigger = documentRef.activeElement) {
    guideReturnFocus = trigger;
    guideOpen = true;
    queueRender();
  }

  async function requestInstall(trigger) {
    const promptEvent = deferredPrompt;
    if (!promptEvent?.prompt) {
      showGuide(trigger);
      return;
    }
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === "accepted") {
        setPreferences({ installedAt: new Date().toISOString(), dismissedAt: "", remindAfter: 0 });
      }
    } catch {
      showGuide(trigger);
    } finally {
      deferredPrompt = null;
      queueRender();
    }
  }

  function handleClick(event) {
    const trigger = event?.target?.closest?.("[data-install-app-action]");
    if (!trigger) return;
    const action = trigger.dataset.installAppAction;
    if (action === "close-guide" && trigger.classList?.contains("platform-install-modal-backdrop") && event.target !== trigger) {
      return;
    }
    if (action === "install") {
      event.preventDefault?.();
      requestInstall(trigger);
    } else if (action === "guide") {
      event.preventDefault?.();
      showGuide(trigger);
    } else if (action === "later") {
      event.preventDefault?.();
      rememberLater();
    } else if (action === "dismiss") {
      event.preventDefault?.();
      dismiss();
    } else if (action === "close-guide") {
      event.preventDefault?.();
      guideOpen = false;
      queueRender();
    }
  }

  function handleGuideKeyDown(event) {
    if (!guideOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      guideOpen = false;
      queueRender();
    } else if (event.key === "Tab") {
      // The close button is the guide's only interactive element.
      event.preventDefault();
      event.stopPropagation();
      documentRef.querySelector(".platform-install-modal button")?.focus();
    }
  }

  function initialize() {
    if (!documentRef?.addEventListener || !win?.addEventListener) return { refresh: render };
    win.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault?.();
      deferredPrompt = event;
      queueRender();
    });
    win.addEventListener("appinstalled", () => {
      deferredPrompt = null;
      guideOpen = false;
      setPreferences({ installedAt: new Date().toISOString(), dismissedAt: "", remindAfter: 0 });
      queueRender();
    });
    win.addEventListener("platform:user-change", queueRender);
    documentRef.addEventListener("click", handleClick);
    documentRef.addEventListener("keydown", handleGuideKeyDown, true);
    const MutationObserverConstructor = win.MutationObserver || globalThis.MutationObserver;
    if (typeof MutationObserverConstructor === "function" && documentRef.body) {
      mutationObserver = new MutationObserverConstructor(queueRender);
      [ui.hubShell, ui.adminWorkspace, ui.platformInstallPromptHost, ui.platformInstallLoginSurface]
        .filter(Boolean)
        .forEach((element) => mutationObserver.observe(element, { attributes: true, childList: true, subtree: true }));
    }
    render();
    return { refresh: render, disconnect: () => mutationObserver?.disconnect?.() };
  }

  return {
    dismiss,
    getCapability,
    initialize,
    rememberLater,
    render,
    requestInstall,
  };
}
