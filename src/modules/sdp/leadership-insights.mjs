import { promiseHistory } from "./leadership-focus.mjs";
import { reflectionQuestions } from "./guidance.mjs";
import { button, displayDate, e, lines } from "./ui.mjs";

const themes = [
  ["Listening", /listen|interrupt|lyssn|avbröt|avbryt/i, "Leave room for a full answer before offering your view."],
  ["Questions", /question|fråg/i, "Start with a question about a specific moment and wait for their example."],
  ["Clarity", /clarity|clearer|tydlig|otyd/i, "Ask the other person to describe the next step in their own words."],
  ["Ownership", /ownership|responsibility|ansvar|ägarskap/i, "Let the staff member choose the next experiment and the evidence."],
  ["Feedback", /feedback|återkoppl/i, "Ask what kind of feedback would help most before sharing yours."],
];

export function leadershipSignals(model, entries, includes) {
  const contacts = [];
  let total = 0, strength = 0;
  for (const { staff, plan } of model.managed) {
    if (staff.id === model.actorId) continue;
    const records = [...plan.meetings.filter(m => m.status === "completed" && (m.completedBy || m.managerId) === model.actorId),
      ...plan.observations.filter(o => o.actorId === model.actorId)].filter(r => includes(r.date) && r.date <= model.today);
    const strengths = new Set(plan.areas.filter(a => a.strength).map(a => a.id));
    strength += records.filter(r => strengths.has(r.areaId)).length;
    total += records.length;
    contacts.push({ name: staff.name, id: staff.id,
      booked: plan.meetings.some(m => m.status === "scheduled" && m.date >= model.today),
      count: records.length, date: records.map(r => r.date).sort().at(-1) || "" });
  }
  const overdue = entries.filter(r => r.kind === "open" && r.date < model.today);
  const notes = entries.filter(r => r.kind === "reflection").map(r =>
    r.text.split("\n").filter(line => !reflectionQuestions.includes(line.trim())).join("\n"));
  const recurring = themes.map(([label, pattern, prompt]) => ({
    label, prompt, count: notes.filter(body => pattern.test(body)).length,
  })).filter(t => t.count >= 2).sort((a,b) => b.count - a.count);
  const quiet = contacts.filter(c => !c.date).map(({ name, date }) => ({ name, date }));
  const oldest = contacts.filter(c => c.date).sort((a,b) => a.date.localeCompare(b.date));
  const next = overdue.length ? "Revisit an overdue promise. Agree on a new date or close it together." :
    recurring[0]?.prompt || (quiet.length ? "Arrange a check-in with someone you have no recorded contact with this period." :
      !strength ? "Ask for a strength they want to use more often. Observe it in the next session." :
        "Choose one thing to do differently and revisit it after your next conversation.");
  const contact = contacts.filter(c => !c.booked).sort((a,b) => a.date.localeCompare(b.date))[0];
  const promise = entries.filter(r => r.kind === "open").sort((a,b) => a.date.localeCompare(b.date))[0];
  return { quiet, oldest, overdue, strength, total, recurring, next, contact, promise };
}

export function leadershipInsights(model, entries, includes) {
  const { quiet, oldest, overdue, strength, total, recurring, next, contact, promise } = leadershipSignals(model, entries, includes);
  const checkIn = contact ? `<div class="sd-line">
    <div><strong>Check in with ${e(contact.name)}</strong>
    <small>${contact.date ? "Last recorded contact · " + displayDate(contact.date) : "No recorded contact this period"}</small></div>
    ${button("meeting", "Schedule meeting", "", "quiet", contact.id)}</div>` : "";
  const task = promise ? `<div class="sd-line">
    <div><strong>${e(promise.text)}</strong>
    <small>My promise · ${e(promise.name)} · ${promise.date < model.today ? "Overdue" : "Due"} ${displayDate(promise.date)}</small></div>
    ${button("followUp", "Follow up", promise.id, "quiet", promise.staffId)}</div>` : "";
  const priority = includes(model.today) && (checkIn || task) ?
    `<section class="sd-stack sd-priorities" aria-label="My next steps">${checkIn}${task}</section>` : "";
  const details = `<section class="sd-insights">
    <h3>Where did I spend my time?</h3>
    <p>My completed meetings and observations · ${total}</p>
    ${quiet.length ? `<details><summary>No recorded contact · ${quiet.length}</summary>${lines(quiet.map(c => c.name))}</details>` : ""}
    ${oldest.length ? `<details><summary>Longest since contact · ${e(oldest[0].name)} · ${displayDate(oldest[0].date)}</summary>
      ${lines(oldest.map(c => c.name + " · " + displayDate(c.date)))}</details>` : ""}
    <p>${total ? `${strength} of ${total} linked to a focus marked as a strength.` : "Link an observation to a strength to see it here."}</p>
    <small>Based on records with other staff in this period and current strength labels. Informal conversations may be missing.</small>
    ${oldest.length ? `<details><summary>Recorded contact by person</summary>${lines([...oldest].sort((a,b) => a.name.localeCompare(b.name))
      .map(c => c.name + " · " + c.count))}</details>` : ""}
    ${promiseHistory(model, includes)}
    <h4>My overdue promises · ${overdue.length}</h4>
    ${overdue.length ? lines([...overdue].reverse().map(c => c.name + " · " + c.text + " · " + displayDate(c.date))) :
      "<p>No outstanding promises past their due date in this period.</p>"}
    <h4>Recurring themes in my reflections</h4>
    ${recurring.length ? lines(recurring.map(t => t.label + " · " + t.count + " reflections")) : "<p>No recurring themes yet.</p>"}
    <small>Matches English and Swedish keywords in at least two of your answers. Each reflection counts once per theme.</small>
    <div class="sd-intention"><strong>One thing to try next month</strong><p>${e(next)}</p></div>
  </section>`;
  return { priority, details };
}
