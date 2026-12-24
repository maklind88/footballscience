import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPlatformShellRuntime } from "../src/core/platform-shell-runtime.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

function readProjectFile(path) {
  return readFileSync(resolve(root, path), "utf8");
}

function createRuntimeHarness(options = {}) {
  const storage = new Map(options.savedMode ? [["football-platform-theme-mode-v1", options.savedMode]] : []);
  const preloads = [];
  const stylesheets = [];
  const timeouts = [];
  const intervals = [];
  const mediaListeners = [];
  const hidden = new Set(["hidden"]);
  const switcher = { toggleAttribute(name, enabled) { if (enabled) hidden.add(name); else hidden.delete(name); } };
  const ui = { platformThemeModeSelect: { value: "", closest: () => switcher } };
  const classState = new Set();
  const body = {
    dataset: {},
    classList: {
      toggle(name, enabled) {
        if (enabled) classState.add(name);
        else classState.delete(name);
      },
      contains(name) {
        return classState.has(name);
      },
    },
  };
  const mediaQuery = {
    matches: Boolean(options.prefersDark),
    addEventListener(eventName, listener) {
      mediaListeners.push({ eventName, listener });
    },
    removeEventListener() {},
  };
  const win = {
    localStorage: {
      getItem(key) {
        return storage.get(key) ?? null;
      },
      setItem(key, value) {
        storage.set(key, String(value));
      },
    },
    matchMedia(query) {
      return query === "(prefers-color-scheme: dark)" ? mediaQuery : null;
    },
    requestIdleCallback(callback) {
      if (options.idle) options.idle.push(callback);
      else callback();
    },
    setTimeout(callback, delay) {
      timeouts.push(delay);
      callback();
      return timeouts.length;
    },
    setInterval(callback, delay) {
      intervals.push(delay);
      return intervals.length;
    },
    clearInterval() {},
  };
  const view = {
    dataset: { workspaceView: "home" }, isConnected: true,
    classList: { contains: name => name === "is-active" }, querySelector: () => null,
  };
  const doc = Object.assign(new EventTarget(), {
    body, documentElement: { dataset: { platformThemePolicy: options.policy } },
    closest: () => ({ closest: () => view }),
  });
  const runtime = createPlatformShellRuntime({
    documentRef: doc,
    getUi: () => ui,
    platformModuleLoader: {
      loadStylesheet(key, href, attrs) {
        stylesheets.push({ key, href, attrs });
        return Promise.resolve();
      },
    },
    queueWorkspaceModulePreload(workspaceId) {
      preloads.push(workspaceId);
    },
    win,
  });
  return { doc, view, body, intervals, hidden, mediaListeners, preloads, runtime, storage, stylesheets, timeouts, ui };
}

test("platform shell runtime owns theme and preload wiring outside app.js", () => {
  const app = readProjectFile("app-runtime.js");
  const runtime = readProjectFile("src/core/platform-shell-runtime.mjs");

  expect(app).toContain('import { createPlatformShellRuntime } from "./src/core/platform-shell-runtime.mjs";');
  expect(app).toContain("const platformShellRuntime = createPlatformShellRuntime({");
  expect(app).not.toContain("function isPlatformDarkThemeActive");
  expect(app).not.toContain("function startPlatformThemeScheduler");
  expect(runtime).toContain("football-platform-theme-mode-v1");
  expect(runtime).toContain("dashboard-chat.css");
  expect(runtime).toContain("dashboard-chat-message.css");
  expect(runtime).toContain("dashboard-chat-experience.css");
});

test("platform shell runtime preserves theme modes and scheduled work", async () => {
  const harness = createRuntimeHarness({ prefersDark: true, policy: "selectable" });

  harness.runtime.startPlatformThemeScheduler();
  expect(harness.body.dataset.themeMode).toBe("light");
  expect(harness.ui.platformThemeModeSelect.value).toBe("light");
  harness.runtime.setPlatformThemeMode("auto");
  expect(harness.body.dataset.themeMode).toBe("dark");
  expect(harness.body.classList.contains("is-dark-mode")).toBe(true);
  expect(harness.ui.platformThemeModeSelect.value).toBe("auto");
  expect(harness.hidden.has("hidden")).toBe(false);
  expect(harness.mediaListeners).toHaveLength(1);
  expect(harness.intervals).toEqual([60 * 1000]);

  harness.runtime.setPlatformThemeMode("light");
  expect(harness.body.dataset.themeMode).toBe("light");
  expect(harness.body.classList.contains("is-dark-mode")).toBe(false);
  expect(harness.ui.platformThemeModeSelect.value).toBe("light");
  expect(harness.storage.get("football-platform-theme-mode-v1")).toBe("light");

  harness.runtime.setPlatformThemeMode("not-real");
  expect(harness.ui.platformThemeModeSelect.value).toBe("light");

  harness.runtime.queueDashboardChatStylesheetLoad();
  await Promise.resolve();
  await Promise.resolve();
  expect(harness.stylesheets).toEqual([
    { key: "dashboard-chat", href: "dashboard-chat.css", attrs: { id: "dashboardChatStylesheet" } },
    { key: "dashboard-chat-message", href: "dashboard-chat-message.css", attrs: { id: "dashboardChatMessageStylesheet" } },
    { key: "dashboard-chat-experience", href: "dashboard-chat-experience.css", attrs: { id: "dashboardChatExperienceStylesheet" } },
  ]);

  harness.body.dataset.activeWorkspace = "home";
  harness.body.classList.toggle("is-authenticated", true);
  harness.runtime.queueCriticalWorkspacePreloads();
  expect(harness.preloads).toEqual([]);
  harness.doc.dispatchEvent(new Event("keydown"));
  expect(harness.preloads).toEqual(["scouting", "transfer-room"]);
  expect(harness.timeouts).toContain(1200);
});

test("background downloads wait for the active view and stop after navigation or sign-out", () => {
  for (const stop of ["navigate", "logout", "hide", "neither"]) {
    const idle = [];
    const { doc, body, preloads, runtime, view } = createRuntimeHarness({ idle });
    body.dataset.activeWorkspace = "idp";
    body.classList.toggle("is-authenticated", true);
    body.classList.toggle("is-booting", true);
    runtime.queueCriticalWorkspacePreloads();
    runtime.queueCriticalWorkspacePreloads();
    doc.dispatchEvent(new Event("pointerdown"));
    body.classList.toggle("is-booting", false);
    view.querySelector = () => ({});
    doc.dispatchEvent(new Event("keydown"));
    expect(idle).toHaveLength(0);
    view.querySelector = () => null;
    doc.dispatchEvent(new Event("keydown"));
    doc.dispatchEvent(new Event("pointerdown"));
    expect(idle).toHaveLength(2);
    if (stop === "navigate") body.dataset.activeWorkspace = "home";
    if (stop === "logout") body.classList.toggle("is-authenticated", false);
    if (stop === "hide") doc.hidden = true;
    for (const callback of idle) callback();
    expect(preloads).toEqual(stop === "neither" ? ["scouting", "transfer-room"] : []);
  }
});

test("platform shell light-only ignores stored and requested dark modes without background work", () => {
  for (const policy of [undefined, "light-only", "invalid"]) {
    const harness = createRuntimeHarness({ policy, prefersDark: true, savedMode: "dark" });
    harness.body.classList.toggle("is-dark-mode", true);
    harness.runtime.startPlatformThemeScheduler();
    harness.runtime.setPlatformThemeMode("auto");
    expect(harness.runtime.getPlatformThemeMode()).toBe("light");
    expect(harness.body.dataset.themeMode).toBe("light");
    expect(harness.body.classList.contains("is-dark-mode")).toBe(false);
    expect(harness.hidden.has("hidden")).toBe(true);
    expect(harness.storage.get("football-platform-theme-mode-v1")).toBe("dark");
    expect(harness.intervals).toHaveLength(0);
    expect(harness.mediaListeners).toHaveLength(0);
  }
});
