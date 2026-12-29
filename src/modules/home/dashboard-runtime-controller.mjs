import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { createHomeDayController } from "./home-day-controller.mjs";
import { createHomeSeasonPicker } from "./home-season-picker.mjs";
import { clampHomeSeasonDate } from "./home-season-dates.mjs";
import { createDashboardIdentity } from "./dashboard-identity.mjs";
import { createDashboardTaskStorage } from "./dashboard-task-storage.mjs";
import { createDashboardPreferences } from "./dashboard-preferences.mjs";
import { createDashboardDialogs } from "./dashboard-dialogs.mjs";
import { createDashboardInteractions } from "./dashboard-interactions.mjs";

export const dashboardTaskStorageKey = "football-dashboard-tasks-v1";
export const dashboardTutorialPrefsStorageKey = "football-dashboard-tutorial-prefs-v1";
export const dashboardNewsSeenStorageKey = "football-dashboard-news-seen-v1";
export const dashboardNewsVersion = "home-dashboard-personal-todo-v2";

function noop() {}

function defaultReadJson() { return null; }

function defaultWriteJson() {}

function defaultIdFactory(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function getDashboardDateLabel() {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
}

export function createDashboardRuntimeController(dependencies = {}) {
  const {
    documentRef = globalThis.document,
    win = globalThis.window,
    getElement = (id) => documentRef?.getElementById(id),
    getUi = () => ({}),
    homeContextSelectors,
    homeCardsRenderer,
    scheduleMonthRenderer,
    getSeasonAuthToken = noop,
    taskStorageKey = dashboardTaskStorageKey,
    tutorialPrefsStorageKey = dashboardTutorialPrefsStorageKey,
    newsSeenStorageKey = dashboardNewsSeenStorageKey,
    newsVersion = dashboardNewsVersion,
    appearanceStorageKey = "",
    readJson = defaultReadJson,
    writeJson = defaultWriteJson,
    createId = defaultIdFactory,
    getCurrentUser = () => null,
    getUsers = () => [],
    getPlatformStructureState = () => ({ clubs: [], teams: [] }),
    getPlatformTeamDisplayTeam = () => null,
    getPlatformTeamLogoUrl = () => "",
    getUserClubName = () => "",
    getActiveWorkspaceId = () => "",
    formatUserName = (user) => user?.name || "",
    escapeHtml = (value) => String(value ?? ""),
    readAppearanceRaw = () => ({}),
    writeAppearanceRaw = noop,
    normalizeAppearanceConfig = (config) => config || {},
    normalizeAppearanceValue = (config) => JSON.stringify(config || {}),
    renderProfileWorkspace = noop,
    syncChatNotificationCursor = noop,
    setActiveWorkspace = noop,
    getFormValues = () => ({}),
    confirm = (config) => confirmPlatformAction(config, { win }),
    openScheduleDate = noop,
    canEditHome = () => true,
    canAccessSchedule = () => false,
    canAccessWorkspace = () => false,
    openPeriodizationDate = noop,
    openSessionDate = noop,
    openPresentationMode = noop,
    createSessionDate = noop,
    openTacticalBoardDate = noop,
    canViewLeaderboard = () => false,
    mountLeaderboardHome = noop,
    unmountLeaderboardHome = () => true,
  } = dependencies;

  const previewState = {
    monthValue: "",
    selectedDate: "",
  };
  let homeSeason = null;
  let homeTeamId;

  const homeDay = createHomeDayController({
    win, doc: documentRef, getGrid: () => getUi().dashboardGrid, selectors: homeContextSelectors,
    getCurrentUser, getAuthToken: getSeasonAuthToken, canAccessSchedule, canAccessWorkspace,
    isHome: () => getActiveWorkspaceId() === "home",
    onNewDay: renderCards,
    onRefreshSeason: () => syncTeamSeasons(getCurrentUser(), true),
    selectDate: (date, step) => {
      previewState.monthValue = date;
      previewState.selectedDate = date;
      renderSchedulePreview();
      const selector = step ? `[data-home-step="${step}"]` : `[data-dashboard-select-schedule-date="${date}"]`;
      const grid = getUi().dashboardGrid;
      const target = grid.querySelector(selector);
      (target?.disabled ? grid.querySelector(".dashboard-schedule-day.is-selected") : target)?.focus();
    },
  });

  // Keep one picker across Admin renders so Home can restore its filter on direct entry.
  const seasonRoot = documentRef?.createElement?.("div");
  const seasonPicker = createHomeSeasonPicker({
    root: seasonRoot,
    getAuthToken: getSeasonAuthToken,
    doc: documentRef,
    win,
    onSelect: (season) => {
      const teamId = seasonPicker.teamFor?.(getCurrentUser()?.id);
      const sameRange = teamId === homeTeamId && season?.id === homeSeason?.id &&
        season?.startsOn === homeSeason?.startsOn && season?.endsOn === homeSeason?.endsOn;
      homeTeamId = teamId;
      homeSeason = season;
      if (sameRange) return;
      previewState.monthValue = "";
      previewState.selectedDate = "";
      if (getActiveWorkspaceId() === "home") Promise.resolve().then(renderCards).catch(noop);
    },
  });

  function syncTeamSeasons(user = getCurrentUser(), revalidate = false) {
    if (!user?.id) {
      seasonPicker.reset();
      return;
    }
    seasonPicker.refresh(user.id, JSON.stringify([user.organizationId, user.clubId, user.teamId, user.role]), revalidate);
  }

  function mountTeamSeasons(host) {
    if (!host || !seasonRoot || !canAccessWorkspace("admin")) return;
    syncTeamSeasons(getCurrentUser(), getActiveWorkspaceId() === "admin");
    host.replaceChildren(seasonRoot);
  }

  function getSessionPlannerState() { return homeContextSelectors.getSessionPlannerState(); }
  function getTodayValue() { return homeDay.todayValue(); }
  function getSessionTotalMinutes(session) { return homeContextSelectors.getSessionTotalMinutes(session); }
  function getHomeContext(currentUser, users, tasks, season) {
    return homeContextSelectors.getHomeContext(currentUser, users, tasks, season, getTodayValue());
  }

  function getHomeDate(todayValue = getTodayValue()) {
    const anchor = clampHomeSeasonDate(todayValue, homeSeason);
    const displayed = clampHomeSeasonDate(previewState.monthValue || anchor, homeSeason);
    const month = displayed.slice(0, 7);
    if (previewState.selectedDate.startsWith(month)) {
      return clampHomeSeasonDate(previewState.selectedDate, homeSeason);
    }
    return anchor.startsWith(month) ? anchor : displayed;
  }

  function renderSchedulePreview(options = {}) {
    const preview = options.preview || getElement("dashboardSchedulePreview") || getUi().dashboardSchedulePreview;
    if (!preview) {
      return;
    }
    const todayValue = options.todayValue || getTodayValue();
    const homeDate = getHomeDate(todayValue);
    preview.innerHTML = scheduleMonthRenderer?.render?.({
      state: homeContextSelectors?.getScheduleState?.(),
      todayValue,
      shortcutDate: canAccessSchedule() ? homeDate : "",
      monthValue: previewState.monthValue,
      selectedDate: previewState.selectedDate,
      season: homeSeason,
    }) || "";
    homeDay.sync({ date: homeDate, today: todayValue, context: options.context, season: homeSeason });
    if (options.focusSelector) {
      const target = preview.querySelector?.(options.focusSelector);
      const focusTarget = target?.disabled ? preview.querySelector("[data-dashboard-select-schedule-date]") : target;
      focusTarget?.focus?.();
    }
  }

  function refreshAfterLeaderboardClose() {
    if (getActiveWorkspaceId() !== "home") return;
    renderCards();
    Promise.resolve().then(() => {
      getElement("leaderboardSummary")?.querySelector?.("[data-leaderboard-home-open]")?.focus?.({ preventScroll: true });
    });
  }

  function renderCards() {
    const ui = getUi();
    const schedulePreview = getElement("dashboardSchedulePreview") || ui.dashboardSchedulePreview;
    if (unmountLeaderboardHome({ onDialogClose: refreshAfterLeaderboardClose }) === false) {
      return false;
    }
    if (!ui.dashboardGrid) {
      return;
    }
    const currentUser = getCurrentUser();
    if (!currentUser) {
      homeDay.reset();
      seasonPicker.reset();
      previewState.monthValue = "";
      previewState.selectedDate = "";
      ui.dashboardGrid.innerHTML = "";
      if (schedulePreview) {
        schedulePreview.innerHTML = "";
      }
      return;
    }
    if (getActiveWorkspaceId() === "home") syncTeamSeasons(currentUser);
    syncHomeClubIdentity(currentUser);
    const users = getUsers().filter((user) => user.status === "active");
    const context = {
      ...getHomeContext(currentUser, users, readTasks(), homeSeason),
      canViewLeaderboard: Boolean(canViewLeaderboard()),
      canAccessSchedule: canAccessSchedule(),
      homeDate: getHomeDate(getTodayValue() || ""),
      homeClub: getHomeClubIdentity(currentUser),
    };
    const appearance = readAppearanceState();
    const staffOptions = users
      .map(
        (user) =>
          `<option value="${escapeHtml(user.id)}" ${user.id === currentUser.id ? "selected" : ""}>${escapeHtml(formatUserName(user))}</option>`
      )
      .join("");
    const restoreActivityFocus = homeDay.captureActivityFocus();
    ui.dashboardGrid.innerHTML = `${homeCardsRenderer.render(context, staffOptions, appearance)}`;
    if (!canEditHome()) {
      for (const item of ui.dashboardGrid.querySelectorAll("#dashboardTaskForm :is(button,input,select,textarea),[data-dashboard-toggle-task],[data-dashboard-remove-task]")) item.disabled = true;
    }
    const renderedSchedulePreview = getElement("dashboardSchedulePreview") || schedulePreview;
    if (renderedSchedulePreview) {
      renderSchedulePreview({
        preview: renderedSchedulePreview,
        context,
        todayValue: context.todayValue || homeContextSelectors?.getTodayValue?.(),
      });
      restoreActivityFocus?.();
    }
    if (context.canViewLeaderboard) {
      Promise.resolve(mountLeaderboardHome({
        leaderboardSummary: getElement("leaderboardSummary"),
        leaderboardDialogHost: getElement("leaderboardDialogHost"),
      })).catch(noop);
    }
    syncChatNotificationCursor();
    return true;
  }

  function refreshSurfaces(profileMessage = "") {
    renderCards();
    if (getActiveWorkspaceId() === "my-profile") {
      renderProfileWorkspace(profileMessage);
    }
  }

  const { getHomeClubIdentity, syncHomeClubIdentity } = createDashboardIdentity({
    getElement, getPlatformStructureState, getPlatformTeamDisplayTeam, getPlatformTeamLogoUrl,
    getUserClubName,
  });
  const { createTask, readTasks, removeTask, updateTask } = createDashboardTaskStorage({
    createId, getCurrentUser, readJson, taskStorageKey, writeJson,
  });
  const {
    getNewsSeenMap, getTutorialPreference, hasSeenNews, markNewsSeen, readAppearanceState,
    saveTutorialPreference, shouldShowTutorialOnLogin, writeAppearanceState,
  } = createDashboardPreferences({
    appearanceStorageKey, getCurrentUser, newsSeenStorageKey, newsVersion, normalizeAppearanceConfig,
    normalizeAppearanceValue, readAppearanceRaw, readJson, tutorialPrefsStorageKey, writeAppearanceRaw,
    writeJson,
  });
  const {
    closeModal, scheduleLoginPopups, showBirthdayCalendarModal, showTutorialModal,
  } = createDashboardDialogs({
    canAccessSchedule, documentRef, getCurrentUser, getElement, getHomeDate, getNewsSeenMap, getTodayValue,
    getTutorialPreference, hasSeenNews, homeCardsRenderer, homeContextSelectors, markNewsSeen, newsVersion,
    shouldShowTutorialOnLogin, win,
  });
  const { bindInteractions } = createDashboardInteractions({
    canEditHome, canAccessSchedule, canAccessWorkspace, closeModal, confirm, createSessionDate, createTask, documentRef,
    getActiveWorkspaceId, getCurrentUser, getElement, getFormValues, getHomeDate, getTodayValue, getUi,
    homeDay, markNewsSeen, openPeriodizationDate, openPresentationMode, openScheduleDate, openSessionDate,
    openTacticalBoardDate, previewState, readTasks, refreshSurfaces, removeTask, renderCards,
    renderSchedulePreview, saveTutorialPreference, scheduleMonthRenderer, seasonPicker, setActiveWorkspace,
    showBirthdayCalendarModal, showTutorialModal, syncTeamSeasons, updateTask, win,
  });

  return Object.freeze({
    bindInteractions,
    closeModal,
    createTask,
    getDashboardDateLabel,
    getHomeContext,
    getHomeDate,
    getHomeSeason: () => homeSeason,
    selectHomeDay(date) {
      previewState.monthValue = previewState.selectedDate = date;
      renderSchedulePreview({ focusSelector: ".dashboard-schedule-day.is-selected" });
    },
    getHomeTeamId: userId => seasonPicker.teamFor?.(userId),
    getSessionPlannerState,
    getSessionTotalMinutes,
    getTodayValue,
    markNewsSeen,
    mountTeamSeasons,
    readAppearanceState,
    readTasks,
    refreshSurfaces,
    removeTask,
    renderCards,
    saveTutorialPreference,
    scheduleLoginPopups,
    showBirthdayCalendarModal,
    showTutorialModal,
    updateTask,
    writeAppearanceState,
  });
}
