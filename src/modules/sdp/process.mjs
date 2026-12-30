import { templates as defaults } from "./templates.mjs";

function fail(message, status = 409) {
  throw Object.assign(new Error(message), { status });
}

function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

// Work in calendar months. Date.setMonth alone can skip February entirely.
export function shiftMonths(date, count) {
  const [year, month, day] = date.split("-").map(Number);
  const last = new Date(Date.UTC(year, month + count, 0));
  last.setUTCDate(Math.min(day, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

const month = date => date.slice(0, 7);
const byDate = (a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || "");

function dueDates(completed, templates) {
  const latest = completed.at(-1);
  // A review starts a fresh review period. Each check-in only restarts its own interval.
  const anchors = {
    monthly: latest,
    quarterly: completed.findLast(m => m.templateId !== "monthly") || completed[0],
    annual: completed.findLast(m => ["annual", "initial"].includes(m.templateId)) || completed[0],
    initial: completed.findLast(m => m.templateId === "initial") || completed[0],
  };
  return ["annual", "quarterly", "initial", "monthly"].flatMap(templateId => {
    const interval = Number(templates.find(t => t.id === templateId)?.interval);
    if (!Number.isInteger(interval) || interval <= 0) return [];
    return [{ templateId, date: shiftMonths(anchors[templateId].date, interval) }];
  });
}

// Inputs are ordered by local calendar day and start time. Older open
// appointments remain actionable in Today, never as the next booking.
export function nextScheduled(meetings, today = "", time = "") {
  const first = meetings.find(m => m.status === "scheduled" && m.date >= today);
  if (!time || first?.date !== today) return first;
  // Keep a missed appointment available if there is no later one today.
  return meetings.find(m => m.status === "scheduled" && m.date === today &&
    (!m.time || start(m.time) + Number(m.duration || 0) > start(time))) || first;
}

export function nextMeeting(plan, templates = defaults, today, time) {
  const meetings = [...(plan.meetings || [])].sort(byDate);
  const scheduled = nextScheduled(meetings, today, time);
  const completed = meetings.filter(m => m.status === "completed");
  const due = completed.length ? dueDates(completed, templates)
    .sort((a, b) => month(a.date).localeCompare(month(b.date)))[0] : null;
  if (scheduled) {
    return { date: scheduled.date, templateId: scheduled.templateId };
  }
  return due || { date: today, templateId: completed.length ? "monthly" : "initial" };
}

const start = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(-2));

function overlaps(a, b) {
  if (!a.time || !b.time || !a.duration || !b.duration) return true;
  return start(a.time) < start(b.time) + Number(b.duration) &&
    start(b.time) < start(a.time) + Number(a.duration);
}

export const sameFocus = (a, b) => (a.areaId || "") === (b.areaId || "");

const replacesCheckIn = (entry, other) => entry.templateId === "quarterly" &&
  other.templateId === "monthly" && other.status === "scheduled" && month(entry.date) === month(other.date);

// The form and the final write use the same checks. Two separate conversations
// can happen in a day. A second pending booking of the same kind is ambiguous.
export function meetingConflict(meetings, entry) {
  if (entry.status === "cancelled") return;
  const existing = meetings.find(m => m.id === entry.id);
  for (const m of meetings) {
    if (m.id === entry.id || m.status === "cancelled" || month(m.date) !== month(entry.date)) continue;
    if (replacesCheckIn(entry, m)) {
      if (!sameFocus(m, entry)) return { meeting: m, message: "A check-in for another focus is booked this month. Review it before replacing it." };
      continue;
    }
    if (entry.templateId === "monthly" && m.templateId === "quarterly" && existing?.status !== "completed") {
      return { meeting: m, message: "A quarterly review already covers this month. Choose another month." };
    }
    if (m.date !== entry.date) continue;
    if (m.status === "scheduled" && entry.status === "scheduled" && m.templateId === entry.templateId) {
      return { meeting: m, message: "Already booked. Open the meeting or choose another day." };
    }
    if (overlaps(m, entry)) return { meeting: m, message: "These times overlap. Choose another time." };
  }
}

function place(meetings, entry) {
  if (entry.status === "cancelled") return meetings.map(m => m.id === entry.id ? entry : m);
  const conflict = meetingConflict(meetings, entry);
  if (conflict) fail(conflict.message);
  const existing = meetings.find(m => m.id === entry.id);
  const updated = meetings.map(m => {
    if (m.id === entry.id) return entry;
    return replacesCheckIn(entry, m) ? { ...m, status: "cancelled" } : m;
  });
  if (!existing) updated.push(entry);
  return updated;
}

function bookFollowUp(meetings, source, templates, newId, nextTime) {
  const date = source.nextDate;
  const previous = meetings.find(m => m.id === source.followUpId && m.status === "scheduled");
  if (!date) {
    if (!previous) return meetings;
    return place(meetings, { ...previous, status: "cancelled" });
  }
  const completed = meetings.filter(m => m.status === "completed" && m.date <= source.date).sort(byDate);
  const due = dueDates(completed, templates).find(d => month(d.date) <= month(date));
  const templateId = due?.templateId || "monthly";
  const template = templates.find(t => t.id === templateId);
  const booked = meetings.filter(m => m.status === "scheduled" && m.date === date && m.id !== previous?.id);
  const existing = booked.find(m => sameFocus(m, source));
  if (booked.length && !existing) fail("A different focus is booked on this date. Choose another follow-up date.", 400);
  if (existing && !(templateId === "quarterly" && existing.templateId === "monthly")) {
    // Reuse an independent booking without taking ownership of it.
    delete source.followUpId;
    return previous ? place(meetings, { ...previous, status: "cancelled" }) : meetings;
  }
  const review = meetings.find(m => m.status === "scheduled" && m.id !== previous?.id &&
    m.templateId === "quarterly" && month(m.date) === month(date));
  if (review && ["monthly", "quarterly"].includes(templateId)) {
    fail("A quarterly review already covers that month. Use its date for the follow-up.");
  }
  const followUp = previous
    ? { ...previous, date, templateId, duration: previous.templateId === templateId ? previous.duration : template.duration }
    : {
        id: newId(), templateId, date, duration: template.duration, status: "scheduled",
        // A quarterly review replacing a check-in on this date keeps the agreed time.
        time: existing?.time ?? nextTime ?? source.time,
        notes: "", reflections: "", discovery: "", decisions: "", actions: "", nextDate: "",
        areaId: source.areaId || "", preparation: "", managerId: source.managerId,
      };
  source.followUpId = followUp.id;
  return place(meetings, followUp);
}

export function saveMeeting({ plan, meeting, nextTime, templates = defaults, today, newId = () => crypto.randomUUID() }) {
  let meetings = plan.meetings || [];
  const existing = meetings.find(m => m.id === meeting.id);
  const entry = { ...existing, ...meeting };
  // Links are internal. A form may never direct us to change an unrelated appointment.
  delete entry.followUpId;
  if (existing?.followUpId) entry.followUpId = existing.followUpId;
  if (!entry.id || !templates.some(t => t.id === entry.templateId) || !validDate(entry.date)) {
    fail("Select a meeting type and a valid date.", 400);
  }
  if (!["scheduled", "completed", "cancelled"].includes(entry.status)) fail("Invalid meeting status.", 400);
  if (entry.status === "completed" && entry.date > today) fail("A future meeting cannot be completed.", 400);
  if (entry.nextDate && (!validDate(entry.nextDate) || entry.nextDate <= entry.date)) {
    fail("Choose a follow-up date after this meeting.", 400);
  }
  if (existing && existing.status !== "scheduled" && entry.status !== existing.status) {
    fail("This meeting has already been closed.");
  }
  if (!existing && entry.status === "cancelled") fail("Select a scheduled meeting to cancel.", 400);

  meetings = place(meetings, entry);
  if (entry.status === "completed" && (existing?.status !== "completed" || existing.nextDate !== entry.nextDate)) {
    meetings = bookFollowUp(meetings, entry, templates, newId, nextTime);
  }
  // Keep the source date in sync if its linked appointment is moved or superseded.
  const byId = new Map(meetings.map(m => [m.id, m]));
  meetings = meetings.map(m => {
    if (!m.followUpId) return m;
    const followUp = byId.get(m.followUpId);
    if (followUp && followUp.status !== "cancelled") return { ...m, nextDate: followUp.date };
    const { followUpId, ...unlinked } = m;
    const review = followUp?.templateId === "monthly" && meetings.find(other =>
      other.templateId === "quarterly" && other.status !== "cancelled" && month(other.date) === month(followUp.date));
    return { ...unlinked, nextDate: review?.date || "" };
  });
  return { ...plan, meetings };
}
