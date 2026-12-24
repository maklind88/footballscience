import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { goalkeeperFocusFields, goalkeeperPlanLimits } from "./session-goalkeeper-plan.mjs";
import { sessionExerciseFields } from "./session-planner-builder-fields.mjs";

// Keep the existing GK storage keys for saved drills and the session's principles separate.
const drillKeys = { organization: "setup", material: "equipment", principles: "coachingPoints" };
export const goalkeeperExerciseFields = [
  ...goalkeeperFocusFields.map(({ key, label, choices }) => ({
    key, label: key === "subPhase" ? "Sub Phase" : label, choices,
  })),
  ...sessionExerciseFields.filter(({ rows }) => rows).map(({ key, label, rows }) => ({
    key: drillKeys[key] || key, label, rows,
  })),
];

// Older plans may hold a single focus for the day. Only copy it on request.
export function previousGoalkeeperFocus(plan, block) {
  const fields = {};
  for (const { key } of goalkeeperFocusFields) {
    if (plan[key] && !block[key]?.length) fields[key] = [plan[key]];
  }
  if (plan.principles?.trim() && !block.coachingPoints?.trim()) fields.coachingPoints = plan.principles;
  return fields;
}

function renderValues(label, values) {
  return values.length
    ? values.map((value) => `<i>${escapeHtml(value)}</i>`).join("")
    : `<em>Select ${escapeHtml(label)}</em>`;
}

function renderChoices({ key, label, choices }, values = []) {
  return `
    <div class="session-builder-field session-builder-multiselect-field${key === "possessionFocus" ? " session-builder-field-long" : ""}">
      <span id="gk-drill-${key}">${escapeHtml(label)}</span>
      <details name="gk-drill-focus" data-session-gk-multiselect="${key}">
        <summary class="session-multiselect-trigger" aria-labelledby="gk-drill-${key} gk-values-${key}">
          <span id="gk-values-${key}" class="session-multiselect-value-list">${renderValues(label, values)}</span>
          <span class="session-multiselect-caret" aria-hidden="true">⌄</span>
        </summary>
        <div class="session-multiselect-menu" role="group" aria-labelledby="gk-drill-${key}">
          <button type="button" class="session-multiselect-clear" data-session-gk-clear>Clear selection</button>
          ${choices.map((choice) => `
            <label class="session-multiselect-option">
              <input type="checkbox" value="${escapeHtml(choice)}"${values.includes(choice) ? " checked" : ""}>
              ${escapeHtml(choice)}
            </label>`).join("")}
        </div>
      </details>
    </div>`;
}

export function renderGoalkeeperExerciseFields(block, editable) {
  return goalkeeperExerciseFields.map((field) => {
    const { key, label, rows, choices } = field;
    if (!editable) {
      const value = choices ? block[key]?.join(", ") : block[key];
      return value ? `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>` : "";
    }
    if (choices) return renderChoices(field, block[key]);
    return `
      <label class="session-builder-field session-builder-field-long">
        <span>${escapeHtml(label)}</span>
        <textarea rows="${rows}" name="${key}" data-session-gk-field="${key}" maxlength="${goalkeeperPlanLimits.text}">
${escapeHtml(block[key] ?? "")}</textarea>
      </label>`;
  }).join("");
}

export function updateGoalkeeperChoices(menu, save, clear = false) {
  const key = menu.dataset.sessionGkMultiselect;
  const field = goalkeeperExerciseFields.find((item) => item.key === key && item.choices);
  if (!field) return;
  const inputs = [...menu.querySelectorAll("input")];
  const checked = new Set(inputs.filter((input) => input.checked).map((input) => input.value));
  const values = clear ? [] : field.choices.filter((choice) => checked.has(choice));
  const saved = save(key, values);
  if (!saved) return;
  for (const input of inputs) input.checked = saved.includes(input.value);
  menu.querySelector(".session-multiselect-value-list").innerHTML = renderValues(field.label, saved);
}

// A save acknowledgement can replace the editor while the coach is selecting several topics.
export function retainGoalkeeperChoices(workspace) {
  const menu = workspace.querySelector("[data-session-gk-multiselect][open]");
  if (!menu) return;
  const { sessionGkDate, sessionGkId } = menu.closest("[data-session-gk-form]").dataset;
  const key = menu.dataset.sessionGkMultiselect;
  const controls = "summary, button, input";
  const index = [...menu.querySelectorAll(controls)].indexOf(workspace.ownerDocument.activeElement);
  const scrollTop = menu.querySelector(".session-multiselect-menu").scrollTop;
  return () => {
    const form = workspace.querySelector("[data-session-gk-form]");
    if (form?.dataset.sessionGkDate !== sessionGkDate || form.dataset.sessionGkId !== sessionGkId) return;
    const next = [...form.querySelectorAll("[data-session-gk-multiselect]")].find(
      (field) => field.dataset.sessionGkMultiselect === key
    );
    if (!next) return;
    next.open = true;
    next.querySelector(".session-multiselect-menu").scrollTop = scrollTop;
    next.querySelectorAll(controls)[index]?.focus({ preventScroll: true });
  };
}
