import {
  cloneScheduleEvent,
  formatScheduleDateValue,
  getScheduleEventDedupKey,
  normalizeScheduleDayNotes,
  parseScheduleDateValue,
  scheduleOverviewSpanOptions,
} from "./schedule-state.mjs";
import { sortSchedulePlannerEvents } from "./events.mjs";

export function getScheduleNavigationStepForState() {
  return 1;
}

export function shiftScheduleStateWindow(state, delta) {
  if (!state) {
    return state;
  }

  const nextDate = new Date(state.selectedYear, state.selectedMonthIndex + delta, 1);

  state.selectedYear = nextDate.getFullYear();
  state.selectedMonthIndex = nextDate.getMonth();
  state.selectedDate = formatScheduleDateValue(nextDate);
  return state;
}

export function setScheduleStateViewMode(state) {
  if (!state) {
    return state;
  }
  state.viewMode = "planner";
  const selectedDate = parseScheduleDateValue(state.selectedDate);
  state.selectedYear = selectedDate.getFullYear();
  state.selectedMonthIndex = selectedDate.getMonth();
  return state;
}

export function setScheduleStateOverviewSpan(state, span) {
  if (!state) {
    return state;
  }
  const overviewSpan = Number(span);
  state.overviewSpan = scheduleOverviewSpanOptions.includes(overviewSpan) ? overviewSpan : 6;
  state.viewMode = "planner";
  return state;
}

export function selectScheduleStateDate(state, dateValue, options = {}) {
  if (!state) {
    return state;
  }

  const date = parseScheduleDateValue(dateValue);
  const windowStart = new Date(state.selectedYear, state.selectedMonthIndex, 1);
  const plannerWindowMonths = Math.max(1, Math.floor(Number(options.plannerWindowMonths) || 1));
  const visibleMonthCount = plannerWindowMonths;
  const windowEnd = new Date(state.selectedYear, state.selectedMonthIndex + visibleMonthCount, 0);
  const keepPlannerWindow =
    options.keepPlannerWindow !== false &&
    date >= windowStart &&
    date <= windowEnd;

  if (!keepPlannerWindow) {
    state.selectedYear = date.getFullYear();
    state.selectedMonthIndex = date.getMonth();
  }
  state.selectedDate = formatScheduleDateValue(date);
  return state;
}

export function createScheduleEventClipboard(event) {
  return event
    ? {
        kind: "event",
        events: [cloneScheduleEvent(event)],
      }
    : null;
}

export function createScheduleEventsClipboard(events = []) {
  const copiedEvents = events.map(cloneScheduleEvent);
  return copiedEvents.length
    ? {
        kind: "events",
        // A stable date sort keeps the visible order within each source day.
        events: sortSchedulePlannerEvents(copiedEvents).sort((a, b) => a.date.localeCompare(b.date)),
      }
    : null;
}

export function createScheduleDayClipboard(events = [], note = "") {
  const copiedEvents = sortSchedulePlannerEvents(events).map(cloneScheduleEvent);
  return copiedEvents.length || note ? { kind: "day", events: copiedEvents, note } : null;
}

export function createScheduleDaysClipboard(dates, getEventsForDate, dayNotes = {}) {
  const days = [...new Set(dates)].sort().map((date) => ({
    date,
    content: createScheduleDayClipboard(getEventsForDate(date), dayNotes[date]),
  }));
  if (days.length === 1) return days[0].content;
  return days.some((day) => day.content) ? { kind: "days", days } : null;
}

export function getSchedulePasteTargets(clipboard, dates, anchorDate) {
  if (clipboard.kind !== "days") return dates.map((date) => ({ date, content: clipboard }));
  const targets = [...dates].sort();
  const { days } = clipboard;
  if (targets.length !== 1 && targets.length !== days.length) return [];

  // ISO date-only strings are UTC midnights, so offsets survive daylight saving changes.
  const offset = Date.parse(targets[0]) - Date.parse(anchorDate ?? days[0].date);
  return days.map(({ date, content }, index) => ({
    date: targets.length === 1 ? new Date(Date.parse(date) + offset).toISOString().slice(0, 10) : targets[index],
    content,
  }));
}

export function getScheduleClipboardText(clipboard) {
  if (!clipboard) return "";
  if (clipboard.kind === "days") {
    return clipboard.days.map(({ date, content }) => [date, getScheduleClipboardText(content)].join("\n")).join("\n\n");
  }
  const plans = clipboard.events.map((item) => [item.time, item.title, item.note].filter(Boolean).join(" - "));
  return [...plans, clipboard.note].filter(Boolean).join("\n");
}

export function getScheduleClipboardReplacementCount(state, clipboard, dateValue = state?.selectedDate) {
  if (!state || clipboard?.kind !== "day" || !clipboard.events?.length || !dateValue) {
    return 0;
  }
  return state.events.filter((event) => event.date === dateValue).length;
}

export function pasteScheduleClipboard(state, clipboard, options = {}) {
  if (!state || !clipboard?.events) {
    return state;
  }

  const date = options.date ?? state.selectedDate;
  if (!date) return state;
  const replaceDay = clipboard.kind === "day" && clipboard.events.length && !options.appendOnly;
  if (replaceDay && getScheduleClipboardReplacementCount(state, clipboard, date) && options.allowRemoval !== true) {
    return state;
  }
  if (replaceDay) {
    state.events = state.events.filter((event) => event.date !== date);
  }
  const existing = state.events.filter((event) => event.date === date);
  const signatures = new Set(existing.map(getScheduleEventDedupKey));
  const added = [];
  clipboard.events.forEach((event) => {
    const copiedEvent = cloneScheduleEvent({
      ...event,
      id: options.move ? event.id : "",
      date,
      plannerOrder: clipboard.kind === "day" && !existing.length ? event.plannerOrder : undefined,
    });
    const signature = getScheduleEventDedupKey(copiedEvent);
    if (!signatures.has(signature)) {
      signatures.add(signature);
      added.push(copiedEvent);
    }
  });
  state.events.push(...added);
  if (added.length && (clipboard.kind === "events" || (clipboard.kind === "day" && existing.length))) {
    const intended = [...sortSchedulePlannerEvents(existing), ...added];
    if (sortSchedulePlannerEvents(intended).some((event, index) => event !== intended[index])) {
      state.events = withPlannerDayOrder(state.events, intended);
    }
  }
  if (clipboard.note) {
    const current = state.dayNotes?.[date] || "";
    const alreadyIncluded = `\n${current}\n`.includes(`\n${clipboard.note}\n`);
    if (!alreadyIncluded) {
      state.dayNotes = { ...state.dayNotes, [date]: [current, clipboard.note].filter(Boolean).join("\n") };
    }
  }
  return state;
}

export function setScheduleDayNote(state, dateValue, note, options = {}) {
  if (!state || !dateValue) {
    return false;
  }
  const normalizedNotes = normalizeScheduleDayNotes(state.dayNotes);
  const normalizedNote = String(note ?? "").replace(/\r\n?/g, "\n").trim();
  const previousNote = normalizedNotes[dateValue] || "";
  if (previousNote && !normalizedNote && options.allowRemoval !== true) {
    return false;
  }
  if (normalizedNote) {
    normalizedNotes[dateValue] = normalizedNote;
  } else {
    delete normalizedNotes[dateValue];
  }
  state.dayNotes = normalizedNotes;
  return previousNote !== (normalizedNotes[dateValue] || "");
}

export function getScheduleEventMoveConflict(state, eventId, dateValue) {
  if (!state || !eventId || !dateValue) {
    return null;
  }
  const event = state.events.find((item) => item.id === eventId);
  if (!event) {
    return null;
  }
  const targetDate = formatScheduleDateValue(parseScheduleDateValue(dateValue));
  if (event.date === targetDate) {
    return null;
  }
  const movedEvent = cloneScheduleEvent({ ...event, date: targetDate });
  const duplicateEvent = state.events.find(
    (item) => item.id !== eventId && getScheduleEventDedupKey(item) === getScheduleEventDedupKey(movedEvent)
  );
  return duplicateEvent ? { duplicateEvent, event, targetDate } : null;
}

export function moveScheduleEventToDate(state, eventId, dateValue, options = {}) {
  if (!state || !eventId || !dateValue) {
    return { changed: false, eventId: "" };
  }
  const event = state.events.find((item) => item.id === eventId);
  if (!event) {
    return { changed: false, eventId: "" };
  }
  const targetDate = formatScheduleDateValue(parseScheduleDateValue(dateValue));
  if (event.date === targetDate) {
    state.selectedDate = targetDate;
    return { changed: false, eventId };
  }

  const conflict = getScheduleEventMoveConflict(state, eventId, targetDate);
  if (conflict && options.allowDuplicateRemoval !== true) {
    return {
      changed: false,
      confirmationRequired: true,
      duplicateEventId: conflict.duplicateEvent.id,
      eventId,
    };
  }
  if (conflict) {
    state.events = state.events.filter((item) => item.id !== eventId);
    state.selectedDate = targetDate;
    return { changed: true, eventId: conflict.duplicateEvent.id };
  }

  const movedEvent = cloneScheduleEvent({ ...event, date: targetDate, plannerOrder: undefined });
  state.events = state.events.map((item) => (item.id === eventId ? movedEvent : item));
  state.selectedDate = targetDate;
  return { changed: true, eventId: movedEvent.id };
}

export function getScheduleEventsReorderedWithinDay(events, eventId, targetId, after) {
  if (eventId === targetId) return null;
  const date = events.find((event) => event.id === eventId)?.date;
  if (!date) return null;
  const current = sortSchedulePlannerEvents(events.filter((event) => event.date === date));
  const targetIndex = current.findIndex((event) => event.id === targetId);
  if (targetIndex < 0) return null;

  const from = current.findIndex((event) => event.id === eventId);
  const to = targetIndex + Number(after) - Number(from < targetIndex);
  if (from === to) return null;

  const [moved] = current.splice(from, 1);
  current.splice(to, 0, moved);
  return withPlannerDayOrder(events, current);
}

function withPlannerDayOrder(events, orderedDay) {
  const date = orderedDay[0].date;
  const positions = new Map(orderedDay.map((event, index) => [event.id, index + 1]));
  return events.map((event) => {
    if (event.date !== date) return event;
    const order = positions.get(event.id);
    return order && order !== event.plannerOrder ? { ...event, plannerOrder: order } : event;
  });
}

export function startScheduleEventEdit(state, eventId) {
  if (!state) {
    return null;
  }
  const event = state.events.find((item) => item.id === eventId);
  if (!event) {
    return null;
  }
  const date = parseScheduleDateValue(event.date);
  state.selectedYear = date.getFullYear();
  state.selectedMonthIndex = date.getMonth();
  state.selectedDate = event.date;
  return event;
}

export function removeScheduleEventById(state, eventId, options = {}) {
  removeScheduleEventsById(state, [eventId], options);
  return state;
}

export function removeScheduleEventsById(state, eventIds = [], options = {}) {
  if (!state) {
    return { changed: false, confirmationRequired: false, removedCount: 0 };
  }
  const values = eventIds instanceof Set || Array.isArray(eventIds) ? eventIds : [eventIds];
  const ids = new Set(Array.from(values || [], (eventId) => String(eventId || "").trim()).filter(Boolean));
  const removedCount = state.events.filter((item) => ids.has(item.id)).length;
  if (!removedCount) {
    return { changed: false, confirmationRequired: false, removedCount: 0 };
  }
  if (options.allowRemoval !== true) {
    return { changed: false, confirmationRequired: true, removedCount: 0 };
  }
  state.events = state.events.filter((item) => !ids.has(item.id));
  return { changed: true, confirmationRequired: false, removedCount };
}

export function getScheduleEventUpsertConflict(state, values = {}, editingEventId = "") {
  if (!state || !editingEventId || !values.date || !values.title) {
    return null;
  }
  const event = state.events.find((item) => item.id === editingEventId);
  if (!event) {
    return null;
  }
  const candidate = cloneScheduleEvent({
    ...event,
    date: formatScheduleDateValue(parseScheduleDateValue(values.date)),
    time: values.time,
    type: values.type,
    title: values.title,
    note: values.note,
    color: values.color ?? event.color,
  });
  const duplicateEvent = state.events.find(
    (item) => item.id !== editingEventId && getScheduleEventDedupKey(item) === getScheduleEventDedupKey(candidate)
  );
  return duplicateEvent ? { duplicateEvent, event, candidate } : null;
}

export function upsertScheduleEventFromValues(state, values = {}, editingEventId = "", options = {}) {
  if (!state || !values.date || !values.title) {
    return { changed: false, editingEventId };
  }

  const date = parseScheduleDateValue(values.date);
  const conflict = getScheduleEventUpsertConflict(state, values, editingEventId);
  if (conflict && options.allowDuplicateRemoval !== true) {
    return {
      changed: false,
      confirmationRequired: true,
      duplicateEventId: conflict.duplicateEvent.id,
      editingEventId,
    };
  }
  state.selectedYear = date.getFullYear();
  state.selectedMonthIndex = date.getMonth();
  state.selectedDate = formatScheduleDateValue(date);

  const eventPayload = {
    date: state.selectedDate,
    time: values.time,
    type: values.type,
    title: values.title,
    note: values.note,
    ...(values.color == null ? {} : { color: values.color }),
  };

  if (editingEventId) {
    state.events = conflict
      ? state.events.filter((item) => item.id !== editingEventId)
      : state.events.map((item) =>
          item.id === editingEventId ? cloneScheduleEvent({
            ...item,
            ...eventPayload,
            plannerOrder: item.date === eventPayload.date ? item.plannerOrder : undefined,
          }) : item
        );
  } else {
    const nextEvent = cloneScheduleEvent(eventPayload);
    const dayEvents = state.events.filter((item) => item.date === nextEvent.date);
    const signature = getScheduleEventDedupKey(nextEvent);
    if (!dayEvents.some((item) => getScheduleEventDedupKey(item) === signature)) {
      if (options.appendToPlannerDay && dayEvents.length) {
        state.events = withPlannerDayOrder(
          [...state.events, nextEvent],
          [...sortSchedulePlannerEvents(dayEvents), nextEvent]
        );
      } else {
        state.events.push(nextEvent);
      }
    }
  }
  return { changed: true, editingEventId: "" };
}
