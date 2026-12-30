import { area, button, check, displayDate, e, facts, field, focusSelect, grid, lines, select } from "./ui.mjs";

import { checkLinks, later } from "./retention.mjs";

const activities = { training: "Training", match: "Match", meeting: "Meeting", any: "Any day" };
const labels = { behaviour: "Behaviour to observe", evidence: "Evidence to look for", support: "My support",
  happened: "What happened?", learned: "What did we learn?", keep: "Keep", change: "Change" };

export function experimentList(row, focus, today) {
  const { staff, plan } = row;
  const trials = plan.experiments.filter(x => x.areaId === focus.id);
  const active = trials.filter(x => x.status === "active");
  const finished = trials.filter(x => x.status !== "active");
  return `<section class="sd-trials">
    <div class="sd-line"><h4>Development experiments</h4>${button("experiment", "New experiment", focus.id, "quiet", staff.id)}</div>
    ${active.map(x => `<article><strong>${e(x.title)}</strong>
      <small>${e(x.period || activities[x.activity])} · Review ${displayDate(x.reviewDate)}</small>
      ${x.behaviour !== x.title ? `<p>${e(x.behaviour)}</p>` : ""}
      <div class="sd-tools">${x.startDate > today ? `<small>Starts ${displayDate(x.startDate)}</small>` :
        button("observation", "Record observation", x.id, "", staff.id)}
        ${button("reviewExperiment", "Review experiment", x.id, "", staff.id)}
        ${button("experiment", "Edit experiment", x.id, "quiet", staff.id)}</div></article>`).join("")}
    ${checkLinks(row, focus, today)}
    ${finished.length ? `<details><summary>Past experiments · ${finished.length}</summary>${finished.map(x =>
      `<article><strong>${e(x.title)}</strong><small>${e(x.status)} · ${displayDate(x.reviewedAt)}</small>${facts(labels, x)}</article>`).join("")}</details>` : ""}
  </section>`;
}

export function experimentEditor(row, type, ref, today) {
  const trial = row.plan.experiments.find(x => x.id === ref);
  const focus = row.areas.find(a => a.id === (trial?.areaId || ref));
  const x = trial || { startDate: focus.startDate > today ? focus.startDate : today };
  if (type === "reviewExperiment") {
    const observations = row.plan.observations.filter(o => o.experimentId === x.id);
    return ["Review experiment", `<strong>${e(x.title)}</strong>${facts(labels, x)}
      ${observations.length ? lines(observations.map(o => displayDate(o.date) + " · " + o.observation)) : ""}
      ${area("happened", "What happened?", "", 'maxlength="4000" required')}
      ${area("learned", "What did we learn?")}
      ${grid(area("keep", "What should we keep?") + area("change", "What should we change?"))}
      <div data-reminder>${field("retentionDate", "Observe again in another setting", later(today), "date", `min="${later(today, 1)}"`)}
        <small>Suggested in 30 days. Clear the date for no reminder.</small></div>
      ${check("cancel", "End early. Record the reason above. Any reflections will be kept.", false)}
      <small>Completing an experiment leaves the development status unchanged.</small>`, "Complete experiment"];
  }
  const required = 'maxlength="1200" required';
  if (!trial) {
    // Reuse short, editable focus text only. Never clip or silently save a long plan.
    const title = focus.actions?.length <= 160 && !/[\r\n]/.test(focus.actions) ? focus.actions : "";
    const evidence = focus.evidence?.length <= 1200 ? focus.evidence : "";
    const fortnight = later(x.startDate, 14);
    const review = focus.reviewDate > x.startDate && focus.reviewDate < fortnight ? focus.reviewDate : fortnight;
    return ["New experiment", `<strong>${e(focus.name)}</strong>
      ${field("title", "What will you try?", title, "text", 'maxlength="160" required')}
      ${area("evidence", "What will you look for?", evidence, required)}
      ${field("reviewDate", "Review date", review, "date", `min="${e(focus.startDate)}" required`)}
      <details><summary>More options</summary>
        ${grid(select("activity", "When to observe", Object.entries(activities), "training") +
          field("startDate", "Start date", x.startDate, "date", `min="${e(focus.startDate)}" required`))}
        ${field("period", "Period", "", "text", 'placeholder="Next three sessions" maxlength="180"')}
        ${area("behaviour", labels.behaviour, "", 'maxlength="1200" placeholder="Defaults to what you will try"')}
        ${area("support", labels.support, "", 'maxlength="1200"')}
      </details>`, "Save experiment"];
  }
  return ["Edit experiment", `<strong>${e(focus.name)}</strong>
    ${field("title", "What will you try?", x.title, "text", 'maxlength="160" required')}
    ${grid(select("activity", "When to observe", Object.entries(activities), x.activity || "training") +
      field("period", "Period", x.period, "text", 'placeholder="Next three sessions" maxlength="180"'))}
    ${grid(field("startDate", "Start date", x.startDate, "date", "required") +
      field("reviewDate", "Review date", x.reviewDate, "date", "required"))}
    ${area("behaviour", labels.behaviour, x.behaviour || focus.actions, required)}
    ${area("evidence", labels.evidence, x.evidence, required)}
    ${area("support", labels.support, x.support, 'maxlength="1200"')}`, "Save experiment"];
}

export function observationContext(row, ref, today) {
  const trial = row.plan.experiments.find(x => x.id === ref && x.status === "active");
  const focus = row.areas.find(a => a.id === (trial?.areaId || ref));
  const date = field("date", "Date", today, "date", `required max="${e(today)}"${trial ? ` min="${e(trial.startDate)}"` : ""}`);
  const label = trial ? focus.name + " · " + trial.title : focus?.name;
  const context = trial
    ? `<p>${e(trial.behaviour)}</p><small>Look for · ${e(trial.evidence)}</small>${date}`
    : grid(focusSelect(row.plan, focus?.id) + date) + "<small>Save as General to link a focus later.</small>";
  return { label, context };
}
