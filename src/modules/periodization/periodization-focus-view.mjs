import { focusOptions } from "./periodization-focus.mjs";

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const stamp = date => weekday.format(Date.parse(date)) + " " + Number(date.slice(-2));
const md = (day, escape) => day.md ? '<small class="pf-md">' + escape(day.md) + '</small>' : "";

function choice(view, day, option, index, list, escape) {
  const { label } = option;
  const exists = day.subPhases.includes(label);
  const selected = view.index === index && day.date === view.date;
  const n = view.counts.get(label) || 0;
  const count = n + (n === 1 ? " day" : " days");
  const title = stamp(day.date) + ": " + label + (exists ? ", planned" : ", add focus");
  return `<button type="button" class="pf-choice" data-pf-choice="${index}" data-pf-date="${day.date}"
    aria-label="${escape(title + ", " + count + " in prior four weeks")}" title="${escape(title)}"
    ${exists ? "disabled" : 'aria-pressed="' + selected + '"'}>
    <span aria-hidden="true">${exists ? "&#10003;" : selected ? "&#9679;" : "+"}</span>
    ${list ? "<span>" + escape(label) + "</span><small>" + count + "</small>" : ""}
  </button>`;
}

function confirmation(view, escape) {
  const { preview, receipt, date, index } = view;
  if (!preview && !receipt) return "";
  const label = focusOptions[index].label;
  const undo = receipt && view.canUndo && !receipt.undone;
  const summary = receipt ? (receipt.undone ? "Undone" : "Added") : "Add";
  const note = preview?.matchPhases ? "Also adds " + escape(preview.matchPhases.at(-1)) :
    preview ? "Match phase unchanged" : "Saved to Change History";
  return `<div class="pf-confirm">
    <div role="status"><strong>${stamp(date)} · ${summary} ${escape(label)}</strong><small>${note}</small></div>
    <div>${preview ? '<button type="button" data-pf-action="cancel">Cancel</button><button type="button" data-pf-action="add">Add focus</button>' :
      (undo ? '<button type="button" data-pf-action="undo">Undo</button>' : "") +
      '<button type="button" data-pf-action="done">Done</button>'}</div>
  </div>`;
}

function matrix(view, escape) {
  const days = view.days;
  const columns = days.map(day => `<span>${stamp(day.date)}${md(day, escape)}</span>`).join("");
  const rows = focusOptions.map((option, index) => {
    const actions = days.map(day => choice(view, day, option, index, false, escape)).join("");
    const group = index === 0 || option.phase !== focusOptions[index - 1].phase;
    return `<div class="pf-row${group ? " pf-group" : ""}">
      <span>${group && option.phase !== option.label ? "<small>" + escape(option.phase) + "</small>" : ""}${escape(option.label)}</span>
      ${actions}<span>${view.counts.get(option.label) || 0}</span>
    </div>${index === view.index ? confirmation(view, escape) : ""}`;
  });
  return `<div class="pf-matrix pf-cols-${days.length}" role="group" aria-label="Tactical focus matrix">
    <div class="pf-row pf-head"><span>Sub phase</span>${columns}<span>Prior 4 weeks<small>Days</small></span></div>
    ${rows.join("")}
  </div>`;
}

function list(view, escape) {
  const days = view.days.map(day => {
    const labels = day.subPhases.join(", ") || "No focus set";
    return `<button type="button" class="pf-day" data-pf-day="${day.date}" aria-pressed="${day.date === view.date}">
      <strong>${stamp(day.date)}</strong><span>${md(day, escape)}</span><span>${escape(labels)}</span>
    </button>`;
  });
  const day = view.days.find(item => item.date === view.date);
  const picks = focusOptions.map((option, index) => {
    const end = (index % 2 === 1 || index === focusOptions.length - 1) &&
      Math.floor(view.index / 2) === Math.floor(index / 2);
    return choice(view, day, option, index, true, escape) + (end ? confirmation(view, escape) : "");
  });
  return `<div class="pf-list" role="group" aria-label="Training days">${days.join("")}
    <div class="pf-prompt"><strong>${stamp(day.date)} · Add focus</strong><small>Prior 4 weeks</small></div>
    <div class="pf-picks">${picks.join("")}</div>
  </div>`;
}

export function renderFocusPlanner(view, escape) {
  const planned = view.days.filter(day => day.subPhases.length).length;
  const total = view.days.length;
  return `<div class="pf-summary"><strong>${planned} of ${total} training ${total === 1 ? "day" : "days"} with a sub phase</strong>
    <small>&#10003; Planned &nbsp; + Add focus</small></div>
    ${matrix(view, escape)}${list(view, escape)}`;
}
