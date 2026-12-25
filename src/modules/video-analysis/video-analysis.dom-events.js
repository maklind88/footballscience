export const UNHANDLED_CLICK = Symbol("unhandled-click");

const rootContexts = new WeakMap();
const fallbackBoundRoots = new WeakSet();
const wheelBoundSurfaces = new WeakSet();

export function eventElement(event) {
  const target = event?.target;
  if (target?.nodeType === 1) return target;
  return target?.parentElement || null;
}

function contextForRoot(root) {
  return rootContexts.get(root) || {};
}

export function bindRootEventFallback(root, context = {}, handlers = {}) {
  if (!root) return;
  rootContexts.set(root, context);
  if (fallbackBoundRoots.has(root)) return;
  Object.entries(handlers).forEach(([type, handler]) => {
    if (typeof handler !== "function") return;
    root.addEventListener(type, (event) => {
      if (event.__videoAnalysisHandled) return;
      const handled = handler(event, contextForRoot(root));
      if (handled) {
        event.__videoAnalysisHandled = true;
        event.stopPropagation();
      }
    }, true);
  });
  fallbackBoundRoots.add(root);
}

function handleDirectControlEvent(event, handler) {
  if (event?.currentTarget?.disabled || typeof handler !== "function") return;
  event?.preventDefault?.();
  event.__videoAnalysisHandled = true;
  handler();
  event?.stopPropagation?.();
}

function handleDirectWheelEvent(event, root, handler) {
  if (event.__videoAnalysisHandled || typeof handler !== "function") return;
  const handled = handler(event, contextForRoot(root));
  if (!handled) return;
  event.__videoAnalysisHandled = true;
  event.stopPropagation?.();
}

export function bindPaintedVideoControls(root, actions = {}) {
  if (!root) return;
  for (const input of root.querySelectorAll("[data-clip-library-select-all][data-mixed]")) input.indeterminate = true;
  root.querySelectorAll("[data-video-analysis-video-shuttle], .video-analysis-fs-player-deck").forEach((surface) => {
    if (wheelBoundSurfaces.has(surface)) return;
    surface.addEventListener("wheel", (event) => handleDirectWheelEvent(event, root, actions.handleWheel), {
      capture: true,
      passive: false,
    });
    wheelBoundSurfaces.add(surface);
  });
  root.querySelectorAll("[data-video-analysis-load]").forEach((button) => {
    button.addEventListener("click", (event) => handleDirectControlEvent(event, () => {
      actions.openLocalVideoPicker?.(contextForRoot(root), { reconnect: button.dataset.videoAnalysisLoad === "reconnect" });
    }));
  });
  root.querySelectorAll("[data-video-analysis-restore-local-file]").forEach((button) => {
    button.addEventListener("click", (event) => handleDirectControlEvent(event, () => {
      actions.restoreLocalVideoHandle?.(contextForRoot(root), { requestPermission: true });
    }));
  });
  root.querySelectorAll("[data-video-analysis-play]").forEach((button) => {
    button.addEventListener("click", (event) => handleDirectControlEvent(event, () => {
      actions.togglePlayback?.(contextForRoot(root));
    }));
  });
  root.querySelectorAll("[data-video-analysis-prepare-playback]").forEach((button) => {
    button.addEventListener("click", (event) => handleDirectControlEvent(event, () => {
      actions.preparePlayableCopy?.(contextForRoot(root));
    }));
  });
  root.querySelectorAll("[data-video-analysis-file]").forEach((input) => {
    input.addEventListener("change", (event) => {
      event.__videoAnalysisHandled = true;
      if (input.files?.[0]) {
        actions.handleFileSelection?.(input.files[0], contextForRoot(root), { reconnect: input.dataset.videoAnalysisReconnect === "1" });
        delete input.dataset.videoAnalysisReconnect;
        input.value = "";
      }
      event.stopPropagation();
    });
  });
}
