import { installStaffDialogFocus } from "./staff-dialog-focus.mjs";

export const platformOverlayStabilityRootSelectors = Object.freeze([
  "dialog[open]",
  '[role="dialog"][aria-modal="true"]',
  "[data-session-library-overlay]",
  "[data-session-save-conflict-overlay]",
  "[data-session-central-conflict-overlay]",
  "[data-session-visual-preview-overlay]",
  "[data-session-print-overlay]",
  "[data-session-tacticalboard-overlay]",
  "[data-session-player-board-overlay]",
  "[data-session-player-board-profile-overlay]",
  "[data-session-selection-assistant-overlay]",
  "[data-session-periodization-overlay]",
  "[data-periodization-overlay]",
  "[data-staff-create-user-overlay]",
  "[data-admin-create-user-overlay]",
  "[data-admin-user-editor-overlay]",
  "[data-player-profile-modal-overlay]",
  "[data-player-profile-new-modal-overlay]",
  ".dashboard-modal-root:not([hidden])",
  ".medical-modal-layer",
  "[data-medical-rtp-profile-modal]:not([hidden])",
  "[data-medical-rtp-guide-draft-modal]:not([hidden])",
  ".scouting-profile-modal",
  "[data-scouting-profile-modal]",
  "[data-scouting-role-model-overlay]",
  "[data-scouting-report-builder-overlay]",
  "[data-scouting-saved-views-overlay]",
  "[data-scouting-settings-overlay]",
  "[data-transfer-target-profile-overlay]",
  "[data-dashboard-chat-confirm-backdrop]",
  "[data-dashboard-chat-settings-backdrop]",
  "[data-dashboard-chat-group-create-backdrop]",
  "[data-video-analysis-template-overlay]",
  ".video-analysis-tag-filter-overlay",
  ".video-analysis-mg-picker-overlay",
  "[data-video-analysis-clip-library-preview]",
]);

function getDefaultElementGuard(win, ElementCtor) {
  return function isElementLike(node) {
    return Boolean(
      node &&
      typeof node === "object" &&
      (
        (ElementCtor && node instanceof ElementCtor) ||
        typeof node.getBoundingClientRect === "function" ||
        typeof node.querySelectorAll === "function"
      )
    );
  };
}

export function isPlatformOverlayNodeVisible(node, options = {}) {
  const win = options.win ?? globalThis.window;
  const ElementCtor = options.Element ?? win?.Element ?? globalThis.Element;
  const isElement = options.isElement ?? getDefaultElementGuard(win, ElementCtor);
  if (!isElement(node) || node.hidden || node.closest?.("[hidden]")) {
    return false;
  }
  const style = typeof win?.getComputedStyle === "function" ? win.getComputedStyle(node) : null;
  // Both account forms start at opacity zero. They need keyboard focus
  // before the first frame of the entrance animation, even on a busy tab.
  const entering = style?.opacity === "0" && node.matches?.("[data-staff-create-user-overlay],[data-admin-create-user-overlay]") &&
    node.getAnimations?.().some(animation => animation.playState === "running" && animation.animationName === "adminOverlayIn");
  if (style && (style.display === "none" || style.visibility === "hidden" || (style.opacity === "0" && !entering))) {
    return false;
  }
  const rect = typeof node.getBoundingClientRect === "function" ? node.getBoundingClientRect() : null;
  if (!rect) {
    return true;
  }
  return (rect.width ?? 0) > 0 && (rect.height ?? 0) > 0;
}

export function hasActivePlatformOverlay(options = {}) {
  const doc = options.document ?? options.documentRef ?? globalThis.document;
  const rootSelectors = options.rootSelectors ?? platformOverlayStabilityRootSelectors;
  if (!doc?.querySelectorAll || !Array.isArray(rootSelectors) || !rootSelectors.length) {
    return false;
  }
  try {
    return Array.from(doc.querySelectorAll(rootSelectors.join(","))).some((node) => isPlatformOverlayNodeVisible(node, options));
  } catch {
    return false;
  }
}

// These surfaces need protection from replacement, but must not lock page scrolling.
const workSurfaces = [
  '[role="dialog"]', '[role="alertdialog"]', '[aria-modal="true"]', '[popover]',
  '[aria-haspopup="menu"][aria-expanded="true"]', "[data-focus-panel]", "[data-delivery-panel]",
  "#periodizationHistory", "#periodizationReuse",
  ".schedule-planner-menu-backdrop", ".spr-library-backdrop",
  ".idp-coach-assist-popover", ".idp-clip-preview-queue-popover",
  ".squad-availability-popover", ".leaderboard-player-drawer",
  ".dashboard-chat-attachment-preview-backdrop", ".dashboard-chat-status-overlay",
  ".video-analysis-unit-editor-overlay",
];

function trackPlatformWork(doc, win) {
  const pointers = new Set();
  const edited = new Set();
  const release = event => pointers.delete(event.pointerId);
  doc.addEventListener("pointerdown", event => pointers.add(event.pointerId), true);
  doc.addEventListener("pointerup", release, true);
  doc.addEventListener("pointercancel", release, true);
  win.addEventListener("blur", () => pointers.clear());
  // Keep only field references, never copies of draft or clinical values. A
  // prevented submit is not proof of a successful save (it may still fail).
  function mark(event) {
    const field = event.target;
    if (!field?.form || field.type === "search" || field.form.matches('[role="search"]')) return;
    if (field.matches("textarea, input, select")) edited.add(field);
  }
  doc.addEventListener("input", mark, true);
  doc.addEventListener("change", mark, true);

  function changed(field) {
    if (field.type === "checkbox" || field.type === "radio") return field.checked !== field.defaultChecked;
    if (field.tagName === "SELECT") {
      const options = Array.from(field.options);
      const defaultIndex = options.findIndex(option => option.defaultSelected);
      if (!field.multiple) return field.selectedIndex !== Math.max(0, defaultIndex);
      return options.some(option => option.selected !== option.defaultSelected);
    }
    return field.value !== field.defaultValue;
  }

  function prune() {
    for (const field of edited) {
      if (!field.isConnected || !changed(field)) edited.delete(field);
    }
  }
  function active() {
    const field = doc.activeElement;
    if (pointers.size || field?.isContentEditable || field?.matches?.("textarea, input, select")) return true;
    prune();
    for (const item of edited) {
      if (isPlatformOverlayNodeVisible(item, { win })) return true;
    }
    return hasActivePlatformOverlay({ document: doc, win, rootSelectors: workSurfaces });
  }
  return { active, prune };
}

export function createPlatformOverlayStabilityInstaller(options = {}) {
  const win = options.win ?? globalThis.window;
  const doc = options.document ?? win?.document ?? globalThis.document;
  const ElementCtor = options.Element ?? win?.Element ?? globalThis.Element;
  const MutationObserverCtor = options.MutationObserver ?? win?.MutationObserver ?? globalThis.MutationObserver;
  const requestFrame = options.requestAnimationFrame ?? win?.requestAnimationFrame?.bind(win) ?? globalThis.requestAnimationFrame;
  const rootSelectors = options.rootSelectors ?? platformOverlayStabilityRootSelectors;
  const closestSelector = rootSelectors.join(",");
  const state = {
    active: false,
    rootScrollTop: 0,
    rootScrollLeft: 0,
    backgroundScroller: null,
    scrollPositions: new Map(),
    workspaceScrollPositions: new Map(),
    restoreFrame: 0,
    syncFrame: 0,
    workspaceRestoreFrame: 0,
    pendingWorkspaceRestoreId: "",
    suppressWorkspaceCapture: false,
    observer: null,
    installed: false,
  };

  function isElement(node) {
    return Boolean(ElementCtor && node instanceof ElementCtor);
  }

  function getContentScroller() {
    const contentScroller = doc?.querySelector?.(".platform-content");
    if (isElement(contentScroller) && contentScroller.scrollHeight > contentScroller.clientHeight + 1) {
      return contentScroller;
    }
    return doc?.scrollingElement || doc?.documentElement || null;
  }

  function getActiveWorkspaceId() {
    return String(doc?.body?.dataset?.activeWorkspace || "").trim();
  }

  function normalizeWorkspaceId(workspaceId = getActiveWorkspaceId()) {
    return String(workspaceId || "").trim();
  }

  function isOverlayElementVisible(node) {
    return isPlatformOverlayNodeVisible(node, { Element: ElementCtor, isElement, win });
  }

  function normalizeOverlayRoot(node) {
    if (!isElement(node)) {
      return null;
    }
    const dialog = node.matches('[role="dialog"][aria-modal="true"]')
      ? node
      : node.querySelector?.('[role="dialog"][aria-modal="true"]');
    return isElement(dialog) ? dialog : node;
  }

  function getActiveOverlayRoots() {
    const roots = new Set();
    doc.querySelectorAll(closestSelector).forEach((node) => {
      const root = normalizeOverlayRoot(node);
      if (root && isOverlayElementVisible(root)) {
        roots.add(root);
      }
    });
    return Array.from(roots);
  }

  function getOverlayRootForNode(node) {
    if (!isElement(node)) {
      return null;
    }
    const root = normalizeOverlayRoot(node.closest(closestSelector));
    return root && isOverlayElementVisible(root) ? root : null;
  }

  function getOverlayDataIdentity(node) {
    if (!isElement(node)) {
      return "";
    }
    const dataset = node.dataset || {};
    const dataKey = Object.keys(dataset).find((key) => dataset[key] === "" || dataset[key] === "true");
    if (dataKey) {
      return dataKey;
    }
    return node.id || node.getAttribute("aria-label") || node.className || node.tagName;
  }

  function getOverlayIdentity(root) {
    if (!root) {
      return "root";
    }
    const ownDataIdentity = getOverlayDataIdentity(root);
    if (ownDataIdentity) {
      return ownDataIdentity;
    }
    const wrapperDataIdentity = getOverlayDataIdentity(root.closest(closestSelector));
    return wrapperDataIdentity || "overlay";
  }

  function getOverlayNodePath(node, root) {
    const path = [];
    let current = node;
    while (current && current !== root && path.length < 8) {
      if (!isElement(current)) {
        break;
      }
      const dataIdentity = getOverlayDataIdentity(current);
      const siblings = current.parentElement ? Array.from(current.parentElement.children).filter((child) => child.tagName === current.tagName) : [];
      const siblingIndex = siblings.indexOf(current);
      path.push(`${current.tagName.toLowerCase()}:${dataIdentity || siblingIndex}`);
      current = current.parentElement;
    }
    return path.reverse().join("/");
  }

  function getScrollerKey(scroller, root) {
    return `${getOverlayIdentity(root)}::${getOverlayNodePath(scroller, root)}`;
  }

  function rememberScroll(node) {
    const root = getOverlayRootForNode(node);
    if (!root) {
      return;
    }
    state.scrollPositions.set(getScrollerKey(node, root), {
      top: node.scrollTop,
      left: node.scrollLeft,
    });
  }

  function getScrollableNodes(root) {
    if (!root) {
      return [];
    }
    return [root, ...root.querySelectorAll("*")].filter((node) => node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1);
  }

  function restoreScrollPositions() {
    state.restoreFrame = 0;
    const activeRoots = getActiveOverlayRoots();
    const contentScroller = state.backgroundScroller || getContentScroller();
    if (state.active && contentScroller) {
      contentScroller.scrollTop = state.rootScrollTop;
      contentScroller.scrollLeft = state.rootScrollLeft;
    }
    activeRoots.forEach((root) => {
      getScrollableNodes(root).forEach((node) => {
        const position = state.scrollPositions.get(getScrollerKey(node, root));
        if (!position) {
          return;
        }
        if (Math.abs(node.scrollTop - position.top) > 1) {
          node.scrollTop = position.top;
        }
        if (Math.abs(node.scrollLeft - position.left) > 1) {
          node.scrollLeft = position.left;
        }
      });
    });
  }

  function rememberWorkspaceScroll(workspaceId = getActiveWorkspaceId(), scroller = getContentScroller()) {
    const workspaceKey = normalizeWorkspaceId(workspaceId);
    if (!workspaceKey || !scroller) {
      return false;
    }
    state.workspaceScrollPositions.set(workspaceKey, {
      top: scroller.scrollTop || 0,
      left: scroller.scrollLeft || 0,
    });
    return true;
  }

  function releaseWorkspaceCaptureAfterRestore(workspaceId) {
    const workspaceKey = normalizeWorkspaceId(workspaceId);
    const release = () => {
      if (!state.pendingWorkspaceRestoreId || state.pendingWorkspaceRestoreId === workspaceKey) {
        state.pendingWorkspaceRestoreId = "";
        state.suppressWorkspaceCapture = false;
      }
    };
    if (typeof requestFrame === "function") {
      requestFrame(() => requestFrame(release));
      return;
    }
    release();
  }

  function prepareWorkspaceRestore(workspaceId = getActiveWorkspaceId()) {
    const workspaceKey = normalizeWorkspaceId(workspaceId);
    if (!workspaceKey) {
      return false;
    }
    state.pendingWorkspaceRestoreId = workspaceKey;
    state.suppressWorkspaceCapture = true;
    // New destinations share the shell scroller. Clear the prior offset before
    // the destination renders so it can still focus a specific item or date.
    if (workspaceKey !== getActiveWorkspaceId() && !state.workspaceScrollPositions.has(workspaceKey)) {
      const content = doc?.querySelector?.(".platform-content");
      if (content) {
        content.scrollTop = 0;
        content.scrollLeft = 0;
      }
    }
    return true;
  }

  function restoreWorkspaceScrollNow(workspaceId = getActiveWorkspaceId()) {
    const workspaceKey = normalizeWorkspaceId(workspaceId);
    const position = workspaceKey ? state.workspaceScrollPositions.get(workspaceKey) : null;
    const scroller = getContentScroller();
    if (!workspaceKey || !position || !scroller) {
      releaseWorkspaceCaptureAfterRestore(workspaceKey);
      return false;
    }
    if (Math.abs((scroller.scrollTop || 0) - position.top) > 1) {
      scroller.scrollTop = position.top;
    }
    if (Math.abs((scroller.scrollLeft || 0) - position.left) > 1) {
      scroller.scrollLeft = position.left;
    }
    releaseWorkspaceCaptureAfterRestore(workspaceKey);
    return true;
  }

  function restoreWorkspaceScroll(workspaceId = getActiveWorkspaceId()) {
    const workspaceKey = normalizeWorkspaceId(workspaceId);
    if (!workspaceKey) {
      return false;
    }
    if (state.workspaceRestoreFrame || typeof requestFrame !== "function") {
      return restoreWorkspaceScrollNow(workspaceKey);
    }
    state.workspaceRestoreFrame = requestFrame(() => {
      requestFrame(() => {
        state.workspaceRestoreFrame = 0;
        restoreWorkspaceScrollNow(workspaceKey);
      });
    });
    return state.workspaceScrollPositions.has(workspaceKey);
  }

  function rememberWorkspaceScrollFromEvent(event) {
    if (state.active || state.suppressWorkspaceCapture || state.pendingWorkspaceRestoreId) {
      return;
    }
    const contentScroller = getContentScroller();
    const target = event?.target === doc ? contentScroller : event?.target;
    if (!contentScroller || target !== contentScroller) {
      return;
    }
    rememberWorkspaceScroll(getActiveWorkspaceId(), contentScroller);
  }

  function scheduleRestore() {
    if (state.restoreFrame || typeof requestFrame !== "function") {
      return;
    }
    state.restoreFrame = requestFrame(() => {
      requestFrame(restoreScrollPositions);
    });
  }

  let dialogFocus;
  function sync() {
    state.syncFrame = 0;
    const activeRoots = getActiveOverlayRoots();
    dialogFocus?.sync(activeRoots);
    const contentScroller = getContentScroller();
    if (activeRoots.length && !state.active) {
      state.active = true;
      state.backgroundScroller = contentScroller;
      state.rootScrollTop = contentScroller?.scrollTop || 0;
      state.rootScrollLeft = contentScroller?.scrollLeft || 0;
      doc.body.classList.add("has-platform-overlay-open");
    }
    if (!activeRoots.length && state.active) {
      const lockedScroller = state.backgroundScroller || contentScroller;
      if (lockedScroller) {
        lockedScroller.scrollTop = state.rootScrollTop;
        lockedScroller.scrollLeft = state.rootScrollLeft;
      }
      state.active = false;
      state.backgroundScroller = null;
      doc.body.classList.remove("has-platform-overlay-open");
      return;
    }
    if (activeRoots.length) {
      scheduleRestore();
    }
  }

  function scheduleSync() {
    if (state.syncFrame || typeof requestFrame !== "function") {
      return;
    }
    state.syncFrame = requestFrame(sync);
  }

  function install() {
    if (state.installed || !win || !doc?.body || !MutationObserverCtor) {
      return false;
    }
    state.installed = true;
    doc.addEventListener(
      "scroll",
      (event) => {
        if (!state.active) {
          rememberWorkspaceScrollFromEvent(event);
          return;
        }
        const target = event.target === doc ? state.backgroundScroller || getContentScroller() : event.target;
        if (!isElement(target)) {
          return;
        }
        if (target === (state.backgroundScroller || getContentScroller())) {
          target.scrollTop = state.rootScrollTop;
          target.scrollLeft = state.rootScrollLeft;
          return;
        }
        rememberScroll(target);
      },
      true
    );
    doc.addEventListener("focusin", scheduleRestore, true);
    win.addEventListener("resize", scheduleRestore);
    const work = trackPlatformWork(doc, win);
    dialogFocus = installStaffDialogFocus(doc, getActiveOverlayRoots);
    state.observer = new MutationObserverCtor(() => {
      work.prune();
      dialogFocus.repair();
      scheduleSync();
    });
    state.observer.observe(doc.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "class", "style", "aria-hidden", "open"],
    });
    win.footballScienceOverlayStability = {
      // A dialog can open while a deployment check is awaiting its response,
      // before the next animation frame has applied the background scroll lock.
      hasActiveOverlay: () => hasActivePlatformOverlay({ document: doc, rootSelectors, win }),
      hasActiveWork: work.active,
      capture: rememberScroll,
      captureWorkspace: rememberWorkspaceScroll,
      getBackgroundScroller: getContentScroller,
      prepareWorkspaceRestore,
      restore: restoreScrollPositions,
      restoreWorkspace: restoreWorkspaceScroll,
      sync,
    };
    sync();
    return true;
  }

  return {
    install,
    state,
  };
}

export function installPlatformOverlayStability(options = {}) {
  return createPlatformOverlayStabilityInstaller(options).install();
}
