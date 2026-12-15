import { createScheduleDayClipboard, pasteScheduleClipboard } from "./schedule-actions.mjs";
import { cloneScheduleEvent } from "./schedule-state.mjs";

export function asScheduleCut(clipboard, sourceDate) {
  if (!clipboard) return null;
  // Keep a date even for a single day containing only a note.
  if (clipboard.kind === "day") {
    return { kind: "days", days: [{ date: sourceDate, content: clipboard }], cut: true };
  }
  return { ...clipboard, cut: true };
}

function sourceIsCurrent(state, cut) {
  if (cut.days) {
    return cut.days.every(({ date, content }) => {
      const current = createScheduleDayClipboard(
        state.events.filter((event) => event.date === date),
        state.dayNotes?.[date]
      );
      return JSON.stringify(current) === JSON.stringify(content);
    });
  }
  return cut.events.every((event) => {
    const current = state.events.find((item) => item.id === event.id);
    return current && JSON.stringify(cloneScheduleEvent(current)) === JSON.stringify(event);
  });
}

export function prepareScheduleMove(state, cut, targets) {
  if (!cut?.cut || !targets.length || targets.length !== (cut.days?.length ?? 1)) {
    return { error: "Select one destination for each cut day" };
  }
  if (!sourceIsCurrent(state, cut)) {
    return { error: "The original plans changed. Cut them again.", stale: true };
  }

  const moves = targets
    .map((target, index) => ({ ...target, source: cut.days?.[index]?.date }))
    .filter(({ date, content, source }) =>
      content && (source ? date !== source : content.events.some((event) => event.date !== date))
    );
  if (!moves.length) return { changedDays: 0 };

  // Vacate all moving sources in a draft first: Monday -> Tuesday must not
  // overwrite the Tuesday that is about to move to Wednesday.
  const ids = new Set(moves.flatMap(({ content }) => content.events.map((event) => event.id)));
  const draft = {
    events: state.events.filter((event) => !ids.has(event.id)),
    dayNotes: { ...state.dayNotes },
  };
  for (const { source, content } of moves) {
    if (source && content.note) delete draft.dayNotes[source];
  }
  for (const { date, content } of moves) {
    pasteScheduleClipboard(draft, content, { date, appendOnly: true, move: true });
  }
  // Copy skips duplicates. A move must never silently discard an original.
  if (draft.events.length !== state.events.length) {
    return { error: "A matching plan already exists at the destination. Nothing moved." };
  }
  return { draft, changedDays: moves.length };
}
