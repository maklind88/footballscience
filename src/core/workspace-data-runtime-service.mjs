import { mergeScheduleStatePreservingLocalUi, normalizeScheduleVisibleEventTypes, scheduleOverviewSpanOptions } from "../modules/schedule/schedule-state.mjs";
import { normalizeScoutingDatabaseFilters } from "../modules/scouting/scouting-state.mjs";
import { scoutingShadowSlots, scoutingTabs } from "../modules/scouting/scouting-defaults.mjs";

export function createWorkspaceDataRuntimeService(deps = {}) {
  const win = deps.win ?? globalThis.window ?? {};
  const ui = deps.ui ?? {};
  const call = (name, ...args) => deps[name]?.(...args);

  let periodizationMultiSelectOpenField = "";
  let periodizationDayOverlayOpen = false;
  let periodizationDayOverlayMode = "view";

  const getPeriodizationState = () => call("getPeriodizationState") || null;
  const setPeriodizationState = (nextState) => call("setPeriodizationState", nextState);
  const getScheduleState = () => call("getScheduleState") || null;
  const setScheduleState = (nextState) => call("setScheduleState", nextState);
  const getScoutingState = () => call("getScoutingState") || null;
  const setScoutingState = (nextState) => call("setScoutingState", nextState);
  const getTransferRoomState = () => call("getTransferRoomState") || null;
  const setTransferRoomState = (nextState) => call("setTransferRoomState", nextState);
  const getTransferRoomRuntime = () => call("getTransferRoomRuntime") || null;

  function usesTabView(key) {
    const bridge = win.footballScienceCentralState;
    return bridge?.isCentralKey?.(key) && bridge.getStatus?.()?.localDev !== true;
  }

  // Use the same allowlist in both directions. No observations, plans, events,
  // board contents or rejected edits belong to navigation preferences.
  function viewFields(key, state) {
    const fields = {};
    if (key === deps.scoutingStorageKey) {
      if (scoutingTabs.some(tab => tab.id === state.activeTab)) fields.activeTab = state.activeTab;
      if (state.databaseFilters) fields.databaseFilters = normalizeScoutingDatabaseFilters(state.databaseFilters);
      for (const field of ["selectedRecordId", "databaseExpandedRecordId", "profileTab", "profileRoleProfileId", "profileSpiderSeasonMode", "profileSpiderSeasonValue"]) {
        if (typeof state[field] === "string") fields[field] = state[field].slice(0, 160);
      }
      const selectedSlotId = state.shadowXi?.selectedSlotId;
      if (selectedSlotId === "" || scoutingShadowSlots.some(slot => slot.id === selectedSlotId)) fields.shadowXi = { selectedSlotId };
      return fields;
    }
    if (typeof state.selectedDate === "string" && call("isDateValueInYear", state.selectedDate)) fields.selectedDate = state.selectedDate;
    if (Number.isInteger(state.selectedYear) && state.selectedYear >= 1000 && state.selectedYear <= 9999) fields.selectedYear = state.selectedYear;
    if (Number.isInteger(state.selectedMonthIndex) && state.selectedMonthIndex >= 0 && state.selectedMonthIndex <= 11) fields.selectedMonthIndex = state.selectedMonthIndex;
    if (key === deps.scheduleStorageKey) {
      if (scheduleOverviewSpanOptions.includes(state.overviewSpan)) fields.overviewSpan = state.overviewSpan;
      if (Array.isArray(state.visibleEventTypes)) fields.visibleEventTypes = normalizeScheduleVisibleEventTypes(state.visibleEventTypes);
    }
    return fields;
  }

  function restoreTabView(key, state) {
    if (!usesTabView(key)) return state;
    try {
      const scope = win.footballScienceCentralState.getReadScope?.();
      if (!scope) return state;
      const view = JSON.parse(win.sessionStorage?.getItem(key + ":view-v1") || "null");
      if (view?.scope !== scope) return state;
      const fields = viewFields(key, view);
      if (fields.shadowXi) fields.shadowXi = { ...state.shadowXi, ...fields.shadowXi };
      return { ...state, ...fields };
    } catch { return state; }
  }

  function storeWorkspaceState(key, state, options) {
    const viewOnly = options.syncCentral === false;
    if (!viewOnly) win.localStorage.setItem(key, JSON.stringify(state));
    if (usesTabView(key)) {
      try {
        const scope = win.footballScienceCentralState.getReadScope?.();
        if (scope) win.sessionStorage?.setItem(key + ":view-v1", JSON.stringify({ scope, ...viewFields(key, state) }));
      } catch {
        call("logEvent", "Workspace selection kept in memory; browser preferences could not be updated.");
      }
      if (viewOnly) return { viewOnly: true };
    } else if (viewOnly) {
      if (key === deps.scheduleStorageKey) {
        // Standalone navigation cannot smuggle rejected edits into storage.
        const saved = win.localStorage.getItem(key);
        if (saved) call("rawDataSafetySetItem", key, mergeScheduleStatePreservingLocalUi(JSON.stringify(state), saved));
      } else {
        call("rawDataSafetySetItem", key, JSON.stringify(state), { preservePendingObject: key === deps.scoutingStorageKey });
      }
    }
  }

  function normalizeReadCache(key, raw, state) {
    if (usesTabView(key)) return;
    const value = JSON.stringify(state);
    if (raw !== value) call("rawDataSafetySetItem", key, value, {
      normalizeView: true, preservePendingObject: key === deps.scoutingStorageKey,
    });
  }

  function getPeriodizationDay(dateValue) {
    return call("getPeriodizationDayFromState", dateValue, getPeriodizationState());
  }

  function ensurePeriodizationState() {
    let state = getPeriodizationState();
    if (!state) {
      state = readPeriodizationState();
      setPeriodizationState(state);
    }
    return state;
  }

  function writePeriodizationDay(dateValue, patch = {}, shouldRender = true) {
    const state = getPeriodizationState();
    if (!state || !call("isDateValueInYear", dateValue) || !call("canEditPeriodizationWorkspace")) {
      return false;
    }
    const previousDay = getPeriodizationDay(dateValue);
    const nextDay = call("normalizePeriodizationDay", {
      ...previousDay,
      ...patch,
    });
    const fieldUpdatedAtKey = deps.periodizationFieldUpdatedAtKey;
    const fieldUpdatedAt = {
      ...(previousDay[fieldUpdatedAtKey] || {}),
      ...(nextDay[fieldUpdatedAtKey] || {}),
    };
    const now = new Date().toISOString();
    Object.keys(patch || {}).forEach((key) => {
      if (deps.periodizationTrackedFields?.has(key)) {
        fieldUpdatedAt[key] = now;
      }
    });
    if (Object.keys(fieldUpdatedAt).length) {
      nextDay[fieldUpdatedAtKey] = fieldUpdatedAt;
    }
    const previous = state.days[dateValue];
    state.days[dateValue] = nextDay;
    if (!writePeriodizationState()) {
      if (previous) state.days[dateValue] = previous;
      else delete state.days[dateValue];
      return false;
    }
    if (shouldRender) {
      call("renderPeriodizationWorkspace");
    }
    return true;
  }

  function selectPeriodizationDate(dateValue, shouldOpenOverlay = true, overlayMode = "view") {
    const state = getPeriodizationState();
    if (!state || !call("isDateValueInYear", dateValue)) {
      return;
    }
    const date = call("parseScheduleDateValue", dateValue);
    const safeOverlayMode = overlayMode === "edit" && !call("canEditPeriodizationWorkspace") ? "view" : overlayMode;
    state.selectedDate = dateValue;
    state.selectedYear = date.getFullYear();
    state.selectedMonthIndex = date.getMonth();
    periodizationDayOverlayOpen = shouldOpenOverlay;
    periodizationDayOverlayMode = safeOverlayMode;
    writePeriodizationState({ syncCentral: false });
    call("renderPeriodizationWorkspace");
  }

  function openPeriodizationDateForDashboard(dateValue) {
    ensurePeriodizationState();
    if (dateValue && call("isDateValueInYear", dateValue)) {
      const state = getPeriodizationState();
      const date = call("parseScheduleDateValue", dateValue);
      state.selectedDate = dateValue;
      state.selectedYear = date.getFullYear();
      state.selectedMonthIndex = date.getMonth();
      periodizationDayOverlayOpen = true;
      periodizationDayOverlayMode = "view";
      writePeriodizationState({ syncCentral: false });
    }
  }

  function setPeriodizationStateStorageValue(state = getPeriodizationState(), options = {}) {
    return storeWorkspaceState(deps.periodizationStorageKey, state, options);
  }

  function readPeriodizationState() {
    try {
      const raw = win.localStorage.getItem(deps.periodizationStorageKey);
      const state = raw ? call("clonePeriodizationState", JSON.parse(raw)) : call("clonePeriodizationState", deps.defaultPeriodizationState);
      try {
        normalizeReadCache(deps.periodizationStorageKey, raw, state);
      } catch {
        call("logEvent", "Periodization data loaded; the browser cache could not be updated.");
      }
      return restoreTabView(deps.periodizationStorageKey, state);
    } catch {
      const state = call("clonePeriodizationState", deps.defaultPeriodizationState);
      try {
        normalizeReadCache(deps.periodizationStorageKey, null, state);
      } catch {}
      return restoreTabView(deps.periodizationStorageKey, state);
    }
  }

  function writePeriodizationState(options = {}) {
    const state = getPeriodizationState();
    if (!state) {
      return;
    }
    try {
      setPeriodizationStateStorageValue(state, options);
      return true;
    } catch {
      call("logEvent", "Periodization settings could not be written to local storage.");
      return false;
    }
  }

  function setPeriodizationMonth(monthIndex, year) {
    const state = getPeriodizationState();
    if (!state || !Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
      return;
    }
    const monthStart = new Date(year ?? state.selectedYear ?? deps.periodizationYear, monthIndex, 1);
    if (!call("isDateValueInYear", call("formatScheduleDateValue", monthStart))) return;
    periodizationDayOverlayOpen = false;
    periodizationDayOverlayMode = "view";
    state.selectedYear = monthStart.getFullYear();
    state.selectedMonthIndex = monthIndex;
    const selectedDate = call("parseScheduleDateValue", state.selectedDate);
    if (selectedDate.getFullYear() !== state.selectedYear || selectedDate.getMonth() !== monthIndex) {
      state.selectedDate = call("formatScheduleDateValue", monthStart);
    }
    writePeriodizationState({ syncCentral: false });
    if (call("getActiveWorkspaceId") === "periodization") {
      call("renderPeriodizationWorkspace");
    }
  }

  function shiftPeriodizationMonth(delta) {
    const state = getPeriodizationState();
    if (!state) {
      return;
    }
    const next = new Date(state.selectedYear ?? deps.periodizationYear, state.selectedMonthIndex + delta, 1);
    setPeriodizationMonth(next.getMonth(), next.getFullYear());
  }

  function scrollPeriodizationDateIntoView(dateValue, options = {}) {
    if (!ui.periodizationBoard || !dateValue) {
      return;
    }
    const prefersReducedMotion = win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const block = options.block || "center";
    const scrollSelectedCard = (behavior) => {
      const selectedCard = ui.periodizationBoard.querySelector(`[data-periodization-date="${dateValue}"]`);
      if (!selectedCard) {
        return null;
      }
      selectedCard.scrollIntoView({
        block,
        inline: "nearest",
        behavior,
      });
      return selectedCard;
    };
    const isCardInViewport = (card) => {
      if (!card?.getBoundingClientRect) {
        return true;
      }
      const rect = card.getBoundingClientRect();
      return rect.top >= 80 && rect.bottom <= win.innerHeight - 20;
    };
    win.requestAnimationFrame(() => {
      const selectedCard = scrollSelectedCard(options.behavior || (prefersReducedMotion ? "auto" : "smooth"));
      if (!selectedCard || options.ensure === false) {
        return;
      }
      win.setTimeout?.(() => {
        if (!isCardInViewport(selectedCard)) {
          scrollSelectedCard("auto");
        }
      }, Number(options.ensureDelayMs ?? 120));
    });
  }

  function jumpPeriodizationToToday() {
    ensurePeriodizationState();
    const state = getPeriodizationState();
    if (!state) {
      return;
    }
    const today = new Date();
    const todayDateValue = call("formatScheduleDateValue", today);
    periodizationDayOverlayOpen = false;
    periodizationDayOverlayMode = "view";
    const nextState = call("clonePeriodizationState", {
      ...state,
      selectedYear: today.getFullYear(),
      selectedMonthIndex: today.getMonth(),
      selectedDate: todayDateValue,
      days: state?.days ?? {},
    });
    setPeriodizationState(nextState);
    writePeriodizationState({ syncCentral: false });
    if (call("getActiveWorkspaceId") === "periodization") {
      call("renderPeriodizationWorkspace");
      scrollPeriodizationDateIntoView(todayDateValue);
    }
  }

  function mergeImportedNccSchedule(state) {
    return call("mergeImportedScheduleEvents", state, {
      importVersion: deps.importedNccScheduleVersion,
      events: deps.importedNccScheduleEvents,
    });
  }

  function setScheduleStateStorageValue(state = getScheduleState(), options = {}) {
    return storeWorkspaceState(deps.scheduleStorageKey, state, options);
  }

  function readScheduleState() {
    try {
      const raw = win.localStorage.getItem(deps.scheduleStorageKey);
      const state = raw ? call("cloneScheduleState", JSON.parse(raw)) : call("cloneScheduleState", deps.defaultScheduleState);
      const mergedState = mergeImportedNccSchedule(state);
      try {
        normalizeReadCache(deps.scheduleStorageKey, raw, mergedState);
      } catch {
        call("logEvent", "Schedule data loaded; the browser cache could not be updated.");
      }
      return restoreTabView(deps.scheduleStorageKey, mergedState);
    } catch {
      return restoreTabView(deps.scheduleStorageKey, mergeImportedNccSchedule(deps.defaultScheduleState));
    }
  }

  function ensureScheduleState() {
    let state = getScheduleState();
    if (!state) {
      state = readScheduleState();
      setScheduleState(state);
    }
    return state;
  }

  function writeScheduleState(options = {}) {
    const state = getScheduleState();
    if (!state) {
      return false;
    }
    try {
      setScheduleStateStorageValue(state, options);
      return true;
    } catch {
      call("logEvent", "Schedule could not be written to local storage.");
      return false;
    }
  }

  function setScoutingStateStorageValue(state = getScoutingState(), options = {}) {
    return storeWorkspaceState(deps.scoutingStorageKey, state, options);
  }

  function readScoutingState() {
    try {
      const raw = win.localStorage.getItem(deps.scoutingStorageKey);
      const state = raw ? call("cloneScoutingState", JSON.parse(raw)) : call("cloneScoutingState", deps.defaultScoutingState);
      const viewState = restoreTabView(deps.scoutingStorageKey, state);
      const nextState = call("getActiveWorkspaceId") === "scouting" ? call("preserveScoutingTransientUiState", viewState, getScoutingState()) : viewState;
      try {
        normalizeReadCache(deps.scoutingStorageKey, raw, nextState);
      } catch {
        call("logEvent", "Scouting data loaded; the browser cache could not be updated.");
      }
      return nextState;
    } catch {
      const state = call("cloneScoutingState", deps.defaultScoutingState);
      return restoreTabView(deps.scoutingStorageKey, state);
    }
  }

  function writeScoutingState(options = {}) {
    const state = getScoutingState();
    if (!state) {
      return;
    }
    try {
      return setScoutingStateStorageValue(state, options);
    } catch {
      call("logEvent", "Scouting could not be written to local storage.");
    }
  }

  function ensureScoutingState() {
    let state = getScoutingState();
    if (!state) {
      state = readScoutingState();
      setScoutingState(state);
    }
    return state;
  }

  function readTransferRoomState() {
    return getTransferRoomRuntime()?.readState();
  }

  function ensureTransferRoomState() {
    return getTransferRoomRuntime()?.ensureState();
  }

  function syncTransferRoomLinkedState(options = {}) {
    if (!call("getPlayerProfilesState")) {
      call("setPlayerProfilesState", call("readPlayerProfilesState"));
    }
    ensureScoutingState();
    const nextState = ensureTransferRoomState();
    setTransferRoomState(nextState);
    if (options.render && call("getActiveWorkspaceId") === "transfer-room" && !call("shouldDeferCentralizedAppStateReload")) {
      call("renderTransferRoomWorkspace");
    }
    return getTransferRoomState();
  }

  function canUserAccessTransferRoom(user = call("getCurrentPlatformUser")) {
    return Boolean(getTransferRoomRuntime()?.canAccess(user));
  }

  function canUserEditTransferRoom(user = call("getCurrentPlatformUser")) {
    return Boolean(getTransferRoomRuntime()?.canAccess(user));
  }

  function addTransferRoomTargetFromScoutingSnapshot(snapshot = {}, options = {}) {
    return getTransferRoomRuntime()?.addTargetFromScoutingSnapshot(snapshot, options);
  }

  return {
    addTransferRoomTargetFromScoutingSnapshot,
    canUserAccessTransferRoom,
    canUserEditTransferRoom,
    ensurePeriodizationState,
    ensureScheduleState,
    ensureScoutingState,
    ensureTransferRoomState,
    getPeriodizationDay,
    getPeriodizationMultiSelectOpenField: () => periodizationMultiSelectOpenField,
    getPeriodizationOverlayState: () => ({ open: periodizationDayOverlayOpen, mode: periodizationDayOverlayMode }),
    jumpPeriodizationToToday,
    mergeImportedNccSchedule,
    openPeriodizationDateForDashboard,
    readPeriodizationState,
    readScheduleState,
    readScoutingState,
    readTransferRoomState,
    scrollPeriodizationDateIntoView,
    selectPeriodizationDate,
    setPeriodizationMonth,
    setPeriodizationMultiSelectOpenField: (fieldKey = "") => {
      periodizationMultiSelectOpenField = fieldKey;
    },
    setPeriodizationOverlayMode: (mode) => {
      periodizationDayOverlayMode = mode === "edit" ? "edit" : "view";
    },
    setPeriodizationOverlayState: ({ open, mode }) => {
      periodizationDayOverlayOpen = Boolean(open);
      periodizationDayOverlayMode = mode === "edit" ? "edit" : "view";
    },
    setPeriodizationSelection: (dateValue, monthIndex) => {
      const state = getPeriodizationState();
      if (!state || !call("isDateValueInYear", dateValue)) {
        return;
      }
      state.selectedDate = dateValue;
      state.selectedYear = call("parseScheduleDateValue", dateValue).getFullYear();
      state.selectedMonthIndex = Number.isInteger(monthIndex)
        ? monthIndex
        : call("parseScheduleDateValue", dateValue).getMonth();
    },
    setPeriodizationStateStorageValue,
    setScheduleStateStorageValue,
    setScoutingStateStorageValue,
    shiftPeriodizationMonth,
    syncTransferRoomLinkedState,
    writePeriodizationDay,
    writePeriodizationState,
    writeScheduleState,
    writeScoutingState,
  };
}
