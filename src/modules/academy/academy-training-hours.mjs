export const hoursRule = "training-offsets";
export const beforeTraining = 150;
export const afterTraining = 60;

// Published agenda entries have no Schedule type. Match the team session,
// excluding separate activities that happen to mention training.
export function isTrainingTitle(title) {
  return /^(?:(?:NC Courage|NCC|Team|First Team)\s+)?(?:training|practice|träning)\b/i.test(title)
    && !/\b(cancelled|canceled|optional|meeting|video|lift|gym|idp|warm[- ]?up|review|preactivation)\b/i.test(title);
}

const clock = minutes => String(Math.floor(minutes / 60)).padStart(2, "0") + ":" +
  String(minutes % 60).padStart(2, "0");

// A booking is for one local date. Never choose between different sessions,
// count duplicate copies twice, or wrap an arrival/departure across midnight.
export function trainingWindows(slots) {
  const days = new Map();
  for (const { date, start, end } of slots) {
    const previous = days.get(date);
    if (previous === null) continue;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start >= end ||
        start < beforeTraining || end + afterTraining >= 1440 ||
        (previous && (start !== previous.start || end !== previous.end))) {
      days.set(date, null);
    } else {
      days.set(date, { start, end });
    }
  }
  const windows = {};
  for (const [date, slot] of days) {
    if (slot) windows[date] = { start: clock(slot.start - beforeTraining), end: clock(slot.end + afterTraining) };
  }
  return windows;
}
