import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";

const calendar = new Intl.DateTimeFormat("en-GB",
  { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const summary = parts => esc(parts.filter(Boolean).join(" · "));

function principleGroups(plan, block) {
  const seen = new Set();
  return [["Exercise", block?.principles], ["Team", plan.team], ["Mini-game", plan.miniGame]]
    .map(([label, items]) => [label, (items || []).filter(p => {
      const key = p.toLowerCase().replace(/\.$/, "").replaceAll("\u2019", "'");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })]).filter(([, items]) => items.length);
}

export function setPrinciple(draft, principle) {
  draft.principle = principle;
  if (!draft.editedQuestion) {
    const action = principle.replace(/\.$/, "");
    if (!action || action.endsWith("?")) draft.question = action;
    else if (/^(attack|create|drive|find|move|pass|play|press|protect|recover|scan|support|disorganise)\b/i.test(action)) {
      draft.question = `Did we ${action[0].toLowerCase() + action.slice(1)}?`;
    } else draft.question = `Did we use “${action}” on this attempt?`;
  }
}

export function setExercise(draft, plan, index) {
  const block = plan.blocks[index];
  draft.block = block ? index : "";
  draft.exercise = block?.title || "";
  draft.time = block ? block.time : plan.blocks.length ? "" : plan.time || "";
  const groups = principleGroups(plan, block);
  const only = groups.length === 1 && groups[0][1].length === 1 && groups[0][1][0];
  setPrinciple(draft, block?.principles?.[0] || only || "");
}

export function applyPlan(draft, plan, follow) {
  draft.date = plan.date || draft.date;
  draft.manual = !plan.days?.some(day => day.date === draft.date);
  const match = plan.blocks.findIndex(b => b.title === draft.exercise);
  const keepExercise = follow || (!draft.block && draft.exercise);
  const index = match >= 0 ? String(match) : keepExercise ? "" : "0";
  const { exercise, time } = draft;
  setExercise(draft, plan, index);
  if (index === "") {
    draft.exercise = exercise;
    if (!follow && time) draft.time = time;
  }
}

function dayPicker({ plan, today, draft }) {
  const days = plan.days || [];
  if (!days.length) return "";
  const next = days.find(d => d.date > today);
  const option = day => {
    const relative = day.date === today ? "Today" : day === next ? "Next" : "";
    const count = day.count ? day.count + (day.count === 1 ? " exercise" : " exercises") : day.time;
    return `<option value="${esc(day.date)}" ${day.date === draft.date && !draft.manual ? "selected" : ""}>
      ${summary([relative, calendar.format(new Date(day.date)), count])}</option>`;
  };
  const group = (label, rows) => rows.length ?
    `<optgroup label="${label}">${rows.map(option).join("")}</optgroup>` : "";
  return `<label>Training day<select name="trainingDay">
    ${group("Today & upcoming", days.filter(d => d.date >= today))}
    ${group("Previous training", days.filter(d => d.date < today).reverse())}
    <option value="" ${draft.manual ? "selected" : ""}>Other date</option>
  </select></label>`;
}

export function trainingFields(vm) {
  const { plan, draft } = vm;
  const picker = dayPicker(vm);
  const custom = !picker || draft.manual;
  const date = `<input name="date" type="${custom ? "date" : "hidden"}" required value="${esc(draft.date)}">`;
  const time = `<label>Start time<input name="time" type="time" value="${esc(draft.time ?? "")}"></label>`;
  const exercise = `<input name="exercise" type="${draft.block ? "hidden" : "text"}" required maxlength="120"
    value="${esc(draft.exercise ?? "")}" placeholder="Exercise name">`;
  const sources = new Set(plan.blocks.map(b => b.source).filter(Boolean));
  const option = (block, index) => `<label class="sk-option">
    <input type="radio" name="block" value="${index}" ${draft.block === index ? "checked" : ""}>
    <span>${esc(block.title)}${index ? `<small>${summary([sources.size > 1 && block.source, block.minutes && block.minutes + " min", block.focus])}</small>` : ""}</span>
    ${block.time ? `<time>${esc(block.time)}</time>` : ""}
  </label>`;
  const upcoming = plan.days?.find(d => d.count && d.date > draft.date && d.date >= vm.today);
  const previous = plan.days?.findLast(d => d.count && d.date < vm.today);
  const jump = (day, label) => day ? `<button type="button" class="sk-quiet" data-do="planned" data-date="${esc(day.date)}">
    ${label} with exercises: ${calendar.format(new Date(day.date))}</button>` : "";
  return `${picker}
    ${custom ? `<div class="sk-split"><label>Date${date}</label>${time}</div>` : date}
    ${plan.focus ? `<p class="sk-focus"><span>Day focus</span>${esc(plan.focus)}</p>` : ""}
    ${plan.blocks.length ? `<fieldset class="sk-choices"><legend>${sources.size === 1 ? esc([...sources][0]) : "Planned exercise"}</legend>
      ${plan.blocks.map((b,i) => option(b, String(i))).join("")}
      ${option({ title: "Other exercise" }, "")}
    </fieldset>` : !custom ? `<div class="sk-empty">No exercises planned for this day.
      ${upcoming ? jump(upcoming, "Next") : jump(previous, "Last")}</div>` : ""}
    ${draft.block ? exercise : `<label>Exercise${exercise}</label>`}
    ${custom ? "" : time}`;
}

export function observationFields({ plan, draft }) {
  const block = plan.blocks[draft.block];
  const groups = principleGroups(plan, block);
  const count = groups.reduce((n, [, items]) => n + items.length, 0);
  const context = `${block?.objective ? `<p class="sk-focus"><span>Exercise objective</span>${esc(block.objective)}</p>` : ""}
    ${block?.coaching ? `<details class="sk-cues"><summary>Coaching points</summary><p>${esc(block.coaching)}</p></details>` : ""}`;
  if (count > 5) {
    const choice = value => `<option value="${esc(value)}" ${draft.principle === value ? "selected" : ""}>
      ${esc(value || "Own observation")}</option>`;
    return `${context}<label>Principle to observe (${count})<select name="principle">
      ${groups.map(([label, items]) => `<optgroup label="${label === "Exercise" ? label : label + " · Day plan"}">
        ${items.map(choice).join("")}</optgroup>`).join("")}
      ${choice("")}</select></label>`;
  }
  const option = value => `<label class="sk-option">
    <input type="radio" name="principle" value="${esc(value)}" ${draft.principle === value ? "checked" : ""}>
    <span>${esc(value || "Own observation")}</span></label>`;
  return `${context}
    ${groups.length ? `<fieldset class="sk-choices sk-principles"><legend>Principle to observe</legend>
      ${groups.map(([label, items]) => `<div class="sk-group"><small>${label}</small>${items.map(option).join("")}</div>`).join("")}
      ${option("")}</fieldset>` : ""}`;
}
