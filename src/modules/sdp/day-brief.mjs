import { isMyCommitment } from "./selectors.mjs";
import { voiceEntries } from "./staff-voice.mjs";

function context(row, item) {
  if (!item?.ref) return {};
  const matches = entry => entry.id === item.ref;
  switch (item.kind) {
    case "meeting": return row.scheduled.find(matches);
    case "commitment": return row.open.find(matches);
    case "review": return row.areas.some(matches) ? { areaId: item.ref } : null;
    case "experiment":
    case "retention": return row.plan.experiments.find(matches);
    default: return null;
  }
}

function previousMeetings(plan, matches, booking, commitment, until) {
  const prior = plan.meetings.filter(m => m.status === "completed" && matches(m) && m.date <= until &&
    (!booking?.time || m.date !== booking.date || m.time < booking.time));
  // Explicit follow-ups and meeting commitments belong to the conversation that created them.
  if (commitment?.meetingId) return prior.filter(m => m.id === commitment.meetingId);
  const source = booking && prior.find(m => m.followUpId === booking.id);
  return source ? [source] : prior.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
}

export function dayBrief(model, row, item) {
  const empty = { focus: "", voice: null, observation: null, promise: null, agreement: null };
  if (!model.managed.includes(row) || (item?.staff && item.staff.id !== row.staff.id)) return empty;
  const target = context(row, item);
  if (!target) return empty;
  const { plan, areas, staff } = row;
  const booking = item?.kind === "meeting" && target.id ? target : null;
  const commitment = item?.kind === "commitment" ? target : null;
  const trial = item?.kind === "experiment" || item?.kind === "retention";
  const area = target.areaId ? plan.areas.find(a => a.id === target.areaId)
    : areas.find(a => a.slot === "primary") || areas[0];
  // A general briefing may include unlinked examples, never those from a different focus.
  const matches = record => record.areaId ? record.areaId === area?.id : !target.areaId;
  const until = booking?.date < model.today ? booking.date : model.today;
  const meetings = previousMeetings(plan, matches, booking, commitment, until);
  const [last] = meetings;
  const quote = voiceEntries({ meetings }, () => true)[0];
  const observations = plan.observations.filter(o => matches(o) && (!trial || o.experimentId === target.id) &&
    o.date >= (last?.date || "") && o.date <= until);
  // Observations have day precision. On the same day the most recently added example wins.
  const latest = observations.reduce((a, b) => !a || b.date >= a.date ? b : a, null);
  const meetingIds = new Set(meetings.map(m => m.id));
  const open = row.open.filter(c => matches(c) && (!c.meetingId || meetingIds.has(c.meetingId)))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const mine = c => model.actorId && isMyCommitment(c, staff.id, model.actorId);
  const promise = commitment && mine(commitment) ? commitment : open.find(mine) || null;
  const agreed = last && (last.actions || last.decisions || open.find(c =>
    c.meetingId === last.id && c.owner !== "manager" && c !== promise)?.action);
  return {
    focus: area?.name || "",
    voice: quote ? { text: quote.text, date: quote.date } : null,
    observation: latest ? { text: latest.observation, date: latest.date } : null,
    promise,
    agreement: agreed ? { text: agreed, date: last.date } : null,
  };
}
