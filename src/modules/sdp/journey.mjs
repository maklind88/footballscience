import { inPeriod, passport, periodOptions } from "./passport.mjs";
import { button, displayDate, e, empty, filter, unique } from "./ui.mjs";

// Use recorded changes only. Planned actions and a target are not proof of progress.
function evidence(item) {
  if (item.type === "Commitment" && item.details?.startsWith("Completed\n")) {
    return item.title + " · " + item.details.slice("Completed\n".length);
  }
  if (item.type === "Evidence" && item.reference) return "";
  if (["Observation", "Evidence", "Experiment review", "Status", "Reflection", "Milestone", "Completed"].includes(item.type)) {
    return item.details || item.title;
  }
  return "";
}

export function monthlyChanges(events) {
  const groups = new Map();
  for (const item of events) {
    const text = evidence(item);
    if (!item.areaId || !text) continue;
    if (!groups.has(item.areaId)) groups.set(item.areaId, new Map());
    const months = groups.get(item.areaId);
    const key = item.date.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push({ date: item.date, type: item.type, text });
  }
  return groups;
}

function moment(record) {
  return `<div><small>${displayDate(record.date)} · ${e(record.type)}</small><p>${e(record.text)}</p></div>`;
}

function progress(plan, events) {
  const groups = monthlyChanges(events);
  if (!groups.size) return "";
  const month = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });
  return `<section class="sd-progress"><h4>Change over time</h4>${[...groups].map(([id, months]) => {
    const area = plan.areas.find(a => a.id === id);
    if (!area) return "";
    return `<section><strong>${e(area.name)}${area.archivedAt ? " · Archived" : ""}</strong>
      ${[...months].reverse().map(([date, moments]) => {
        const [latest, ...more] = moments;
        return `<div class="sd-month"><strong>${month.format(new Date(date + "-01T12:00"))}</strong>
          <div>${moment(latest)}
          ${more.length ? `<details><summary>Show ${more.length} earlier ${more.length === 1 ? "entry" : "entries"}</summary>
            ${more.map(moment).join("")}</details>` : ""}</div>
        </div>`;
      }).join("")}
    </section>`;
  }).join("")}</section>`;
}

export function journey(model, row, f) {
  const { plan, staff } = row;
  const includes = inPeriod(model, f.season);
  const events = plan.history.filter(item => includes(item.date) &&
    (!f.focus || item.areaId === f.focus) && (!f.event || item.type === f.event))
    .reverse().sort((a, b) => b.date.localeCompare(a.date));
  const filtered = f.event || f.focus || f.season;
  const unlinked = row.areas.length ? plan.observations.filter(o => !o.areaId).length : 0;
  return `<details data-section="journey" ${filtered ? "open" : ""}>
    <summary>Development Passport & history${unlinked ? ` · ${unlinked} to link` : ""}</summary>
    <section class="sd-journey">
    <details ${filtered ? "open" : ""}><summary>Filter development journey</summary>
    <div class="sd-tools sd-filters">
      ${filter("season", "Season", periodOptions(model, plan), f)}
      ${filter("focus", "Development area", plan.areas.map(a => [a.id, a.name + (a.archivedAt ? " · Archived" : "")]), f)}
      ${filter("event", "Event", unique(plan.history.map(i => i.type)).sort(), f)}
    </div></details>
    ${f.event ? "" : passport(model, row, f)}
    <details ${filtered || unlinked ? "open" : ""}><summary>Development Journey · ${events.length} entries</summary>
    ${progress(plan, events)}
    <h4>Full history</h4>
    <ol class="sd-timeline">${events.map(item => {
      const observation = plan.observations.find(o => o.id === item.reference);
      const focus = plan.areas.find(a => a.id === item.areaId);
      const actor = model.staff.find(s => s.id === item.actorId);
      return `<li><small>${displayDate(item.date)} · ${e(item.type)}${focus ? " · " + e(focus.name) : ""}${actor ? " · " + e(actor.name) : ""}</small>
        <strong>${e(item.title)}</strong><p>${e(item.details)}</p>
        ${observation?.question && item.type === "Observation" ? "<p>Follow up · " + e(observation.question) + "</p>" : ""}
        ${observation && !observation.areaId && row.areas.length && item.type === "Observation" ?
          button("linkObservation", "Link to focus", observation.id, "quiet", staff.id) : ""}
        ${observation?.attachment && (item.type === "Observation" || f.event === "Evidence") ? button("download", observation.attachment.name, observation.attachment.id, "quiet", staff.id) : ""}
        ${item.type === "Meeting" && item.reference ? button("meeting", "View meeting", item.reference, "quiet", staff.id) : ""}
      </li>`;
    }).join("")}</ol>${events.length ? "" : empty("Your development history will appear here.")}</details></section></details>`;
}
