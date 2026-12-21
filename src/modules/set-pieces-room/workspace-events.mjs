import {
  SET_PIECES_ONBOARDING_KEY, setPieceOpponentColors, DEFAULT_SET_PIECE_OPPONENT_COLOR,
  setPieceSubPhaseOptions,
} from "./constants.mjs";
import { clearSetPieceLibraryFilters, updateSetPieceLibraryFilter } from "./library-filters.mjs";
import { createSetPiecePlayerLabelMap } from "./player-labels.mjs";
import { createSetPieceAssignmentController } from "./assignment-controller.mjs";
import { createSetPiecePlayerMarkerMenuController } from "./player-marker-menu.mjs";

export function createWorkspaceEventBinder({
  root, win, documentRef, preferenceStorage, ui, getContext, getRoster,
  canEdit, commit, undo, redo, render, renderBoardOnly, resolveSaveReview, setNotice,
  playback, playActions, presentation, boardInteractions,
}) {
  let bound = false;

  function setInspectorOpen(open) {
    ui.inspectorCollapsed = !open;
    render();
    if (!open) {
      win.requestAnimationFrame?.(() => root?.querySelector?.('[data-set-piece-action="toggle-inspector"]')?.focus?.());
    }
  }

  function dismissOnboarding() {
    ui.onboardingOpen = false;
    try {
      preferenceStorage?.setItem?.(SET_PIECES_ONBOARDING_KEY, "dismissed");
    } catch {
      // The introduction still closes when browser storage is unavailable.
    }
    render();
    win.requestAnimationFrame?.(() => root?.querySelector?.('[data-set-piece-tool="select"]')?.focus?.());
  }

  function handleAction(action) {
    const actions = {
      "new-play": playActions.createNewPlay,
      "duplicate-play": playActions.duplicateCurrentPlay,
      "delete-play": playActions.deleteCurrentPlay,
      "add-variant": playActions.addVariant,
      "delete-variant": playActions.deleteVariant,
      "add-phase": playActions.addPhase,
      "delete-phase": playActions.deletePhase,
      "move-phase-left": () => playActions.movePhase(-1),
      "move-phase-right": () => playActions.movePhase(1),
      "previous-phase": () => playActions.selectAdjacentPhase(-1),
      "next-phase": () => playActions.selectAdjacentPhase(1),
      "previous-variant": () => playActions.selectAdjacentVariant(-1),
      "next-variant": () => playActions.selectAdjacentVariant(1),
      "restart-playback": playActions.restartPlayback,
      "toggle-play": () => playback.toggle(),
      stop: () => playback.stop(),
      "toggle-loop": () => playback.setLoop(!ui.loopPlayback),
      undo,
      redo,
      "delete-selection": playActions.deleteSelection,
      presentation: () => (ui.presentationMode ? presentation.setWorkspaceMode(false) : presentation.enterPresentationMode()),
      "edit-mode": () => presentation.setWorkspaceMode(false),
      "present-mode": presentation.enterPresentationMode,
      "toggle-fullscreen": presentation.toggleFullscreen,
      "add-to-team-meeting": presentation.addCurrentVariantToTeamMeeting,
      "dismiss-notice": () => setNotice(""),
      "dismiss-onboarding": dismissOnboarding,
      "toggle-library": () => setLibraryOpen(!ui.libraryOpen),
      "close-library": () => setLibraryOpen(false),
      "toggle-library-filters": () => setLibraryFiltersOpen(!ui.libraryFiltersOpen),
      "clear-library-filters": clearLibraryFilters,
      "toggle-inspector": () => setInspectorOpen(ui.inspectorCollapsed),
      "close-inspector": () => setInspectorOpen(false),
      "show-assignments": () => assignmentController.showOverview(true),
      "show-plan": () => assignmentController.showOverview(false),
    };
    actions[action]?.();
  }

  function setLibraryOpen(open) {
    ui.libraryOpen = Boolean(open) && !ui.presentationMode;
    if (!ui.libraryOpen) ui.libraryFiltersOpen = false;
    render();
    const focusTarget = ui.libraryOpen ? "[data-set-piece-search]" : '[data-set-piece-action="toggle-library"]';
    win.requestAnimationFrame?.(() => root?.querySelector?.(focusTarget)?.focus?.());
  }

  function setLibraryFiltersOpen(open) {
    ui.libraryFiltersOpen = Boolean(open) && ui.libraryOpen;
    render();
    const focusTarget = ui.libraryFiltersOpen
      ? "[data-set-piece-library-filter-group]"
      : '[data-set-piece-action="toggle-library-filters"]';
    win.requestAnimationFrame?.(() => root?.querySelector?.(focusTarget)?.focus?.());
  }

  function clearLibraryFilters() {
    ui.libraryFilters = clearSetPieceLibraryFilters();
    ui.libraryFiltersOpen = true;
    render();
    win.requestAnimationFrame?.(() => root?.querySelector?.("[data-set-piece-library-filter-group]")?.focus?.());
  }

  function updateField(scope, field, rawValue) {
    const { play, variant, phase } = getContext();
    if (!play || !variant || !phase) return;
    if (scope === "element" && field === "role") {
      const element = phase.elements.find((item) => ui.selectedElementIds.has(item.id));
      if (element?.kind === "home-player") return assignmentController.updateRole(element.id, rawValue);
    }
    commit(() => {
      const numericFields = new Set(["durationMs", "holdMs", "delayMs", "rotation", "curve", "fontSize"]);
      let value = numericFields.has(field) ? Number(rawValue) : rawValue;
      if (scope === "play") play[field] = value;
      if (scope === "variant") variant[field] = value;
      if (scope === "phase") phase[field] = value;
      if (scope === "element") {
        const element = phase.elements.find((item) => ui.selectedElementIds.has(item.id));
        if (!element) return;
        if (element.kind === "opponent" && field === "label") {
          value = String(Math.min(99, Math.max(1, Math.round(Number(rawValue) || 1))));
        }
        if (element.kind === "opponent" && field === "opponentColor") {
          value = setPieceOpponentColors.has(rawValue) ? rawValue : DEFAULT_SET_PIECE_OPPONENT_COLOR;
        }
        if (field === "showNumber") value = Boolean(rawValue);
        element[field] = value;
        if (field === "profileId") {
          const roster = getRoster();
          const label = createSetPiecePlayerLabelMap(roster.map((entry) => entry.player)).get(String(value)) || "P";
          const phaseIndex = variant.phases.findIndex((item) => item.id === phase.id);
          variant.phases.slice(phaseIndex).forEach((item) => {
            const linked = item.elements.find((candidate) => candidate.id === element.id);
            if (linked) Object.assign(linked, { profileId: value, label });
          });
        }
        if (element.kind === "opponent" && ["label", "showNumber", "opponentColor"].includes(field)) {
          variant.phases.forEach((item) => {
            const linked = item.elements.find((candidate) => candidate.id === element.id);
            if (linked) linked[field] = value;
          });
        }
      }
      if (scope === "drawing") {
        const drawing = phase.drawings.find((item) => item.id === ui.selectedDrawingId);
        if (drawing) drawing[field] = value;
      }
    });
  }

  function filterPlayerPickerOptions(value = "") {
    const query = String(value).trim().toLowerCase();
    root.querySelectorAll?.("[data-set-piece-roster-toggle]").forEach((button) => {
      button.hidden = Boolean(query) && !String(button.textContent || "").toLowerCase().includes(query);
    });
  }

  function handleClick(event) {
    const reviewButton = event.target.closest?.("[data-set-piece-review]");
    if (reviewButton) return resolveSaveReview(reviewButton);
    if (playerMarkerMenu.handleClick(event)) return;
    if (!event.target.closest?.("[data-set-piece-pitch]")) boardInteractions.resetSelectionActivation();
    const openPresentationVariantMenu = root.querySelector?.(".spr-present-variant-menu[open]");
    if (openPresentationVariantMenu && !event.target.closest?.(".spr-present-variant-menu")) {
      openPresentationVariantMenu.removeAttribute("open");
    }
    const action = event.target.closest?.("[data-set-piece-action]")?.dataset.setPieceAction;
    if (action) return handleAction(action);
    const playId = event.target.closest?.("[data-set-piece-play-id]")?.dataset.setPiecePlayId;
    if (playId) return playActions.selectPlay(playId);
    const variantId = event.target.closest?.("[data-set-piece-variant-id]")?.dataset.setPieceVariantId;
    if (variantId) return playActions.selectVariant(variantId);
    const phaseId = event.target.closest?.("[data-set-piece-phase-id]")?.dataset.setPiecePhaseId;
    if (phaseId) return playActions.selectPhase(phaseId);
    const assignmentScope = event.target.closest?.("[data-set-piece-assignment-scope]")?.dataset.setPieceAssignmentScope;
    if (assignmentScope) return assignmentController.setScope(assignmentScope);
    const assignmentTarget = event.target.closest?.("[data-set-piece-assign-player]");
    if (assignmentTarget) return assignmentController.assignPlayer(
      assignmentTarget.dataset.setPieceSlotId,
      assignmentTarget.dataset.setPieceAssignPlayer || ""
    );
    const assignmentSlotId = event.target.closest?.("[data-set-piece-select-slot]")?.dataset.setPieceSelectSlot;
    if (assignmentSlotId) return assignmentController.selectSlot(assignmentSlotId);
    const rosterTarget = event.target.closest?.("[data-set-piece-roster-toggle]");
    const rosterId = rosterTarget?.dataset.setPieceRosterToggle;
    if (rosterId) {
      const searchQuery = root.querySelector?.("[data-set-piece-player-search]")?.value || "";
      const scrollTop = rosterTarget.closest?.(".spr-player-menu-list")?.scrollTop || 0;
      const result = boardInteractions.toggleRosterPlayer(rosterId);
      const picker = root.querySelector?.("[data-set-piece-player-picker]");
      if (picker) {
        picker.open = true;
        const search = picker.querySelector?.("[data-set-piece-player-search]");
        if (search) search.value = searchQuery;
        filterPlayerPickerOptions(searchQuery);
        const list = picker.querySelector?.(".spr-player-menu-list");
        if (list) list.scrollTop = scrollTop;
        picker.querySelector?.(`[data-set-piece-roster-toggle="${CSS.escape(rosterId)}"]`)?.focus?.();
      }
      return result;
    }
    const tool = event.target.closest?.("[data-set-piece-tool]")?.dataset.setPieceTool;
    if (tool) {
      if (tool === "home-player") {
        ui.activeTool = "select";
        ui.selectedDrawingIds.clear();
        ui.selectedDrawingId = "";
        render();
        const picker = root.querySelector?.("[data-set-piece-player-picker]");
        if (picker) {
          picker.open = true;
          picker.querySelector?.("summary")?.focus?.();
        }
        return;
      }
      ui.activeTool = tool;
      ui.selectedDrawingIds.clear();
      ui.selectedDrawingId = "";
      render();
    }
  }

  function handleInspectorPointerDown(event) {
    if (event.button !== 0 || event.isPrimary === false) return;
    const action = event.target.closest?.("[data-set-piece-action]")?.dataset.setPieceAction;
    if (!["close-inspector", "toggle-inspector"].includes(action)) return;
    const shouldOpen = action === "toggle-inspector" ? ui.inspectorCollapsed : false;
    const activeField = documentRef?.activeElement;
    if (root?.contains?.(activeField) && activeField?.matches?.("input, textarea, select")) activeField.blur?.();
    setInspectorOpen(shouldOpen);
    event.preventDefault();
  }

  function handleInput(event) {
    const target = event.target;
    if (target.matches?.("[data-set-piece-search]")) {
      ui.searchQuery = target.value;
      render();
      const search = root.querySelector("[data-set-piece-search]");
      search?.focus();
      search?.setSelectionRange?.(ui.searchQuery.length, ui.searchQuery.length);
      return;
    }
    if (target.matches?.("[data-set-piece-player-search]")) {
      filterPlayerPickerOptions(target.value);
      return;
    }
    if (target.matches?.("[data-set-piece-scrubber]")) {
      playback.seek(target.value);
      return;
    }
    const { play, variant, phase } = getContext();
    if (target.dataset?.setPiecePlayField === "title" && play) {
      root.querySelector(`[data-set-piece-play-title="${CSS.escape(play.id)}"]`)?.replaceChildren(target.value || "Untitled set piece");
      root.querySelector('[data-set-piece-live-text="play-title"]')?.replaceChildren(target.value || "Untitled set piece");
    }
    if (target.dataset?.setPieceVariantField === "title" && variant) {
      root.querySelector(`[data-set-piece-variant-select] option[value="${CSS.escape(variant.id)}"]`)?.replaceChildren(target.value || "Untitled variant");
      root.querySelector('[data-set-piece-live-text="variant-title"]')?.replaceChildren(target.value || "Untitled variant");
    }
    if (target.dataset?.setPiecePhaseField === "title" && phase) {
      root.querySelector(`[data-set-piece-phase-title="${CSS.escape(phase.id)}"]`)?.replaceChildren(target.value || "Untitled phase");
      root.querySelector('[data-set-piece-live-text="phase-title"]')?.replaceChildren(target.value || "Untitled phase");
    }
  }

  function handleChange(event) {
    const target = event.target;
    if (target.matches?.("[data-set-piece-library-filter-group]")) {
      ui.libraryFilters = updateSetPieceLibraryFilter(
        ui.libraryFilters,
        target.dataset.setPieceLibraryFilterGroup,
        target.dataset.setPieceLibraryFilterValue,
        target.checked
      );
      render();
      const selector = `[data-set-piece-library-filter-group="${CSS.escape(target.dataset.setPieceLibraryFilterGroup)}"][data-set-piece-library-filter-value="${CSS.escape(target.dataset.setPieceLibraryFilterValue)}"]`;
      win.requestAnimationFrame?.(() => root?.querySelector?.(selector)?.focus?.());
      return;
    }
    if (target.matches?.("[data-set-piece-sub-phase]")) {
      const { play } = getContext();
      if (!play) return;
      const value = target.dataset.setPieceSubPhase;
      const selected = new Set(play.subPhases || []);
      if (!target.checked && selected.size === 1 && selected.has(value)) {
        render();
        return;
      }
      commit(() => {
        if (target.checked) selected.add(value);
        else selected.delete(value);
        play.subPhases = setPieceSubPhaseOptions
          .map((option) => option.value)
          .filter((optionValue) => selected.has(optionValue));
      });
      return;
    }
    if (target.matches?.("[data-set-piece-present-variant], [data-set-piece-variant-select]")) return playActions.selectVariant(target.value);
    if (target.matches?.("[data-set-piece-playback-speed]")) playback.setSpeed(target.value);
    if (target.matches?.("[data-set-piece-ghost]")) {
      ui.showGhost = target.checked;
      renderBoardOnly();
    }
    if (target.matches?.("[data-set-piece-pitch-guides]")) {
      ui.showPitchGuides = target.checked;
      renderBoardOnly();
    }
    if (target.matches?.("[data-set-piece-layer]")) {
      if (target.checked) ui.layers.add(target.dataset.setPieceLayer);
      else ui.layers.delete(target.dataset.setPieceLayer);
      renderBoardOnly();
    }
    for (const scope of ["play", "variant", "phase", "element", "drawing"]) {
      const field = target.dataset?.[`setPiece${scope[0].toUpperCase()}${scope.slice(1)}Field`];
      if (field) return updateField(scope, field, target.type === "checkbox" ? target.checked : target.value);
    }
  }

  const assignmentController = createSetPieceAssignmentController({
    ui,
    getContext,
    commit,
    render,
  });

  const playerMarkerMenu = createSetPiecePlayerMarkerMenuController({
    root,
    ui,
    win,
    getContext,
    canEdit,
    render,
    setMarkerMode(mode) {
      if (!new Set(["photo", "initials"]).has(mode)) return;
      updateField("play", "playerMarkerMode", mode);
    },
    openPlayerDetails(elementId) {
      const { phase } = getContext();
      const element = phase?.elements?.find((candidate) => candidate.id === elementId && candidate.kind === "home-player");
      if (!element) return;
      ui.selectedElementIds = new Set([elementId]);
      ui.selectedDrawingIds.clear();
      ui.selectedDrawingId = "";
      ui.assignmentPickerSlotId = elementId;
      ui.showAssignments = false;
      ui.inspectorCollapsed = false;
      render();
    },
  });

  function bind() {
    if (bound || !root) return;
    bound = true;
    root.addEventListener("click", handleClick);
    root.addEventListener("input", handleInput);
    root.addEventListener("change", handleChange);
    root.addEventListener("dblclick", boardInteractions.handleDoubleClick);
    root.addEventListener("contextmenu", playerMarkerMenu.handleContextMenu);
    root.addEventListener("pointerdown", handleInspectorPointerDown);
    root.addEventListener("pointerdown", boardInteractions.handlePointerDown);
    documentRef.addEventListener("pointerdown", playerMarkerMenu.handlePointerDown);
    documentRef.addEventListener("pointermove", boardInteractions.handlePointerMove);
    documentRef.addEventListener("pointerup", boardInteractions.handlePointerUp);
    documentRef.addEventListener("pointercancel", boardInteractions.handlePointerCancel);
    documentRef.addEventListener("keydown", (event) => {
      if (playerMarkerMenu.handleKeyDown(event)) return;
      const onboarding = root?.querySelector?.("[data-set-piece-onboarding]");
      if (ui.onboardingOpen && onboarding?.getClientRects?.().length) {
        const buttons = [...(root?.querySelectorAll?.("[data-set-piece-onboarding] button:not([disabled])") || [])];
        if (event.key === "Escape") {
          event.preventDefault();
          dismissOnboarding();
          return;
        }
        if (event.key === "Tab" && buttons.length) {
          event.preventDefault();
          const activeIndex = buttons.indexOf(documentRef.activeElement);
          const nextIndex = event.shiftKey
            ? (activeIndex <= 0 ? buttons.length - 1 : activeIndex - 1)
            : (activeIndex + 1) % buttons.length;
          buttons[nextIndex].focus();
          return;
        }
      }
      if (ui.libraryOpen && event.key === "Escape") {
        event.preventDefault();
        if (ui.libraryFiltersOpen) setLibraryFiltersOpen(false);
        else setLibraryOpen(false);
        return;
      }
      const presentationVariantMenu = root.querySelector?.(".spr-present-variant-menu[open]");
      if (ui.presentationMode && presentationVariantMenu?.contains?.(event.target)) {
        if (event.key === "Escape") {
          event.preventDefault();
          presentationVariantMenu.removeAttribute("open");
          presentationVariantMenu.querySelector?.("summary")?.focus?.();
          return;
        }
        if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          const choices = Array.from(presentationVariantMenu.querySelectorAll?.(".spr-present-variant-option") || []);
          if (!choices.length) return;
          const activeIndex = Math.max(0, choices.findIndex((choice) => choice.classList.contains("is-active")));
          const focusedIndex = choices.indexOf(documentRef.activeElement);
          let nextIndex = focusedIndex < 0 ? activeIndex : focusedIndex;
          if (event.key === "ArrowUp") nextIndex = (nextIndex - 1 + choices.length) % choices.length;
          if (event.key === "ArrowDown") nextIndex = (nextIndex + 1) % choices.length;
          if (event.key === "Home") nextIndex = 0;
          if (event.key === "End") nextIndex = choices.length - 1;
          choices[nextIndex]?.focus?.();
          return;
        }
        return;
      }
      boardInteractions.handleKeyDown(event);
    });
    documentRef.addEventListener("fullscreenchange", presentation.handleFullscreenChange);
  }

  return bind;
}
