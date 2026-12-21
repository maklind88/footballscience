export function createPresentationSlideDrag(editor) {
  const { state, view } = editor;

  function getSlideDropTarget(event) {
    const directTab = event.target.closest?.("[data-presentation-slide-tab]");
    const nav = directTab?.closest?.(".presentation-slide-tabs") || event.target.closest?.(".presentation-slide-tabs");
    if (!nav) {
      return null;
    }
    const tabs = Array.from(nav.querySelectorAll("[data-presentation-slide-tab]"));
    let tab = directTab;
    let side = "before";
    if (tab) {
      const rect = tab.getBoundingClientRect();
      side = event.clientX < rect.left + rect.width / 2 ? "before" : "after";
    } else {
      tab =
        tabs.find((candidate) => {
          const rect = candidate.getBoundingClientRect();
          return event.clientX < rect.left + rect.width / 2;
        }) || tabs[tabs.length - 1];
      if (tab) {
        const rect = tab.getBoundingClientRect();
        const isAfterLastTab = tab === tabs[tabs.length - 1] && event.clientX >= rect.left + rect.width / 2;
        side = isAfterLastTab ? "after" : "before";
      }
    }
    if (!tab) {
      return null;
    }
    const index = Number(tab.dataset.presentationSlideIndex);
    const slide = state.dragSlideModel?.slides[index];
    if (!Number.isInteger(index) || !slide || slide.readOnly) {
      return null;
    }
    return {
      insertIndex: side === "after" ? index + 1 : index,
      side,
      tab,
    };
  }

  function clearSlideDropIndicators() {
    view.root
      ?.querySelectorAll?.("[data-presentation-slide-tab].is-drop-before, [data-presentation-slide-tab].is-drop-after")
      .forEach((tab) => {
        tab.classList.remove("is-drop-before", "is-drop-after");
      });
  }

  function clearSlideDragState() {
    state.dragSlideIndex = null;
    state.dragSlideModel = null;
    state.slideDropTarget = null;
    clearSlideDropIndicators();
    view.root?.querySelectorAll?.("[data-presentation-slide-tab].is-dragging").forEach((tab) => {
      tab.classList.remove("is-dragging");
    });
    view.root?.querySelector?.(".presentation-slide-tabs")?.classList.remove("is-reordering");
    if (view.pendingDragRender) editor.stage.render();
  }

  function updateSlideDropIndicator(event) {
    const target = getSlideDropTarget(event);
    if (!target || state.dragSlideIndex === null) {
      clearSlideDropIndicators();
      state.slideDropTarget = null;
      return null;
    }
    const targetKey = `${target.insertIndex}:${target.side}`;
    if (state.slideDropTarget === targetKey) {
      return target;
    }
    clearSlideDropIndicators();
    state.slideDropTarget = targetKey;
    const isCurrentPosition =
      target.insertIndex === state.dragSlideIndex || target.insertIndex === state.dragSlideIndex + 1;
    if (!isCurrentPosition) {
      target.tab.classList.add(target.side === "after" ? "is-drop-after" : "is-drop-before");
    }
    return target;
  }

  function handleSlideDragStart(event) {
    if (!state.isOpen || state.presenting || !view.root?.contains(event.target)) {
      return;
    }
    const tab = event.target.closest("[data-presentation-slide-tab]");
    if (!tab) {
      return;
    }
    const index = Number(tab.dataset.presentationSlideIndex);
    if (!Number.isInteger(index) || tab.dataset.presentationSlideReadOnly === "true") {
      return;
    }
    state.dragSlideModel = view.renderedModel;
    if (!state.dragSlideModel?.slides[index]) return;
    state.slideDropTarget = null;
    state.dragSlideIndex = index;
    tab.classList.add("is-dragging");
    tab.closest(".presentation-slide-tabs")?.classList.add("is-reordering");
    event.dataTransfer?.setData?.("text/plain", String(index));
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
    }
  }

  function handleSlideDragOver(event) {
    if (state.dragSlideIndex === null || state.presenting || !view.root?.contains(event.target)) {
      return;
    }
    const target = updateSlideDropIndicator(event);
    if (!target) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
  }

  function handleSlideDrop(event) {
    if (state.dragSlideIndex === null || state.presenting || !view.root?.contains(event.target)) {
      return;
    }
    const target = getSlideDropTarget(event);
    if (!target) {
      return;
    }
    event.preventDefault();
    const from = Number(event.dataTransfer?.getData?.("text/plain") || state.dragSlideIndex);
    const didReorder = editor.order.reorderSlides(from, target.insertIndex);
    if (!didReorder) {
      clearSlideDragState();
    }
  }

  function handleSlideDragEnd(event) {
    if (!state.isOpen || !view.root?.contains(event.target)) {
      return;
    }
    clearSlideDragState();
  }

  return {
    clearSlideDragState, handleSlideDragStart, handleSlideDragOver, handleSlideDrop,
    handleSlideDragEnd,
  };
}
