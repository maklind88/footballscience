import { shiftMonths } from "./process.mjs";
import { isMyCommitment } from "./selectors.mjs";
import { area, button, e, header, lines } from "./ui.mjs";

const monthName = value => new Date(value + "-01T12:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const personalNotes = model => (model.privateNotes[model.actorId]?.notes || []).filter(n => n.kind === "leadershipFocus");

export function focusEditor(model, month) {
  const saved = personalNotes(model).findLast(n => n.month === month);
  return ["My Leadership Focus", `<span class="sd-eyebrow">Private · ${monthName(month)}</span>
    ${area("body", "One behaviour to practise", saved?.body, 'required maxlength="500" placeholder="Give people time to answer before I offer my view."')}
    ${area("review", "What changed in my leadership? · Optional", saved?.review)}`, "Save privately"];
}

export function monthlyFocus(model, includes) {
  if (!model.managed.some(r => r.staff.id === model.actorId)) return "";
  const months = new Map(personalNotes(model).map(n => [n.month, n]));
  const current = model.today.slice(0, 7);
  const next = shiftMonths(model.today, 1).slice(0, 7);
  const edit = (key, label) => button("leadershipFocus", label, key, "quiet", model.actorId);
  const record = key => `<div><strong>${monthName(key)}</strong>
    <p>${e(months.get(key)?.body || "Which behaviour will you practise?")}</p>
    ${months.get(key)?.review ? `<p>${e(months.get(key).review)}</p>` : ""}
    ${edit(key, months.has(key) ? "Review focus" : "Set focus")}</div>`;
  const past = [...months.keys()].filter(key => key !== current && key !== next && includes(key + "-01")).sort().reverse();
  const active = includes(model.today);
  if (!active && !past.length && ![next,current].some(key => includes(key + "-01") && months.has(key))) return "";
  return `<section class="sd-intention sd-personal">${header("My Leadership Focus")}
    ${active || (includes(current + "-01") && months.has(current)) ? record(current) : ""}
    ${active && !months.has(next) ? edit(next, "Plan next month") :
      (active || includes(next + "-01")) && months.has(next) ? record(next) : ""}
    ${past.length ? `<details><summary>Previous focuses · ${past.length}</summary>${past.map(record).join("")}</details>` : ""}
  </section>`;
}

export function promiseHistory(model, includes) {
  const repeated = [], months = new Map();
  let closed = 0, open = 0;
  const counts = key => {
    if (!months.has(key)) months.set(key, { contacts: 0, completed: 0 });
    return months.get(key);
  };
  for (const { plan, staff } of model.managed) {
    if (staff.id !== model.actorId) {
      for (const r of [...plan.observations.filter(o => o.actorId === model.actorId),
        ...plan.meetings.filter(m => m.status === "completed" && (m.completedBy || m.managerId) === model.actorId)]) {
        if (includes(r.date) && r.date <= model.today) counts(r.date.slice(0, 7)).contacts++;
      }
    }
    const delayed = new Map();
    for (const h of plan.history) {
      if (h.type === "Commitment" && h.reference && includes(h.date) && h.details?.startsWith("Rescheduled from ")) {
        delayed.set(h.reference, (delayed.get(h.reference) || 0) + 1);
      }
    }
    for (const c of plan.commitments) {
      if (!isMyCommitment(c, staff.id, model.actorId) || c.status === "cancelled") continue;
      if (c.status === "completed" && c.completedDate && includes(c.completedDate)) {
        closed++;
        counts(c.completedDate.slice(0, 7)).completed++;
      }
      if (c.status === "open" && c.dueDate <= model.today && includes(c.dueDate)) open++;
      if (delayed.get(c.id) >= 2) repeated.push(staff.name + " · " + c.action + " · Moved " + delayed.get(c.id) + " times");
    }
  }
  return `<p>My promises · ${closed} completed in this period · ${open} still due</p>
    ${repeated.length ? `<details><summary>Rescheduled more than once · ${repeated.length}</summary>${lines(repeated)}</details>` : ""}
    ${months.size ? `<details><summary>Month by month</summary>${lines([...months.keys()].sort().map(k =>
      monthName(k) + " · Contacts " + months.get(k).contacts + " · Promises completed " + months.get(k).completed))}</details>` : ""}`;
}
