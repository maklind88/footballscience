// Meetings are timestamped by the server. A planned date is a team calendar day, not an instant.
const teamDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" });
const fullDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric",
});
const meetingTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/New_York", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const meetingDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/New_York", day: "numeric", month: "short", year: "numeric",
});

export function meetingLabel(meeting, { dateOnly = false } = {}) {
  const time = Date.parse(meeting.createdAt);
  return Number.isFinite(time) ? (dateOnly ? meetingDay : meetingTime).format(time) : "";
}

export function validConversationDate(day) {
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && !day.startsWith("0000")
    && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
}

export function dayLabel(day) {
  return fullDay.format(Date.parse(day));
}

function plusDays(iso, count) {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function currentAgreement({ meetings = [], followUps = [] }) {
  return followUps[0]?.createdAt >= meetings[0]?.createdAt ? followUps[0] : meetings[0];
}

export function profileAnswers({ meetings = [], followUps = [] }) {
  const original = meetings[0];
  // A preference is carried forward only when explicitly chosen during a follow-up.
  const update = followUps.find((entry) => entry.updateFeedback && entry.createdAt >= original?.createdAt);
  return update ? { ...original, feedback: update.support } : original;
}

export function conversationPlan(conversation) {
  const latest = currentAgreement(conversation);
  const today = teamDay.format(new Date());
  const tomorrow = plusDays(today, 1);
  const nextDate = plusDays(today, 28);
  const timestamp = Date.parse(latest.createdAt);
  const proposed = plusDays(Number.isFinite(timestamp) ? teamDay.format(timestamp) : today, 14);
  const scheduled = conversation.nextConversationDate;
  const day = scheduled || (proposed < tomorrow ? tomorrow : proposed);
  const question = latest.playerStep && !latest.reflection
    ? "When did you try what we agreed on? What happened next?"
    : "What felt different for you since we last spoke?";
  return {
    latest, question, nextDate, tomorrow, day, lastDate: meetingLabel(latest),
    dateStatus: !scheduled ? "Suggested" : day < today ? "Overdue" : day === today ? "Today" : "",
  };
}

export function validFollowUp(entry) {
  return !!entry && typeof entry.reflection === "string" && !!entry.reflection.trim()
    && typeof entry.support === "string" && typeof entry.updateFeedback === "boolean"
    && (!entry.updateFeedback || !!entry.support.trim()) && validConversationDate(entry.nextConversationDate)
    && typeof entry.coachName === "string" && !!entry.coachName.trim()
    && typeof entry.createdAt === "string" && Number.isFinite(Date.parse(entry.createdAt))
    && ["player", "coach"].every((role) => {
      const decision = entry[role + "Decision"];
      const step = entry[role + "Step"];
      return typeof step === "string" && (decision === "keep" || (decision === "close" && step === "")
        || (decision === "adjust" && !!step.trim()));
    });
}

export function matchesFollowUp(current, saved, edit) {
  const expectedDate = edit.followUp?.nextConversationDate || edit.nextConversationDate || current.nextConversationDate;
  if (saved.nextConversationDate !== expectedDate || saved.followUps.length !== current.followUps.length + Number(!!edit.followUp)) return false;
  if (!edit.followUp) return true;
  const entry = saved.followUps[0];
  const previous = currentAgreement(current);
  return Object.entries(edit.followUp).every(([key, value]) => entry[key] === value)
    && ["player", "coach"].every((role) => entry[role + "Decision"] !== "keep" || entry[role + "Step"] === previous[role + "Step"]);
}
