import { storySections, storyPicker } from "./season-story.mjs";
import { comparisons } from "./retention.mjs";
import { voiceQuotes } from "./staff-voice.mjs";
import { isDateInHomeSeason } from "../home/home-season-dates.mjs";
import { avatar, button, displayDate, e, empty, header, select, unique } from "./ui.mjs";

const headings = ["Starting point", "What we tried", "What changed", "What we learned", "Next step"];

export function periodOptions(model, plan) {
  const dates = [model.today, ...plan.history.map(i => i.date), ...plan.experiments.map(x => x.startDate),
    ...plan.commitments.filter(c => c.status === "open").map(c => c.dueDate)];
  const years = unique(dates.filter(Boolean).map(d => d.slice(0, 4))).sort().reverse();
  return [...(model.seasons || []).map(s => [s.id, s.label]), ...years.map(y => [y, "Calendar year " + y])];
}

export function inPeriod(model, key) {
  const season = model.seasons?.find(s => s.id === key);
  return date => Boolean(date && (!key || (season ? isDateInHomeSeason(date, season) : date.startsWith(key))));
}

// Record outcomes on the day the trial was reviewed. Preserve the original baseline
// and never reconstruct a past season from today's editable focus fields.
export function passportEntries(plan, includes, focus = "") {
  const groups = new Map();
  function record(id, date, column, text) {
    if ((!text && column !== 0) || !includes(date) || (focus && id !== focus)) return;
    const key = id || "";
    if (!groups.has(key)) groups.set(key, headings.map(() => []));
    if (text) groups.get(key)[column].push({ date, text });
  }
  for (const h of plan.history) {
    if (h.type === "Area" && h.title === "Focus identified") record(h.areaId, h.date, 0, h.startingPoint);
    if (h.type === "Observation" || h.type === "Status" || (h.type === "Evidence" && !h.reference)) {
      record(h.areaId, h.date, 2, h.details);
    }
    if (h.type === "Commitment" && h.details?.startsWith("Completed\n")) {
      record(h.areaId, h.date, 1, h.title);
      record(h.areaId, h.date, 2, h.details.slice("Completed\n".length));
    }
  }
  for (const x of plan.experiments || []) {
    const date = x.reviewedAt?.slice(0, 10);
    if (x.status === "active") {
      record(x.areaId, x.startDate, 4, "Experiment · " + x.title + " · Review " + displayDate(x.reviewDate));
      continue;
    }
    if (x.status === "completed") record(x.areaId, date, 1, x.title + " · " + x.behaviour);
    record(x.areaId, date, 2, (x.status === "cancelled" ? x.title + " · Ended early · " : "") + x.happened);
    record(x.areaId, date, 3, x.learned);
    record(x.areaId, date, 4, [x.keep && "Keep · " + x.keep, x.change && "Change · " + x.change].filter(Boolean).join("\n"));
  }
  for (const m of plan.meetings.filter(m => m.status === "completed")) {
    record(m.areaId, m.date, 3, m.discovery);
    // One review choice keeps both parts of the same agreement together.
    const decision = m.decisions?.trim(), action = m.actions?.trim();
    const agreement = decision && action && decision !== action ?
      "Decision · " + decision + "\nAction · " + action : decision || action;
    record(m.areaId, m.date, 4, agreement);
  }
  for (const c of plan.commitments.filter(c => c.status === "open")) record(c.areaId, c.dueDate, 4, "Due · " + c.action);
  return [...groups].map(([id, columns]) => {
    const area = plan.areas.find(a => a.id === id);
    const fields = columns.map(list => list.reverse().sort((a, b) => b.date.localeCompare(a.date)));
    return { name: area?.name || "General development", fields };
  });
}

function cards(groups, report = false) {
  const line = item => `<p>${e(item.text)} <small>${displayDate(item.date)}</small></p>`;
  return groups.map(({ name, fields }) => `<article><h4>${e(name)}</h4><dl>
    ${fields.map(([item, ...earlier], i) => `<div><dt>${headings[i]}</dt><dd>
      ${item ? line(item) : "<small>Not recorded in this period</small>"}
      ${earlier.length ? `<details${report ? " open" : ""}><summary>${earlier.length} earlier</summary>${earlier.map(line).join("")}</details>` : ""}
    </dd></div>`).join("")}</dl></article>`).join("");
}

export function passport(model, row, filters) {
  const groups = passportEntries(row.plan, inPeriod(model, filters.season), filters.focus);
  return `<section class="sd-passport">
    ${header("Development Passport", button("passport", "Season summary", filters.season, "", row.staff.id))}
    ${comparisons(row.plan, inPeriod(model, filters.season), filters.focus)}
    ${voiceQuotes(row.plan, inPeriod(model, filters.season), filters.focus)}
    ${cards(groups) || empty("Capture a starting point, try one change and return here to review it together.")}
  </section>`;
}

// Apply the same focus before generating selection keys, counts and PDF data.
// Staff Voice and milestones also read the plan outside the passport cards.
function reportData(model, row, key, focus) {
  const includes = inPeriod(model, key);
  const source = row.plan;
  const area = focus && source.areas.find(a => a.id === focus);
  const belongs = item => Boolean(area) && item.areaId === focus;
  const plan = focus ? {
    profile: {}, areas: area ? [area] : [],
    history: source.history.filter(belongs), meetings: source.meetings.filter(belongs),
    experiments: source.experiments.filter(belongs), commitments: source.commitments.filter(belongs),
    observations: source.observations.filter(belongs),
  } : source;
  const groups = passportEntries(plan, includes);
  const focusName = focus ? area?.name || "Unavailable focus" : "";
  const sections = storySections(plan, groups, includes);
  return { plan, includes, groups, focusName, sections };
}

export function exportSections(model, row, key, focus = "") {
  const { sections, focusName } = reportData(model, row, key, focus);
  return { name: row.staff.name, sections, focusName };
}

export function seasonSummary(model, row, selection, focus = "") {
  const current = model.seasons?.find(s => isDateInHomeSeason(model.today, s));
  const key = selection || current?.id || model.today.slice(0, 4);
  const { staff } = row;
  const { plan, includes, groups, focusName, sections } = reportData(model, row, key, focus);
  const meetings = plan.meetings.filter(m => m.status === "completed" && includes(m.date)).length;
  const observations = plan.observations.filter(o => includes(o.date)).length;
  return `<div class="sd-person">${avatar(staff)}<div><h3>${e(staff.name)}</h3><small>${e(row.role)}</small></div></div>
    ${focusName ? `<p><strong>Focus · ${e(focusName)}</strong></p>` : ""}
    ${select("passportSeason", "Season", periodOptions(model, row.plan), key)}
    ${storyPicker(sections)}
    <div class="sd-passport sd-report">
      <span class="sd-eyebrow">Season Story · Annual conversation</span>
      <p>Completed conversations · ${meetings} &nbsp; Observations · ${observations}</p>
      ${voiceQuotes(plan, includes)}
      ${cards(groups, true) || empty("No development entries recorded for this period.")}
      <h4>Looking ahead</h4><p>Which change is worth keeping next season? What support will make that possible?</p>
    </div>`;
}
