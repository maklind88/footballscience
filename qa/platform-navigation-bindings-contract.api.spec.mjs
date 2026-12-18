import { expect, test } from "@playwright/test";
import { bindPlatformNavigationInteractions } from "../src/core/platform-navigation-bindings.mjs";

class FakeElement {
  constructor(value = "") {
    this.dataset = value ? { openWorkspace: value } : {};
    this.attributes = new Map();
    this.listeners = new Map();
    this.value = value;
  }
  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }
  setAttribute(name, value) {
    this.attributes.set(name, value);
  }
  contains() {
    return false;
  }
  closest(selector) {
    return selector === "[data-open-workspace]" && this.dataset.openWorkspace ? this : null;
  }
  dispatch(type, event = {}) {
    this.listeners.get(type)?.({ target: this, ...event });
  }
}

test("platform navigation bindings keep sidebar and workspace interactions outside app.js", async ({}, testInfo) => {
  const fs = await import("node:fs/promises");
  const appSource = testInfo.config.configFile ? await fs.readFile("app-runtime.js", "utf8") : "";
  expect(appSource).not.toContain("ui.workspaceList?.addEventListener(\"mouseover\"");
  expect(appSource).not.toContain("ui.topIconMenu?.addEventListener(\"focusin\"");
});

test("platform navigation bindings preserve shell navigation behavior", () => {
  const hubState = {};
  const calls = [];
  const ui = {
    topIconMenu: new FakeElement(),
    profileMenu: new FakeElement(),
    workspaceList: new FakeElement(),
    workspaceQuickSwitch: new FakeElement("schedule"),
    workspaceTitle: new FakeElement(),
  };
  const documentRef = new FakeElement();
  const win = new FakeElement();
  const trigger = new FakeElement("medical-team");
  bindPlatformNavigationInteractions({
    documentRef,
    getHubState: () => hubState,
    platformNavigationController: {
      hideTopIconTooltip: () => calls.push("hide"),
      showTopIconTooltip: (node) => calls.push(`show:${node?.dataset?.openWorkspace || ""}`),
    },
    preloadWorkspaceFromTrigger: (node) => calls.push(`preload:${node?.dataset?.openWorkspace || ""}`),
    setActiveWorkspace: (workspaceId) => calls.push(`set:${workspaceId}`),
    ui,
    win,
  });

  ui.workspaceQuickSwitch.dispatch("change");
  expect(calls).toContain("set:schedule");

  ui.workspaceList.listeners.get("click")({ target: trigger });
  ui.profileMenu.listeners.get("click")({ target: new FakeElement("my-profile") });
  documentRef.listeners.get("click")({ target: new FakeElement("home") });
  win.listeners.get("platform:open-workspace")({ detail: { workspaceId: "player-profiles" } });
  ui.topIconMenu.listeners.get("mouseover")({ target: trigger });
  expect(calls).toContain("set:medical-team");
  expect(calls).toContain("set:my-profile");
  expect(calls).toContain("set:home");
  expect(calls).toContain("set:player-profiles");
  expect(calls).toContain("preload:medical-team");
  expect(calls).toContain("show:medical-team");

  let prevented = false;
  ui.workspaceTitle.listeners.get("keydown")({ key: " ", preventDefault: () => { prevented = true; } });
  expect(prevented).toBe(true);
  expect(calls).toContain("set:home");
});

test("sidebar starts compact at every width and restores an explicit choice", () => {
  const wideScreen = Object.assign(new FakeElement(), { matches: false });
  const ui = { hubShell: new FakeElement(), sidebarToggle: new FakeElement() };
  const data = new Map();
  const win = {
    matchMedia: () => wideScreen,
    localStorage: { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) },
  };
  bindPlatformNavigationInteractions({ ui, win });
  expect(ui.hubShell.dataset.sidebarMode).toBe("collapsed");
  expect(ui.sidebarToggle.attributes.get("aria-label")).toBe("Expand sidebar");
  wideScreen.matches = true;
  wideScreen.dispatch("change");
  expect(ui.hubShell.dataset.sidebarMode).toBe("collapsed");
  expect(data.size).toBe(0);

  ui.sidebarToggle.dispatch("click");
  expect(ui.sidebarToggle.attributes.get("aria-expanded")).toBe("true");
  expect(data.get("football-platform-sidebar-mode-v1")).toBe("expanded");
  const newShell = new FakeElement();
  bindPlatformNavigationInteractions({ ui: { ...ui, hubShell: newShell }, win });
  expect(newShell.dataset.sidebarMode).toBe("expanded");
  ui.sidebarToggle.dispatch("click");
  expect(newShell.dataset.sidebarMode).toBe("collapsed");
  expect(data.get("football-platform-sidebar-mode-v1")).toBe("collapsed");
});
