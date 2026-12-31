import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";
import { suggestObservation } from "./observation.mjs";
import { icons } from "./icons.mjs";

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

function setPrinciple(draft, principle, block) {
  draft.principle = principle;
  draft.suggestion = suggestObservation({ exercise: draft.exercise, principle, block });
  for (const name of ["question", "criterion"]) {
    if (!draft.edited?.[name]) draft[name] = draft.suggestion[name];
  }
}

function canRestore(draft, name) {
  return draft.edited?.[name] && draft.suggestion?.[name];
}

export function suggestedField(draft, name) {
  const question = name === "question";
  const label = question ? "What do you want to find out?" : "What counts as a yes? (optional)";
  const placeholder = question ? "What should we look for on each attempt?" : "Describe the action that counts as a success.";
  const restore = question ? "Use suggested question" : "Use suggested yes criterion";
  return `<div class="sk-suggest">
    <label for="sk-${name}">${label}</label>
    <button type="button" data-do="suggest" data-field="${name}" aria-label="${restore}" title="${restore}"
      ${canRestore(draft, name) ? "" : "hidden"}>${icons["refresh-cw"]}</button>
    <textarea id="sk-${name}" name="${name}" maxlength="${question ? 240 : 300}" rows="${question ? 2 : 4}"
      placeholder="${placeholder}" ${question ? "required" : ""}>${esc(draft[name] ?? "")}</textarea>
  </div>`;
}

export function updateObservation(vm, form, name, restore = false) {
  const { draft, plan } = vm;
  if (name === "principle" || name === "exercise") {
    draft.exercise = form.elements.exercise.value;
    setPrinciple(draft, form.elements.principle?.value || "", plan.blocks[draft.block]);
  } else {
    draft.edited = { ...draft.edited, [name]: !restore };
    draft[name] = restore ? draft.suggestion[name] : form.elements[name].value;
  }
  for (const key of ["question", "criterion"]) {
    const input = form.elements[key];
    if (input.value !== draft[key] && !draft.edited?.[key]) input.value = draft[key] || "";
    form.querySelector(`[data-field="${key}"]`).hidden = !canRestore(draft, key);
  }
  if (restore) form.elements[name].focus();
}

export function setExercise(draft, plan, index) {
  const block = plan.blocks[index];
  draft.block = block ? index : "";
  draft.exercise = block?.title || "";
  draft.time = block ? block.time : plan.blocks.length ? "" : plan.time || "";
  const groups = principleGroups(plan, block);
  const only = groups.length === 1 && groups[0][1].length === 1 && groups[0][1][0];
  setPrinciple(draft, block?.principles?.[0] || only || "", block);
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
    setPrinciple(draft, draft.principle);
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
