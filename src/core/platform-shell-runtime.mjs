const platformThemeModeStorageKey = "football-platform-theme-mode-v1";
const platformThemeModeDefault = "light";
const platformThemeModeSupported = new Set(["auto", "light", "dark"]);
const platformDarkThemeStartHour = 19;
const platformDarkThemeEndHour = 6;
const platformThemeRefreshIntervalMs = 60 * 1000;

export function createPlatformShellRuntime(deps = {}) {
  const {
    documentRef = globalThis.document,
    getUi = () => ({}),
    platformModuleLoader = null,
    queueWorkspaceModulePreload = () => {},
    win = globalThis,
  } = deps;
  const themeSelectable = documentRef?.documentElement?.dataset?.platformThemePolicy === "selectable";
  let platformThemeRefreshTimer = null;
  let platformThemeMediaQuery = null;
  let platformThemeMediaQueryListener = null;

  function queuePlatformIdleTask(callback, timeout = 300) {
    if (typeof callback !== "function") return;
    if (typeof win.requestIdleCallback === "function") {
      win.requestIdleCallback(callback, { timeout });
      return;
    }
    win.setTimeout(callback, Math.min(timeout, 120));
  }

  async function ensureDashboardChatStylesheet() {
    if (!platformModuleLoader?.loadStylesheet) {
      return null;
    }
    await platformModuleLoader.loadStylesheet("dashboard-chat", "dashboard-chat.css", {
      id: "dashboardChatStylesheet",
    });
    await platformModuleLoader.loadStylesheet("dashboard-chat-message", "dashboard-chat-message.css", {
      id: "dashboardChatMessageStylesheet",
    });
    return platformModuleLoader.loadStylesheet("dashboard-chat-experience", "dashboard-chat-experience.css", {
      id: "dashboardChatExperienceStylesheet",
    });
  }

  function queueDashboardChatStylesheetLoad() {
    queuePlatformIdleTask(() => {
      ensureDashboardChatStylesheet().catch(() => {});
    }, 220);
  }

  let waitingForInteraction = false;
  function queueCriticalWorkspacePreloads() {
    if (waitingForInteraction || win.navigator?.connection?.saveData) return;
    waitingForInteraction = true;
    // Idle callbacks can fire while the selected view is still loading over
    // the network. Wait for use of a control in the rendered view first.
    const events = ["pointerdown", "keydown"];
    const options = { capture: true, passive: true };
    function onInteraction(event) {
      const control = event.target?.closest?.("button, input, select, textarea, a, [role=button], [tabindex]");
      const view = control?.closest(".workspace-view.is-active");
      if (!view) return;
      const active = documentRef.body.dataset.activeWorkspace;
      const ready = () => !documentRef.hidden && active && documentRef.body.dataset.activeWorkspace === active &&
        documentRef.body.classList.contains("is-authenticated") && !documentRef.body.classList.contains("is-booting") &&
        view.isConnected && view.classList.contains("is-active") &&
        !view.querySelector(".idp-loading-panel, .idp-notice.is-loading, .scouting-load-panel, .transfer-room-load-panel");
      if (!ready()) return;
      for (const type of events) documentRef.removeEventListener(type, onInteraction, options);
      waitingForInteraction = false;
      const schedule = id => {
        if (id === view.dataset.workspaceView) return;
        queuePlatformIdleTask(() => {
          if (ready()) queueWorkspaceModulePreload(id);
        }, 600);
      };
      schedule("scouting");
      win.setTimeout(() => schedule("transfer-room"), 1200);
    }
    for (const type of events) documentRef.addEventListener(type, onInteraction, options);
  }

  function getPlatformColorSchemeMediaQuery() {
    if (platformThemeMediaQuery) return platformThemeMediaQuery;
    if (typeof win.matchMedia !== "function") return null;
    return win.matchMedia("(prefers-color-scheme: dark)");
  }

  function readPlatformThemeMode() {
    try {
      return win.localStorage.getItem(platformThemeModeStorageKey) || platformThemeModeDefault;
    } catch {
      return platformThemeModeDefault;
    }
  }

  function normalizePlatformThemeMode(value = "") {
    const normalizedMode = String(value || "").trim().toLowerCase();
    return platformThemeModeSupported.has(normalizedMode) ? normalizedMode : platformThemeModeDefault;
  }

  function getPlatformThemeMode() {
    if (!themeSelectable) return "light";
    return normalizePlatformThemeMode(readPlatformThemeMode());
  }

  function isPlatformDarkThemeActive(now = new Date()) {
    const mode = getPlatformThemeMode();
    if (mode === "dark") return true;
    if (mode === "light") return false;
    const query = platformThemeMediaQuery ?? getPlatformColorSchemeMediaQuery();
    if (query && typeof query.matches === "boolean") return Boolean(query.matches);
    const totalMinutes = now.getHours() * 60 + now.getMinutes();
    const start = platformDarkThemeStartHour * 60;
    const end = platformDarkThemeEndHour * 60;
    return totalMinutes >= start || totalMinutes < end;
  }

  function applyPlatformThemeByTime() {
    const nextMode = getPlatformThemeMode();
    const isDark = isPlatformDarkThemeActive();
    const ui = getUi();
    if (!documentRef?.body) return;
    documentRef.body.classList.toggle("is-dark-mode", isDark);
    documentRef.body.dataset.themeMode = isDark ? "dark" : "light";
    if (ui.platformThemeModeSelect) {
      ui.platformThemeModeSelect.closest?.(".platform-theme-switcher")?.toggleAttribute("hidden", !themeSelectable);
      ui.platformThemeModeSelect.value = platformThemeModeSupported.has(nextMode)
        ? nextMode
        : platformThemeModeDefault;
    }
  }

  function startPlatformThemeScheduler() {
    if (!themeSelectable) {
      applyPlatformThemeByTime();
      return;
    }
    if (platformThemeMediaQueryListener && platformThemeMediaQuery) {
      if (typeof platformThemeMediaQuery.removeEventListener === "function") {
        platformThemeMediaQuery.removeEventListener("change", platformThemeMediaQueryListener);
      } else if (typeof platformThemeMediaQuery.removeListener === "function") {
        platformThemeMediaQuery.removeListener(platformThemeMediaQueryListener);
      }
    }
    platformThemeMediaQuery = getPlatformColorSchemeMediaQuery();
    if (platformThemeMediaQuery) {
      if (!platformThemeMediaQueryListener) {
        platformThemeMediaQueryListener = () => applyPlatformThemeByTime();
      }
      if (typeof platformThemeMediaQuery.addEventListener === "function") {
        platformThemeMediaQuery.addEventListener("change", platformThemeMediaQueryListener);
      } else if (typeof platformThemeMediaQuery.addListener === "function") {
        platformThemeMediaQuery.addListener(platformThemeMediaQueryListener);
      }
    }
    applyPlatformThemeByTime();
    if (platformThemeRefreshTimer) {
      win.clearInterval(platformThemeRefreshTimer);
    }
    platformThemeRefreshTimer = win.setInterval(applyPlatformThemeByTime, platformThemeRefreshIntervalMs);
  }

  function setPlatformThemeMode(rawMode = platformThemeModeDefault) {
    if (!themeSelectable) return;
    const mode = normalizePlatformThemeMode(rawMode);
    try {
      win.localStorage.setItem(platformThemeModeStorageKey, mode);
    } catch {
    }
    const ui = getUi();
    if (ui.platformThemeModeSelect) {
      ui.platformThemeModeSelect.value = mode;
    }
    applyPlatformThemeByTime();
  }

  return {
    applyPlatformThemeByTime,
    ensureDashboardChatStylesheet,
    getPlatformThemeMode,
    isPlatformDarkThemeActive,
    normalizePlatformThemeMode,
    queueCriticalWorkspacePreloads,
    queueDashboardChatStylesheetLoad,
    setPlatformThemeMode,
    startPlatformThemeScheduler,
  };
}
