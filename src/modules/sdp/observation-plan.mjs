import { isScheduleTrainingEvent, selectScheduleEventsForDate } from "../schedule/events.mjs";
import { avatar, button, e, empty, header } from "./ui.mjs";

// Keep only transient display context. Neither events nor attendance go into staff records.
export function activitiesForDay(schedule, day) {
  return selectScheduleEventsForDate(schedule, day).filter(event =>
    event.type === "match" || event.type === "meeting" || isScheduleTrainingEvent(event))
    .map(event => ({ type: ["match", "meeting"].includes(event.type) ? event.type : "training",
      label: [event.time, event.title || event.type].filter(Boolean).join(" · ") }));
}

export function observationPlan({ managed, today, activities = [], library }) {
  const prompts = [];
  for (const { staff, areas, plan } of managed) {
    for (const focus of areas) {
      if (focus.startDate > today) continue;
      const candidates = plan.experiments.filter(x => x.status === "active" && x.areaId === focus.id &&
        x.startDate <= today && today <= x.reviewDate);
      if (!candidates.length) candidates.push(null);
      const agreement = plan.commitments.filter(c => c.areaId === focus.id && c.status === "open" &&
        c.owner !== "manager").sort((a,b) => a.dueDate.localeCompare(b.dueDate))[0];
      for (const trial of candidates) {
        const type = trial?.activity || "training";
        const slots = activities.filter(a => a.type === type);
        if (type !== "any" && !slots.length) continue;
        const latest = plan.observations.filter(o => o.areaId === focus.id && o.date <= today &&
          (!trial || o.experimentId === trial.id)).map(o => o.date).sort().at(-1);
        const behaviour = trial?.behaviour || focus.actions?.trim().split("\n").at(-1) || agreement?.action || focus.desired ||
          library.competencies.find(c => c.id === focus.competencyId)?.behaviours[0];
        if (!behaviour) continue;
        prompts.push({ staff, ref: trial?.id || focus.id, label: trial?.title || focus.name, behaviour,
          context: slots.map(a => a.label).join(" / ") || "Any time today", latest: latest || "",
          due: trial?.reviewDate || focus.reviewDate, trial: Boolean(trial) });
      }
    }
  }
  return prompts.sort((a,b) => Number(a.latest === today) - Number(b.latest === today) ||
    Number(b.trial) - Number(a.trial) || a.latest.localeCompare(b.latest) || a.due.localeCompare(b.due));
}

export function watchPanel(model) {
  const items = observationPlan(model);
  const seen = items.filter(i => i.latest === model.today).length;
  function entry(i) {
    return `<article><div class="sd-person">${avatar(i.staff)}<div><strong>${e(i.staff.name)}</strong>
      <small>${e(i.label)}</small></div></div><p>${e(i.behaviour)}</p><div class="sd-line">
      <small>${e(i.context)}${i.latest === model.today ? " · Observed today" : ""}</small>
      ${button("observation", "Add observation", i.ref, "quiet", i.staff.id)}</div></article>`;
  }
  return `<section class="sd-watch">${header("What to observe today")}
    ${items.slice(0, 3).map(entry).join("") || empty(model.managed.some(r => r.areas.length)
      ? "No matching activity today. You can still record an observation."
      : "Add a focus to see suggestions for training days.")}
    ${items.length > 3 ? `<details><summary>Show ${items.length - 3} more${seen ? " · " + seen + " observed today" : ""}</summary>
      ${items.slice(3).map(entry).join("")}</details>` : ""}</section>`;
}
