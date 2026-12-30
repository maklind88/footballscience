import { isDateInHomeSeason } from "../home/home-season-dates.mjs";
import { monthlyFocus } from "./leadership-focus.mjs";
import { leadershipInsights } from "./leadership-insights.mjs";
import { isMyCommitment } from "./selectors.mjs";
import { area, displayDate, e, empty, select, unique } from "./ui.mjs";
import { reflectionQuestions } from "./guidance.mjs";

export function reflectionForm() {
  return `<span class="sd-eyebrow">Private · Only you</span>
    <p>Choose any questions that help. Your answers stay out of the meeting record.</p>
    ${[0, 2, 4].map(i => area("answer" + i, reflectionQuestions[i])).join("")}
    ${area("body", "What could I do differently next time?")}`;
}

export function reflectionBody(input) {
  const answers = reflectionQuestions.flatMap((question, i) => {
    const text = input["answer" + i]?.trim();
    return text ? [question + "\n" + text] : [];
  });
  const body = [...answers, input.body?.trim()].filter(Boolean).join("\n\n");
  if (!body) throw new Error("Write at least one reflection before saving.");
  if (body.length > 14000) throw new Error("Keep your combined reflection under 14,000 characters.");
  return body;
}

// Only the author's scoped notes are eligible. Never pull text from a staff member's formal reflections.
export function leadershipEntries({ managed, privateNotes, actorId }) {
  const items = [];
  for (const { plan, staff } of managed) {
    for (const note of privateNotes[staff.id]?.notes || []) {
      if (note.kind !== "reflection") continue;
      const meeting = plan.meetings.find(m => m.id === note.meetingId);
      items.push({ kind: "reflection", date: meeting?.date || note.createdAt.slice(0, 10), name: staff.name, text: note.body });
    }
    for (const item of plan.commitments) {
      if (!["open", "completed"].includes(item.status) || !isMyCommitment(item, staff.id, actorId)) continue;
      const date = item.status === "completed" ? item.completedDate : item.dueDate;
      if (date) items.push({ kind: item.status, date, name: staff.name, text: item.action, staffId: staff.id, id: item.id });
    }
  }
  return items.sort((a,b) => b.date.localeCompare(a.date));
}

export function leadershipSummary(model, selected) {
  const seasons = model.seasons || [];
  const entries = leadershipEntries(model);
  const dates = model.managed.flatMap(({ plan }) => [...plan.observations.filter(o => o.actorId === model.actorId),
    ...plan.meetings.filter(m => m.status === "completed" && (m.completedBy || m.managerId) === model.actorId)].map(i => i.date));
  const focuses = (model.privateNotes[model.actorId]?.notes || []).filter(n => n.kind === "leadershipFocus");
  const years = unique([model.today, ...focuses.map(n => n.month), ...dates, ...entries.map(item => item.date)].map(date => date.slice(0, 4))).sort().reverse();
  const current = seasons.find(s => isDateInHomeSeason(model.today, s));
  const key = selected ?? current?.id ?? model.today.slice(0, 4);
  const season = seasons.find(s => s.id === key);
  const includes = date => season ? isDateInHomeSeason(date, season) : date.startsWith(key);
  const visible = entries.filter(item => includes(item.date));
  // Carry overdue work into the current view without changing the period's statistics.
  const isCurrent = includes(model.today);
  const outstanding = entries.filter(item => item.kind === "open" &&
    (includes(item.date) || (isCurrent && item.date < model.today))).reverse();
  function group(kind, label, message) {
    const records = kind === "open" ? outstanding : visible.filter(item => item.kind === kind);
    return `<section class="sd-review"><h3>${label} · ${records.length}</h3>
      ${records.map(item => `<article>
        <small>${e(item.name)} · ${kind === "open" ? "Due " : ""}${displayDate(item.date)}</small>
        <p>${e(item.text)}</p></article>`).join("") || empty(message)}</section>`;
  }
  const { priority, details } = leadershipInsights(model, visible, includes, outstanding[0]);
  return `<span class="sd-eyebrow">Private · Only you</span>
    ${select("leadershipSeason", "Season", [...seasons.map(s => [s.id, s.label]), ...years.map(y => [y, "Calendar year " + y])], key)}
    ${priority}
    ${monthlyFocus(model, includes)}
    <details><summary>Contact & promise details</summary>${details}</details>
    <details><summary>Reflections & history</summary>
    <p class="sd-hint">Reflections use the conversation date when available. Completed promises use their completion date. The current period includes earlier promises still to do.</p>
    ${group("reflection", "My reflections", "After a conversation, choose Leadership reflection to add your own notes.")}
    ${group("open", "Still to do", "No open promises due in this period.")}
    ${group("completed", "What I followed through on", "No promises completed in this period.")}
    </details>`;
}
