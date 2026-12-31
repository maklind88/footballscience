import { createSidebarFavorites } from "./sidebar-favorites.mjs";
import { createSidebarAccount } from "./sidebar-favorites-account.mjs";
import { mountSettingsWorkspace } from "../profile/settings-workspace.mjs";

const topIconLabels = Object.freeze({
  home: "Home",
  schedule: "Schedule",
  periodization: "Period",
  "session-planner": "Sessions",
  idp: "IDP",
  sdp: "SDP",
  "player-profiles": "Squad Room",
  academy: "Academy",
  scouting: "Scouting",
  "transfer-room": "Transfers",
  "analysis-room": "Analysis",
  staff: "Team",
  "medical-team": "Medical",
  admin: "Admin",
  "set-pieces-room": "Set Pieces",
});

export function getPlatformTopIconLabel(workspace = {}) {
  return topIconLabels[workspace?.id] ?? workspace?.title ?? "";
}

function getTopIconTriggerLabel(trigger) {
  return (
    trigger?.querySelector(".top-icon-menu-label")?.textContent?.trim() ||
    trigger?.querySelector(".platform-nav-text strong")?.textContent?.trim() ||
    trigger?.getAttribute("aria-label") ||
    ""
  );
}

export function createPlatformNavigationController(options = {}) {
  const doc = options.document ?? globalThis.document;
  const win = options.window ?? globalThis.window;
  const renderer = options.renderer;
  const getUi = typeof options.getUi === "function" ? options.getUi : () => ({});
  const getHubState = typeof options.getHubState === "function" ? options.getHubState : () => null;
  const setHubState = typeof options.setHubState === "function" ? options.setHubState : () => {};
  const getWorkspaceById = typeof options.getWorkspaceById === "function" ? options.getWorkspaceById : () => null;
  const getVisibleWorkspaces =
    typeof options.getVisibleWorkspaces === "function" ? options.getVisibleWorkspaces : () => [];
  const getAccessibleWorkspacePool =
    typeof options.getAccessibleWorkspacePool === "function" ? options.getAccessibleWorkspacePool : () => [];
  const canAccessWorkspace = typeof options.canAccessWorkspace === "function" ? options.canAccessWorkspace : () => false;
  const repairWorkspaceState = typeof options.repairWorkspaceState === "function" ? options.repairWorkspaceState : (state) => state;
  const hasHomeNotifications = typeof options.hasHomeNotifications === "function" ? options.hasHomeNotifications : () => false;
  const topIconMenuOrder = Array.isArray(options.topIconMenuOrder) ? options.topIconMenuOrder : [];
  const sidebarPrimaryOrder = Array.isArray(options.sidebarPrimaryOrder) ? options.sidebarPrimaryOrder : [];
  const sidebarMoreOrder = Array.isArray(options.sidebarMoreOrder) ? options.sidebarMoreOrder : [];
  let sidebarMarkup = "";
  let settings;
  let settingsFavorites;
  let canReviewCoaches = false;
  const favorites = createSidebarFavorites({
    win, getCurrentUser: options.getCurrentUser, getActiveTeam: options.getActiveTeam,
    readAccount: createSidebarAccount(win),
    onChange: refreshSidebar,
  });
  const placeholderContent = options.placeholderContent && typeof options.placeholderContent === "object" ? options.placeholderContent : {};

  function getTooltip() {
    let tooltip = doc?.querySelector?.(".top-icon-menu-floating-label");
    if (!tooltip && doc?.createElement && doc?.body?.append) {
      tooltip = doc.createElement("div");
      tooltip.className = "top-icon-menu-floating-label";
      tooltip.setAttribute("role", "tooltip");
      doc.body.append(tooltip);
    }
    return tooltip;
  }

  function hideTopIconTooltip() {
    const tooltip = doc?.querySelector?.(".top-icon-menu-floating-label");
    tooltip?.classList?.remove("is-visible");
  }

  function showTopIconTooltip(trigger) {
    const label = getTopIconTriggerLabel(trigger);
    const caption = trigger?.querySelector(".platform-nav-text strong");
    const captionIsReadable = caption?.clientWidth > 1 && caption.scrollWidth <= caption.clientWidth;
    if (!trigger || !label || captionIsReadable) {
      hideTopIconTooltip();
      return;
    }
    const tooltip = getTooltip();
    if (!tooltip || !win) {
      return;
    }
    tooltip.textContent = label;
    tooltip.classList.add("is-visible");
    const triggerRect = trigger.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    const edgeGap = 10;
    if (trigger.closest(".platform-sidebar")) {
      const left = Math.min(triggerRect.right + 12, win.innerWidth - tooltipRect.width - edgeGap);
      const top = Math.min(
        Math.max(triggerRect.top + triggerRect.height / 2 - tooltipRect.height / 2, edgeGap),
        win.innerHeight - tooltipRect.height - edgeGap
      );
      tooltip.style.left = `${Math.round(left)}px`;
      tooltip.style.top = `${Math.round(top)}px`;
      return;
    }
    const left = Math.min(
      Math.max(triggerRect.left + triggerRect.width / 2 - tooltipRect.width / 2, edgeGap),
      win.innerWidth - tooltipRect.width - edgeGap
    );
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${Math.round(triggerRect.bottom + 8)}px`;
  }

  function isSidebarWorkspaceVisible(workspace) {
    return workspace && canAccessWorkspace(workspace) && (!workspace.hiddenFromNav || workspace.id === "home");
  }

  function visibleSidebarItems(order) {
    return order.map(id => getWorkspaceById(id)).filter(isSidebarWorkspaceVisible);
  }

  function closeSettings() {
    settings?.destroy();
    settings = null;
    settingsFavorites = null;
  }

  function toggleSettingsPin(id) {
    if (getHubState()?.activeWorkspaceId !== "settings") return;
    const allowed = visibleSidebarItems([...sidebarPrimaryOrder, ...sidebarMoreOrder]);
    if (favorites.toggle(id, allowed)) refreshSidebar();
  }

  function handleSidebarAction(event) {
    const list = getUi().workspaceList;
    const menu = list?.querySelector?.(".platform-nav-more[open]");
    if (!menu) return;
    if (!menu.contains(event.target)) {
      menu.open = false;
      return;
    }
    const button = event.target.closest("[data-sidebar-pin], [data-sidebar-open]");
    if (!button || button.disabled) return;
    const { sidebarPin, sidebarOpen } = button.dataset;
    const allowed = visibleSidebarItems([...sidebarPrimaryOrder, ...sidebarMoreOrder]);
    if (sidebarOpen) {
      if (!allowed.some(item => item.id === sidebarOpen)) return;
      // Use the canonical workspace trigger so all transition guards still run.
      const trigger = [...list.querySelectorAll("[data-open-workspace]")]
        .find(node => node.dataset.openWorkspace === sidebarOpen);
      trigger?.click();
      return;
    }
    if (!favorites.toggle(sidebarPin, allowed)) return;
    refreshSidebar(button);
  }

  function refreshSidebar(focused = doc?.activeElement) {
    const list = getUi().workspaceList;
    const menu = list?.querySelector?.(".platform-nav-more");
    if (!menu) return;
    const open = menu.open;
    const restoreFocus = list.contains(focused);
    const scrollTop = menu.querySelector(".platform-nav-more-menu").scrollTop;
    const reminder = menu.querySelector('[data-open-workspace="sdp"]');
    renderWorkspaceList();
    const next = list.querySelector(".platform-nav-more");
    if (!next) return;
    if (reminder) next.querySelector('[data-open-workspace="sdp"]')?.replaceWith(reminder);
    next.open = open;
    next.querySelector(".platform-nav-more-menu").scrollTop = scrollTop;
    if (restoreFocus) {
      const field = ["sidebarPin", "sidebarOpen", "openWorkspace"].find(key => focused.dataset[key]);
      const target = field && [...list.querySelectorAll("button")].find(node =>
        node.dataset[field] === focused.dataset[field] && node.getClientRects().length);
      (target || next.querySelector("summary"))?.focus({ preventScroll: true });
    }
  }

  function handleSidebarKeys(event) {
    if (event.defaultPrevented || !["Escape", "ArrowDown", "ArrowUp"].includes(event.key)) return;
    const menu = getUi().workspaceList?.querySelector?.(".platform-nav-more[open]");
    if (!menu || !menu.contains(event.target)) return;
    event.preventDefault();
    if (event.key === "Escape") {
      menu.open = false;
      menu.querySelector("summary")?.focus();
      return;
    }
    const items = [...menu.querySelectorAll("button:enabled")];
    const current = items.indexOf(event.target);
    const next = event.key === "ArrowDown" ? current + 1 : current <= 0 ? items.length - 1 : current - 1;
    items[next % items.length]?.focus();
  }

  doc?.addEventListener?.("click", handleSidebarAction);
  doc?.addEventListener?.("keydown", handleSidebarKeys);
  doc?.addEventListener?.("platform:coach-reader-access", event => {
    canReviewCoaches = event.detail === true;
    renderWorkspaceList();
  });
  win?.addEventListener?.("platform:user-change", event => {
    if (!event.detail?.user) {
      sidebarMarkup = "";
      closeSettings();
      favorites.reset();
    }
  });
  win?.addEventListener?.("online", favorites.refresh);
  win?.addEventListener?.("focus", favorites.refresh);
  doc?.addEventListener?.("visibilitychange", () => {
    if (doc.visibilityState === "visible") void favorites.refresh();
  });

  function renderTopIconMenu() {
    const ui = getUi();
    const hubState = getHubState();
    if (!ui.topIconMenu || !hubState || !renderer?.renderTopIconMenu) {
      return;
    }
    const workspaces = topIconMenuOrder.map((workspaceId) => getWorkspaceById(workspaceId)).filter(isSidebarWorkspaceVisible);
    const nextMarkup = renderer.renderTopIconMenu({
      workspaces,
      activeWorkspaceId: hubState.activeWorkspaceId,
      hasHomeNotification: hasHomeNotifications(),
    });
    if (ui.topIconMenu.__lastRenderedMarkup === nextMarkup) {
      return;
    }
    ui.topIconMenu.__lastRenderedMarkup = nextMarkup;
    ui.topIconMenu.innerHTML = nextMarkup;
  }

  function renderWorkspaceList() {
    const ui = getUi();
    if (!ui.workspaceList || !renderer?.renderWorkspaceList) {
      return;
    }
    const repairedState = repairWorkspaceState(getHubState());
    setHubState(repairedState);
    if (settings && repairedState?.activeWorkspaceId !== "settings") closeSettings();
    let visibleWorkspaces = getVisibleWorkspaces();
    const isPlatformNav = ui.workspaceList.classList.contains("platform-nav");
    if (isPlatformNav) {
      const owner = win?.platformAuthStore?.canPreviewWorkspaces?.(options.getCurrentUser?.()) === true;
      const primary = visibleSidebarItems(sidebarPrimaryOrder);
      const extra = visibleSidebarItems(sidebarMoreOrder);
      // Individually granted rooms stay reachable without exposing the owner's More menu.
      const arranged = favorites.arrange(owner ? primary : [...primary, ...extra],
        owner ? extra : [], repairedState?.activeWorkspaceId);
      if (repairedState?.activeWorkspaceId === "settings") {
        settingsFavorites = arranged.favorites;
        settings?.updateFavorites(settingsFavorites);
      }
      const markup = renderer.renderWorkspaceList({
        isPlatformNav,
        canReviewCoaches,
        ...arranged,
        // Home has a dedicated slot outside the customizable list and More.
        primaryWorkspaces: [...visibleSidebarItems(["home"]), ...arranged.primaryWorkspaces],
        activeWorkspaceId: repairedState?.activeWorkspaceId,
      });
      // On window focus the shared state can refresh just before or after our
      // account read. Avoid replacing the open menu when nothing has changed.
      if (markup === sidebarMarkup && ui.workspaceList.querySelector?.(".platform-nav-more[open]")) return;
      sidebarMarkup = markup;
      ui.workspaceList.innerHTML = markup;
      return;
    }
    if (!visibleWorkspaces.length) {
      if (ui.workspaceSearch) {
        ui.workspaceSearch.value = "";
      }
      visibleWorkspaces = repairedState?.workspaces || [];
    }
    ui.workspaceList.innerHTML = renderer.renderWorkspaceList({
      visibleWorkspaces,
      activeWorkspaceId: repairedState?.activeWorkspaceId,
    });
  }

  function renderWorkspaceQuickSwitch(activeWorkspaceId = getHubState()?.activeWorkspaceId) {
    const ui = getUi();
    const hubState = getHubState();
    if (!ui.workspaceQuickSwitch || !hubState || !renderer?.renderWorkspaceQuickSwitchOptions) {
      return;
    }
    const workspaces = getAccessibleWorkspacePool().filter((workspace) => !workspace.hiddenFromNav || workspace.id === activeWorkspaceId);
    ui.workspaceQuickSwitch.innerHTML = renderer.renderWorkspaceQuickSwitchOptions(workspaces);
    ui.workspaceQuickSwitch.value = activeWorkspaceId;
  }

  function renderPlaceholderWorkspace() {
    const ui = getUi();
    const hubState = getHubState();
    if (!ui.placeholderTag || !ui.placeholderTitle || !ui.placeholderDescription || !ui.placeholderModules || !hubState) {
      return;
    }
    const workspace = getWorkspaceById(hubState.activeWorkspaceId);
    if (workspace?.id === "settings") {
      ui.placeholderTitle.textContent = workspace.title;
      settings ??= mountSettingsWorkspace({
        ui, getWorkspaceById, togglePin: toggleSettingsPin,
        getLabel: getPlatformTopIconLabel, renderIcon: renderer.renderWorkspaceIcon,
      });
      settings.updateAccount();
      settings.updateFavorites(settingsFavorites);
      return;
    }
    const content = placeholderContent[workspace?.id] ?? {
      tag: "Workspace",
      title: workspace?.title ?? "Workspace",
      description: workspace?.description ?? "This workspace shell is ready for the next module.",
      modules: [],
    };
    ui.placeholderTag.textContent = content.tag;
    ui.placeholderTitle.textContent = content.title;
    ui.placeholderDescription.textContent = content.description;
    ui.placeholderModules.innerHTML = "";
  }

  return {
    hideTopIconTooltip,
    renderPlaceholderWorkspace,
    renderTopIconMenu,
    renderWorkspaceList,
    renderWorkspaceQuickSwitch,
    showTopIconTooltip,
  };
}
