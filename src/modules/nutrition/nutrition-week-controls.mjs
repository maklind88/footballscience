import { addDays } from "./nutrition-dates.mjs";
import { defaultMeal } from "./nutrition-bulk-model.mjs";
import { level } from "./nutrition-state.mjs";
import { suggestedText } from "./nutrition-library.mjs";
import { fieldName, isTravel, weekPaste, weekRows } from "./nutrition-week-model.mjs";

const qty = (n, noun) => n + " " + noun + (n === 1 ? "" : "s");
const element = (form, iso, k, key) => form.elements.namedItem(fieldName(iso, k, key));

function showCell(cell) {
  const read = selector => cell.querySelector(selector).value.trim();
  const time = read("input[type=time]"), place = read(".nw-info input[type=text]");
  cell.querySelector("summary span").textContent = (time || "Set time") + " · " + (place || "Set location");
  cell.classList.toggle("nw-standard", !!place && time === cell.dataset.standard &&
    place === cell.closest("form").elements.weekVenue?.value.trim() && !cell.querySelector("textarea").value.trim());
}

function alertChange(root) {
  root.dispatchEvent(new Event("input", { bubbles: true }));
}

function adjustCell(target, rows) {
  const cell = target.closest(".nw-cell");
  if (!cell) return;
  const previous = cell.querySelector(".nw-reuse");
  if (previous) {
    const iso = cell.closest("[data-date]").dataset.date;
    const old = rows.find(r => r.iso === iso).day.m[cell.dataset.slot];
    const description = cell.querySelector("textarea"), checkbox = previous.querySelector("input");
    if (target.matches("[data-dish]")) {
      const renamed = target.value.trim() !== old[2];
      if (renamed === previous.hidden) {
        if (!description.dataset.edited) description.value = renamed ? "" : old[3];
        checkbox.checked = false;
        previous.hidden = !renamed;
        if (renamed) cell.querySelector("details").open = true;
      }
    } else if (target === checkbox) description.value = target.checked ? old[3] : description.dataset.edited || "";
    else if (target === description) {
      description.dataset.edited = description.value;
      checkbox.checked = description.value === old[3];
    }
  }
  showCell(cell);
}

function shareControls(form, temp) {
  const submit = form.querySelector("button[type=submit]");
  if (!submit) return;
  const update = () => {
    const checked = [...form.querySelectorAll('input[name^="publish"]:checked')];
    const count = checked.length;
    const total = checked.reduce((n, box) => n + Number(box.closest(".publish-choice").dataset.meals), 0);
    form.querySelector(".nw-total").textContent = qty(count, "day") + " · " + qty(total, "meal") + " in selected menus";
    const focus = !!form.elements.shareFocus?.checked;
    submit.textContent = count ? "Share " + qty(count, "day") + " with team" : focus ? "Share weekly focus" : "Select a day";
    submit.disabled = !(count || focus);
  };
  form.addEventListener("change", () => {
    temp.selection = Object.fromEntries([...form.querySelectorAll("input[type=checkbox]")].map(box => [box.name, box.checked]));
    update();
  });
  update();
}

function updateTotals(form, rows, pending, dirty) {
  const active = rows.map(r => form.querySelectorAll('[data-date="' + r.iso + '"] [data-dish]'));
  const counts = active.map(group => [...group].filter(input => input.value.trim()).length);
  const meals = counts.reduce((a, b) => a + b, 0);
  const training = rows.filter(row => row.training);
  const planned = training.filter(r => element(form, r.iso, 0, "meal").value.trim());
  const repeat = form.querySelector('[data-act="weekRepeat"]');
  const regular = form.querySelector('[data-act="weekRegular"]');
  repeat.hidden = !planned.length || training.length === planned.length;
  if (regular) regular.hidden = planned.length > 0 || !training.length;
  const plannedDays = counts.filter(Boolean).length;
  const total = form.querySelector(".nw-count");
  total.textContent = meals ? qty(plannedDays, "day") + " · " + qty(meals, "meal") :
    training.length ? qty(training.length, "training day") + " · Fill only the meals you provide" :
      "Add meals for the days you provide food.";
  const pasting = !form.querySelector(".nw-import").hidden;
  form.querySelector('[data-submit="saveWeekMeals"]').disabled = pasting || !dirty;
  form.querySelector('[data-submit="checkWeek"]').disabled = pasting || (!pending && !(dirty && meals));
}

function fillEmpty(form, row, slot, title, description = "") {
  const input = element(form, row.iso, slot, "meal");
  if (!title || input.value.trim() || row.day.m[slot]) return false;
  const cell = input.closest(".nw-cell");
  input.value = title;
  const details = cell.querySelector("textarea");
  if (!details.value.trim()) details.value = description;
  input.closest(".nw-row").hidden = false;
  const other = input.closest(".nw-more");
  if (other) other.open = true;
  showCell(cell);
  return true;
}

// Copy menu content only. Service suggestions, dates, order status and education
// belong to the destination week. Do not silently copy across travel or off days.
function copyPrevious(form, ctx, rows) {
  let added = 0;
  for (const row of rows) {
    const previous = row.previous;
    if (!previous || row.day.extra === 8 || /^off\b/i.test(row.day.activity)) continue;
    const source = ctx.schedule(addDays(row.iso, -7)) || {};
    if (isTravel({ ...previous, ...source }) !== row.away) continue;
    for (const [key, meal] of Object.entries(previous.m)) {
      if (fillEmpty(form, row, Number(key), meal[2], meal[3])) added++;
    }
  }
  return added;
}

function repeat(form, ctx, rows, regular) {
  const training = rows.filter(row => row.training);
  const first = training.find(row => element(form, row.iso, 0, "meal").value.trim());
  const standard = defaultMeal(ctx.data, 0);
  const title = regular ? standard[2] : element(form, first.iso, 0, "meal").value.trim();
  const details = regular ? standard[3] : element(form, first.iso, 0, "details").value.trim();
  return training.filter(row => fillEmpty(form, row, 0, title, details)).length;
}

function fillPaste(form, ctx, rows) {
  const pasted = weekPaste(ctx, form.elements.menuTable.value);
  let added = 0;
  for (const { date, meals } of pasted) {
    const row = rows.find(r => r.iso === date);
    for (const [slot, meal] of Object.entries(meals)) {
      if (fillEmpty(form, row, Number(slot), meal[2])) added++;
    }
  }
  return added;
}

function sharedPlace(form, value) {
  for (const input of form.querySelectorAll("[data-home-location]")) {
    if (input.dataset.override) continue;
    input.value = value;
  }
}

export function bindWeekControls(ctx, query) {
  if (ctx.view === "weekCheck") return shareControls(query(".nw-review form"), ctx.temp);
  if (ctx.view !== "planWeek") return;
  const form = query(".nw");
  const rows = weekRows(ctx);
  const other = form.querySelector('[data-act="weekOthers"]');
  const paste = form.querySelector(".nw-import");
  const status = form.querySelector(".nw-state span");
  const pending = !form.querySelector('[data-submit="checkWeek"]').disabled;
  let dirty = !!ctx.temp.weekDirty;
  const update = () => updateTotals(form, rows, pending, dirty);
  form.querySelectorAll(".nw-cell").forEach(showCell);
  for (const input of form.querySelectorAll("[data-home-location]")) {
    if (input.value !== form.elements.weekVenue.value) input.dataset.override = "yes";
  }
  function togglePaste(show) {
    paste.hidden = !show;
    paste.querySelector(".nw-issue").textContent = "";
    form.querySelector('[data-act="weekPaste"]').setAttribute("aria-expanded", String(show));
    if (show) form.elements.menuTable.focus();
    else form.elements.menuTable.value = "";
    update();
  }
  function completed(count) {
    if (count) alertChange(form);
    status.textContent = count ? qty(count, "meal") + " added · Review before sharing" : "No matching empty meals to fill.";
  }
  function local(action, key, button) {
    if (action === "weekOthers") {
      const show = button.getAttribute("aria-expanded") !== "true";
      button.setAttribute("aria-expanded", String(show));
      for (const node of form.querySelectorAll("[data-other]")) {
        node.hidden = !show && ![...node.querySelectorAll("[data-dish], [name^=why-]")].some(input => input.value.trim());
      }
      button.textContent = show ? "Hide empty days" : "+ Other days";
    }
    if (action === "weekNote") {
      const row = rows.find(r => r.iso === key);
      const field = form.elements.namedItem("why-" + key);
      field.value = suggestedText[level(row.day)][0];
      alertChange(field);
      field.focus();
    }
    if (action === "weekPaste") {
      if (!paste.hidden) return form.elements.menuTable.focus();
      togglePaste(true);
    }
    if (action === "weekCancelPaste") togglePaste(false);
    if (action === "weekFill") {
      try {
        const added = fillPaste(form, ctx, rows);
        if (!added) {
          paste.querySelector(".nw-issue").textContent = "These meals are already filled. Your entries were kept.";
          return;
        }
        togglePaste(false);
        completed(added);
      } catch (error) { paste.querySelector(".nw-issue").textContent = error.message; }
    }
    if (action === "weekCopy") completed(copyPrevious(form, ctx, rows));
    if (action === "weekRepeat" || action === "weekRegular") completed(repeat(form, ctx, rows, action === "weekRegular"));
  }
  form.addEventListener("click", event => {
    const button = event.target.closest("button[data-act]");
    if (!button || ["weekExit", "weekStep"].includes(button.dataset.act)) return;
    event.stopPropagation();
    if (!button.disabled) local(button.dataset.act, button.dataset.key, button);
  });
  form.addEventListener("input", ({ target }) => {
    if (target.name === "menuTable") return;
    if (target.name === "weekVenue") {
      sharedPlace(form, target.value);
      form.querySelectorAll(".nw-cell[data-standard]").forEach(showCell);
    }
    if (target.hasAttribute("data-home-location")) target.dataset.override = "yes";
    adjustCell(target, rows);
    dirty = true;
    status.textContent = "Unsaved changes · Hidden from players";
    form.querySelector(".error").textContent = "";
    update();
  });
  if (dirty) status.textContent = "Unsaved changes · Hidden from players";
  else if (pending) status.textContent = "Draft saved · Changes hidden from players";
  if (other && !rows.some(row => row.included)) other.click();
  update();
}
