import { createArchivedPlayerVisibility } from "../squad/archived-player-visibility.mjs";
import { selectHomeTaskQueues } from "./tasks.mjs";
import { selectHomeUpcomingLineup } from "./upcoming-lineup-card.mjs";
import { formatHomeDate, isDateInHomeSeason } from "./home-season-dates.mjs";

function addCalendarDays(date, days) {
  const nextDate = new Date(date);
  nextDate.setDate(nextDate.getDate() + days);
  return nextDate;
}

function defaultFormatScheduleDateValue(date) {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) {
    return "";
  }
  return value.toISOString().slice(0, 10);
}

function defaultParseScheduleDateValue(value) {
  return value instanceof Date ? value : new Date(value || Date.now());
}

export function createDashboardHomeContextSelectors(dependencies = {}) {
  const {
    cloneSession = (session = {}) => ({ ...session, blocks: Array.isArray(session.blocks) ? session.blocks : [] }),
    createEmptySession = (dateValue = getTodayValue()) => ({ date: dateValue, blocks: [] }),
    ensureMedicalState = () => {},
    ensurePeriodizationState = () => {},
    ensurePlayerProfilesState = () => {},
    formatScheduleDateValue = defaultFormatScheduleDateValue,
    getMedicalRecords = () => [],
    getHomeMedical = () => null,
    getPeriodizationDay = () => ({}),
    getPlayerProfilesState = () => ({ players: [] }),
    getPresentationState = () => ({}),
    getScheduleEventsForDate = () => [],
    getScheduleMainEvent = () => null,
    getScheduleState = () => ({ events: [] }),
    getSessionPlannerState = () => ({ sessions: {} }),
    getUpcomingPlayerProfileBirthdays = () => ({
      items: [],
      next: null,
      trackedCount: 0,
      withBirthDateCount: 0,
      missingBirthDateCount: 0,
      thisMonthCount: 0,
    }),
    isScheduleSessionEvent = () => false,
    parseScheduleDateValue = defaultParseScheduleDateValue,
    scheduleEventTypes = {},
    scheduleMainEventPriority = {},
  } = dependencies;

  function getTodayValue() {
    return formatScheduleDateValue(new Date());
  }

  function formatDateLabel(dateValue, variant = "short") {
    const date = parseScheduleDateValue(dateValue);
    const options =
      variant === "long"
        ? { weekday: "long", day: "numeric", month: "long" }
        : { weekday: "short", day: "numeric", month: "short" };
    return new Intl.DateTimeFormat("en-GB", options).format(date);
  }

  function getRelativeDateLabel(dateValue, todayValue = getTodayValue()) {
    const today = parseScheduleDateValue(todayValue);
    const date = parseScheduleDateValue(dateValue);
    const dayDelta = Math.round((date - today) / 86400000);
    if (dayDelta === 0) {
      return "Today";
    }
    if (dayDelta === 1) {
      return "Tomorrow";
    }
    return formatDateLabel(dateValue);
  }

  function getUpcomingEvents(todayValue = getTodayValue(), types = null) {
    const state = getScheduleState();
    const allowedTypes = Array.isArray(types) ? new Set(types) : null;
    return [...(state.events ?? [])]
      .filter((event) => event.date >= todayValue && (!allowedTypes || allowedTypes.has(event.type)))
      .sort((first, second) => {
        const dateComparison = first.date.localeCompare(second.date);
        if (dateComparison !== 0) {
          return dateComparison;
        }
        const priorityComparison =
          (scheduleMainEventPriority[first.type] ?? 99) - (scheduleMainEventPriority[second.type] ?? 99);
        if (priorityComparison !== 0) {
          return priorityComparison;
        }
        return `${first.time || "99:99"} ${first.title}`.localeCompare(`${second.time || "99:99"} ${second.title}`);
      });
  }

  function getScheduleMatches() {
    const state = getScheduleState();
    return [...(state.events ?? [])]
      .filter((event) => event.type === "match" && event.date)
      .sort((first, second) =>
        `${first.date || ""} ${first.time || ""}`.localeCompare(`${second.date || ""} ${second.time || ""}`)
      );
  }

  function isCompletedMatch(event = {}, todayValue = getTodayValue()) {
    const status = String(event.status || event.state || "").trim().toLowerCase();
    if (["completed", "finished", "final", "played"].includes(status)) {
      return true;
    }
    return Boolean(event.date && event.date < todayValue);
  }

  function getUpcomingMatchEvents(todayValue = getTodayValue(), matches = getScheduleMatches()) {
    return matches.filter((event) => event.date >= todayValue && !isCompletedMatch(event, todayValue));
  }

  function getSessionForDate(dateValue) {
    const state = getSessionPlannerState();
    return state.sessions?.[dateValue] ?? createEmptySession(dateValue);
  }

  function getSessionTotalMinutes(session) {
    return (session?.blocks ?? []).reduce((total, block) => total + (Number(block.minutes) || 0), 0);
  }

  function getPresentationPassTitle(dateValue, session = null, event = null) {
    const sessionTitle = String(session?.title || "").trim();
    if (sessionTitle && sessionTitle.toLowerCase() !== "session") {
      return sessionTitle;
    }
    return String(event?.title || "").trim() || "Training Session";
  }

  function getPresentationPasses(todayValue = getTodayValue()) {
    const sessionState = getSessionPlannerState();
    const passMap = new Map();

    function addPass(dateValue, source = {}) {
      if (!dateValue || passMap.has(dateValue)) {
        return;
      }
      const events = getScheduleEventsForDate(dateValue);
      const sessionEvent = events.find(isScheduleSessionEvent) || getScheduleMainEvent(events) || null;
      const session = getSessionForDate(dateValue);
      const blockCount = Array.isArray(session?.blocks) ? session.blocks.length : 0;
      passMap.set(dateValue, {
        dateValue,
        dateLabel: formatDateLabel(dateValue, "short"),
        title: getPresentationPassTitle(dateValue, session, sessionEvent),
        blockCount,
        totalMinutes: getSessionTotalMinutes(session),
        hasPlan: blockCount > 0,
        isScheduled: Boolean(sessionEvent && isScheduleSessionEvent(sessionEvent)),
        source: source.source || (sessionEvent ? "schedule" : blockCount ? "session-planner" : "date"),
      });
    }

    addPass(todayValue, { source: "today" });
    const nextSession = getNextSession(todayValue);
    addPass(nextSession.date, { source: "next-session" });
    getUpcomingEvents(todayValue)
      .filter(isScheduleSessionEvent)
      .slice(0, 8)
      .forEach((event) => addPass(event.date, { source: "schedule" }));
    Object.entries(sessionState.sessions ?? {})
      .filter(([dateValue, session]) => dateValue >= todayValue && Array.isArray(session?.blocks) && session.blocks.length)
      .sort(([firstDate], [secondDate]) => firstDate.localeCompare(secondDate))
      .slice(0, 8)
      .forEach(([dateValue]) => addPass(dateValue, { source: "session-planner" }));

    return [...passMap.values()]
      .sort((first, second) => first.dateValue.localeCompare(second.dateValue))
      .slice(0, 10);
  }

  function getNextSession(todayValue = getTodayValue()) {
    const state = getSessionPlannerState();
    const nextSessionEvent = getUpcomingEvents(todayValue).find(isScheduleSessionEvent) ?? null;
    if (nextSessionEvent) {
      const session = getSessionForDate(nextSessionEvent.date);
      return {
        date: nextSessionEvent.date,
        session,
        event: nextSessionEvent,
        isMissingPlan: !session.blocks.length,
      };
    }
    const plannedSessions = Object.entries(state.sessions ?? {})
      .map(([dateValue, session]) => cloneSession({ ...session, date: session.date || dateValue }))
      .filter((session) => session.date >= todayValue && session.blocks.length)
      .sort((first, second) => first.date.localeCompare(second.date));
    if (plannedSessions.length) {
      return {
        date: plannedSessions[0].date,
        session: plannedSessions[0],
        event: getScheduleMainEvent(getScheduleEventsForDate(plannedSessions[0].date)) ?? null,
        isMissingPlan: false,
      };
    }
    const fallbackSession = getSessionForDate(todayValue);
    return {
      date: todayValue,
      session: fallbackSession,
      event: null,
      isMissingPlan: !fallbackSession.blocks.length,
    };
  }

  function getLoadTone(load, eventType = "") {
    const cleanLoad = String(load ?? "").toLowerCase();
    if (eventType === "match" || cleanLoad.includes("match")) {
      return "match";
    }
    if (eventType === "off" || cleanLoad.includes("off")) {
      return "off";
    }
    if (cleanLoad.includes("hard") || cleanLoad.includes("high")) {
      return "high";
    }
    if (cleanLoad.includes("moderate") || cleanLoad.includes("medium")) {
      return "moderate";
    }
    if (cleanLoad.includes("low") || eventType === "recovery") {
      return "low";
    }
    return eventType || "neutral";
  }

  function getMicrocycle(todayValue = getTodayValue()) {
    getScheduleState();
    ensurePeriodizationState();
    const today = parseScheduleDateValue(todayValue);
    return Array.from({ length: 7 }, (_, index) => {
      const dateValue = formatScheduleDateValue(addCalendarDays(today, index));
      const events = getScheduleEventsForDate(dateValue);
      const mainEvent = getScheduleMainEvent(events) ?? null;
      const periodizationDay = getPeriodizationDay(dateValue);
      const load = periodizationDay.physicalLoad || scheduleEventTypes[mainEvent?.type]?.label || "";
      return {
        dateValue,
        dayLabel: new Intl.DateTimeFormat("en-GB", { weekday: "short" }).format(parseScheduleDateValue(dateValue)),
        dateLabel: new Intl.DateTimeFormat("en-GB", { day: "numeric" }).format(parseScheduleDateValue(dateValue)),
        event: mainEvent,
        load,
        matchDay: periodizationDay.matchDay,
        tone: getLoadTone(load, mainEvent?.type),
      };
    });
  }

  function getMedicalAlert(todayValue = getTodayValue()) {
    const summary = getHomeMedical();
    if (summary && (summary.unavailable || summary.date !== todayValue)) {
      return { title: "Medical availability", detail: "Unavailable", tone: "monitor", workspaceId: "medical-team" };
    }
    let { logged, limited } = summary || {};
    if (!summary) {
      ensureMedicalState();
      const isArchivedPlayer = createArchivedPlayerVisibility(getPlayerProfilesState());
      const records = getMedicalRecords().filter((record) => record.date === todayValue && !isArchivedPlayer(record.playerId));
      logged = records.length;
      limited = records.filter((record) => !["full", "monitor"].includes(record.status)).length;
    }
    if (limited) {
      return {
        title: "Medical availability",
        detail: `${limited} player${limited === 1 ? "" : "s"} limited today`,
        tone: "medical",
        workspaceId: "medical-team",
      };
    }
    if (!logged) {
      return {
        title: "Medical availability",
        detail: "Not logged today",
        tone: "monitor",
        workspaceId: "medical-team",
      };
    }
    return {
      title: "Medical availability",
      detail: "Logged for today",
      tone: "good",
      workspaceId: "medical-team",
    };
  }

  function getAlerts(context) {
    const alerts = [];
    if (context.nextSession.isMissingPlan) {
      alerts.push({
        title: "Training needs blocks",
        detail: `${getRelativeDateLabel(context.nextSession.date, context.todayValue)} is scheduled in Schedule`,
        tone: "alert",
        action: "session",
        dateValue: context.nextSession.date,
      });
    }
    if (context.nextMatch) {
      alerts.push({
        title: "Upcoming match prep",
        detail: `${getRelativeDateLabel(context.nextMatch.date, context.todayValue)} · ${context.nextMatch.title}`,
        tone: "match",
        workspaceId: "schedule",
        dateValue: context.nextMatch.date,
      });
    }
    alerts.push(getMedicalAlert(context.todayValue));
    if (context.delegatedOpenTasks.length) {
      alerts.push({
        title: "Staff follow-up",
        detail: `${context.delegatedOpenTasks.length} delegated task${context.delegatedOpenTasks.length === 1 ? "" : "s"} open`,
        tone: "task",
        focus: "task",
      });
    }
    return alerts.slice(0, 4);
  }

  function getBirthdayCalendar(todayValue = getTodayValue()) {
    ensurePlayerProfilesState();
    const profileState = getPlayerProfilesState() || {};
    const players = Array.isArray(profileState.players) ? profileState.players : [];
    return getUpcomingPlayerProfileBirthdays(players, {
      referenceDate: todayValue,
      includeTemporary: false,
      limit: 12,
    });
  }

  function getUpcomingMatchLineup(todayValue = getTodayValue(), nextMatch = null, season = null) {
    const scheduleMatches = getScheduleMatches();
    const visibleMatches = season ? scheduleMatches.filter((event) => isDateInHomeSeason(event.date, season)) : scheduleMatches;
    const match = nextMatch && isDateInHomeSeason(nextMatch.date, season)
      ? nextMatch
      : getUpcomingMatchEvents(todayValue, visibleMatches)[0] || null;
    ensurePlayerProfilesState();
    const profileState = getPlayerProfilesState() || {};
    const presentationState = getPresentationState() || {};
    const players = Array.isArray(profileState.players) ? profileState.players : [];
    const isArchivedPlayer = createArchivedPlayerVisibility(profileState);
    const history = visibleMatches
      .filter((event) => isCompletedMatch(event, todayValue))
      .sort((first, second) => `${second.date} ${second.time || ""}`.localeCompare(`${first.date} ${first.time || ""}`))
      .map((event) =>
        selectHomeUpcomingLineup({
          nextMatch: event,
          scheduleMatches,
          presentationState,
          players,
          isArchivedPlayer,
          dateLabel: formatDateLabel(event.date, "short"),
        })
      )
      .filter((item) => item.hasStartingXi || item.hasMatchSquad);
    return selectHomeUpcomingLineup({
      nextMatch: match,
      scheduleMatches,
      presentationState,
      players,
      isArchivedPlayer,
      dateLabel: match?.date ? formatHomeDate(match.date) : "",
      fixtures: getUpcomingMatchEvents(todayValue, visibleMatches),
      history,
    });
  }

  function getLineupForDate(lineup, date) {
    const fixtures = lineup?.fixtures || [];
    const match = fixtures.find((event) => event.date >= date);
    if (!lineup || (!lineup.hasMatch && !match) || match?.date === lineup.dateValue) return lineup;
    const profileState = getPlayerProfilesState();
    return selectHomeUpcomingLineup({
      nextMatch: match, fixtures, history: lineup.history,
      scheduleMatches: getScheduleMatches(),
      presentationState: getPresentationState() || {},
      players: profileState?.players || [],
      isArchivedPlayer: createArchivedPlayerVisibility(profileState),
      dateLabel: match ? formatHomeDate(match.date) : "",
    });
  }

  function getHomeContext(currentUser, users, tasks, season = null, todayValue = getTodayValue()) {
    getScheduleState();
    ensurePeriodizationState();
    const todayEvents = getScheduleEventsForDate(todayValue);
    const todayMainEvent = getScheduleMainEvent(todayEvents) ?? null;
    const todayPeriodization = getPeriodizationDay(todayValue);
    const nextEvent = getUpcomingEvents(todayValue)[0] ?? null;
    const nextMatch = getUpcomingMatchEvents(todayValue)[0] ?? null;
    const nextSession = getNextSession(todayValue);
    const microcycle = getMicrocycle(todayValue);
    const presentationPasses = getPresentationPasses(todayValue);
    const selectedPresentationPass = presentationPasses.find((pass) => pass.hasPlan) || presentationPasses[0] || null;
    const taskQueues = selectHomeTaskQueues(tasks, currentUser?.id);
    const context = {
      currentUser,
      users,
      tasks,
      season,
      todayValue,
      todayEvents,
      todayMainEvent,
      todayPeriodization,
      nextEvent,
      nextMatch,
      nextSession,
      presentationMode: {
        passes: presentationPasses,
        selectedDate: selectedPresentationPass?.dateValue || todayValue,
        selectedPass: selectedPresentationPass,
      },
      microcycle,
      upcomingLineup: getUpcomingMatchLineup(todayValue, nextMatch, season),
      birthdayCalendar: getBirthdayCalendar(todayValue),
      personalOpenTasks: taskQueues.personalOpenTasks,
      myOpenTasks: taskQueues.myOpenTasks,
      delegatedOpenTasks: taskQueues.delegatedOpenTasks,
    };
    context.alerts = getAlerts(context);
    return context;
  }

  return {
    formatDateLabel,
    getAlerts,
    getBirthdayCalendar,
    getHomeContext,
    getLoadTone,
    getLineupForDate,
    getMedicalAlert,
    getMicrocycle,
    getNextSession,
    getPresentationPasses,
    getRelativeDateLabel,
    getScheduleMatches,
    getScheduleState,
    getSessionForDate,
    getSessionPlannerState,
    getSessionTotalMinutes,
    getTodayValue,
    getUpcomingEvents,
    getUpcomingMatchEvents,
    getUpcomingMatchLineup,
    isCompletedMatch,
  };
}
