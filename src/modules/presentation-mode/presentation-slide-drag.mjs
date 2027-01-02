import { createSlideSelection } from "./presentation-slide-selection.mjs";
import { slideDropResolver } from "./presentation-slide-reorder.mjs";

export function createPresentationSlideDrag(editor) {
  const { state, view, win, documentRef } = editor;
  let scrolling = null;
  let moving = null;
  let resolveDrop = null;
  const strip = () => view.root?.querySelector(".presentation-slide-tabs");
  const selection = createSlideSelection(strip, (active, keys) => {
    const progress = view.root.querySelector("[data-slide-jump]");
    const count = progress?.querySelector("[data-slide-selection-count]");
    if (!count) return;
    count.hidden = !active;
    count.textContent = active ? `${keys.size} selected` : "";
    progress.querySelector("#presentationPosition").hidden = active;
  });

  function clearSelection() {
    view.root?.querySelector(".presentation-reorder-notice")?.remove();
    return selection.clear();
  }

  function selectSlide(tab, event) {
    if (!tab.matches("[data-presentation-slide-tab]") || state.presenting || editor.access?.viewing()) return false;
    view.root?.querySelector(".presentation-reorder-notice")?.remove();
    return selection.click(tab, event);
  }

  function refreshSelection() {
    if (!selection.active) return;
    // Undo can restore an object selection along with the previous canvas.
    if (state.activeShapeTarget || state.activeTextTarget) selection.clear();
    else selection.refresh();
  }

  function getSlideDropTarget(nav, x) {
    // A stationary pointer can still target the original tab after the strip
    // scrolls. Find the current tab by position for both the marker and drop.
    const tabs = nav.children;
    let left = 0;
    let right = tabs.length - 1;
    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      if (x < tabs[mid].getBoundingClientRect().right) right = mid;
      else left = mid + 1;
    }
    const tab = tabs[left];
    if (!tab) return null;
    const rect = tab.getBoundingClientRect();
    return resolveDrop?.(tab, x >= rect.left + rect.width / 2);
  }

  function clearSlideDropIndicators() {
    state.slideDropTarget = null;
    view.root
      ?.querySelectorAll?.("[data-presentation-slide-tab].is-drop-before, [data-presentation-slide-tab].is-drop-after")
      .forEach((tab) => {
        tab.classList.remove("is-drop-before", "is-drop-after");
      });
  }

  function clearSlideDragState() {
    stopScrolling();
    moving = resolveDrop = null;
    state.dragSlideIndex = null;
    state.dragSlideModel = null;
    clearSlideDropIndicators();
    view.root?.querySelectorAll?.("[data-presentation-slide-tab].is-dragging").forEach((tab) => {
      tab.classList.remove("is-dragging");
      delete tab.dataset.dragCount;
    });
    view.root?.querySelector?.(".presentation-slide-tabs")?.classList.remove("is-reordering");
    if (view.pendingDragRender) editor.stage.render();
  }

  function updateSlideDropIndicator(nav, x) {
    const target = getSlideDropTarget(nav, x);
    if (!target || state.dragSlideIndex === null) {
      clearSlideDropIndicators();
      return null;
    }
    const targetKey = `${target.card.dataset.presentationSlideIndex}:${target.after}`;
    if (state.slideDropTarget === targetKey) {
      return target;
    }
    clearSlideDropIndicators();
    state.slideDropTarget = targetKey;
    target.card.classList.add(target.after ? "is-drop-after" : "is-drop-before");
    return target;
  }

  function stopScrolling() {
    if (scrolling) win.cancelAnimationFrame(scrolling.frame);
    scrolling = null;
  }

  function scrollFrame(now) {
    const { nav, x, speed, time } = scrolling;
    if (!nav.isConnected || !state.isOpen || state.presenting || state.dragSlideIndex === null) {
      stopScrolling();
      return;
    }
    const before = nav.scrollLeft;
    const elapsed = Math.max(1, Math.min(50, now - time));
    nav.scrollLeft += Math.sign(speed) * Math.ceil(Math.abs(speed) * elapsed);
    updateSlideDropIndicator(nav, x);
    if (nav.scrollLeft === before) return stopScrolling();
    scrolling.time = now;
    scrolling.frame = win.requestAnimationFrame(scrollFrame);
  }

  function updateScrolling(nav, x, y) {
    const { left, right, top, bottom, width } = nav.getBoundingClientRect();
    if (x < left || x > right || y < top || y > bottom || nav.scrollWidth <= nav.clientWidth) {
      return stopScrolling();
    }
    // Ramp up towards either edge, with a large central zone for precise drops.
    const edge = Math.min(64, width / 4);
    const speed = (Math.max(0, x - right + edge) - Math.max(0, left + edge - x)) * 0.019;
    if (!speed) return stopScrolling();
    scrolling = {
      nav, x, speed,
      time: scrolling?.time ?? win.performance.now(),
      frame: scrolling?.frame ?? win.requestAnimationFrame(scrollFrame),
    };
  }

  function handleSlideDragStart(event) {
    if (!state.isOpen || state.presenting || !view.root?.contains(event.target)) {
      return;
    }
    const tab = event.target.closest("[data-presentation-slide-tab]");
    if (!tab) {
      return;
    }
    if (!tab.draggable || !editor.order.drag.begin(tab.dataset.slideKey)) return event.preventDefault();
    const nav = tab.closest(".presentation-slide-tabs");
    view.root.querySelector(".presentation-reorder-notice")?.remove();
    if (tab.getAttribute("aria-pressed") !== "true") selection.clear();
    moving = selection.dragKeys(tab);
    resolveDrop = slideDropResolver(nav, moving);
    state.slideDropTarget = null;
    for (const card of nav.children) {
      if (moving.has(card.dataset.slideKey)) card.classList.add("is-dragging");
    }
    if (moving.size > 1) tab.dataset.dragCount = String(moving.size);
    nav.classList.add("is-reordering");
    event.dataTransfer?.setData?.("application/x-presentation-slide", tab.dataset.slideKey);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
    }
  }

  function handleSlideDragOver(event) {
    if (state.dragSlideIndex === null || state.presenting) return;
    const nav = event.target.closest?.(".presentation-slide-tabs.is-reordering");
    if (!nav || !view.root?.contains(nav)) {
      stopScrolling();
      if (state.slideDropTarget) clearSlideDropIndicators();
      return;
    }
    updateScrolling(nav, event.clientX, event.clientY);
    updateSlideDropIndicator(nav, event.clientX);
    // A pinned tab may scroll away before the next dragover. Accept the
    // strip as a destination and validate the actual tab on release.
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
  }

  function handleSlideDragLeave(event) {
    if (state.dragSlideIndex === null) return;
    const nav = event.target.closest?.(".presentation-slide-tabs.is-reordering");
    if (!nav || !view.root?.contains(nav)) return;
    const next = event.relatedTarget || documentRef.elementFromPoint(event.clientX, event.clientY);
    if (nav.contains(next)) return;
    stopScrolling();
    clearSlideDropIndicators();
  }

  function handleSlideDrop(event) {
    stopScrolling();
    if (state.dragSlideIndex === null || state.presenting || !view.root?.contains(event.target)) {
      return;
    }
    const nav = event.target.closest?.(".presentation-slide-tabs.is-reordering");
    if (!nav) return;
    event.preventDefault();
    const target = getSlideDropTarget(nav, event.clientX);
    if (!target) {
      clearSlideDragState();
      return;
    }
    const message = editor.order.drag.finish(target.card.dataset.slideKey, target.after, moving);
    if (message) {
      const notice = documentRef.createElement("div");
      notice.className = "presentation-reorder-notice";
      notice.setAttribute("role", "alert");
      notice.textContent = message;
      view.root.querySelector(".presentation-footer-nav")?.append(notice);
    }
  }

  function handleSlideDragEnd(event) {
    if (!state.isOpen || !view.root?.contains(event.target)) {
      return;
    }
    clearSlideDragState();
  }

  return {
    selectSlide, clearSelection, refreshSelection, contextKeys: selection.contextKeys,
    clearSlideDragState, handleSlideDragStart, handleSlideDragOver, handleSlideDragLeave, handleSlideDrop,
    handleSlideDragEnd,
  };
}
