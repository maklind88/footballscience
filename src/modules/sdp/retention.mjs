import { area, button, displayDate, e, field, grid, select } from "./ui.mjs";

export function later(date, days = 30) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function pendingCheck(plan, trial) {
  return trial.status === "completed" && trial.retentionDate &&
    plan.areas.some(a => a.id === trial.areaId && !a.archivedAt) &&
    !plan.observations.some(o => o.retention && o.experimentId === trial.id);
}

function firstExample(plan, x) {
  const initial = plan.observations.filter(o => o.experimentId === x.id && !o.retention)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const when = initial ? "First observation · " + displayDate(initial.date) : "Experiment review · " + displayDate(x.reviewedAt);
  return `<div><small>${when}</small><p>${e(initial?.observation || x.happened)}</p></div>`;
}

export function checkLinks(row, focus, today) {
  return row.plan.experiments.filter(x => x.areaId === focus.id && pendingCheck(row.plan, x)).map(x =>
    `<div class="sd-line sd-checkback"><div><strong>${e(x.title)}</strong><small>Check again · ${displayDate(x.retentionDate)}</small></div>
    ${button("retention", x.retentionDate > today ? "Review reminder" : "Observe again", x.id, "quiet", row.staff.id)}</div>`).join("");
}

export function retentionEditor(row, ref, today) {
  const x = row.plan.experiments.find(t => t.id === ref && pendingCheck(row.plan, t));
  const due = x.retentionDate <= today;
  const actions = [["move", "Change reminder date"], ["skip", "Remove reminder"]];
  if (due) actions.unshift(["observe", "Record a new example"]);
  return ["Has the change lasted?", `<h3>${e(x.title)}</h3><p>${e(x.behaviour)}</p>
    ${firstExample(row.plan, x)}
    ${select("checkAction", "Check again · " + displayDate(x.retentionDate), actions)}
    <fieldset data-recheck ${due ? "" : "disabled hidden"}><legend>Try a different situation</legend>
      ${grid(field("context", "Setting", "", "text", 'maxlength="160" required placeholder="e.g. Match under pressure"') +
        field("date", "Date", today, "date", `required min="${e(x.retentionDate)}" max="${e(today)}"`))}
      ${area("observation", "What happened this time?", "", 'required maxlength="4000"')}
    </fieldset>
    <fieldset data-move ${due ? "disabled hidden" : ""}><legend>Reminder</legend>
      ${field("retentionDate", "New date", due ? later(today, 7) : x.retentionDate, "date", `required min="${later(today, 1)}"`)}
    </fieldset>`, "Save"];
}

export function retentionCommand(row, ref, input) {
  const trial = row.plan.experiments.find(x => x.id === ref);
  if (input.checkAction !== "observe") return { type: "reminder", id: ref, retentionDate: input.checkAction === "move" ? input.retentionDate : "" };
  return { type: "observation", areaId: trial.areaId, experimentId: ref, retention: true,
    date: input.date, observation: input.observation, context: input.context };
}

export function comparisons(plan, includes, focus) {
  return plan.observations.filter(o => o.retention && includes(o.date) && (!focus || o.areaId === focus)).map(o => {
    const x = plan.experiments.find(t => t.id === o.experimentId);
    if (!x) return "";
    return `<section class="sd-comparison"><h4>Has it lasted? · ${e(x.title)}</h4>
      <div class="sd-grid">${firstExample(plan, x)}
        <div><small>${e(o.context)} · ${displayDate(o.date)}</small><p>${e(o.observation)}</p></div></div>
      <small>What held up in a new setting? Ask for their perspective.</small></section>`;
  }).join("");
}
