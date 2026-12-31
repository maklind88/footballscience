import { labels } from "./nutrition-state.mjs";

function reviewDescription(input) {
  const panel = input.closest(".day-entry, form");
  const review = panel?.querySelector(".dish-review");
  if (!review) return;
  const title = panel.querySelector('[name="title"], [name^="dish"]');
  const description = panel.querySelector("textarea");
  const reuse = review.querySelector('input[type="checkbox"]');
  const changed = title.value.trim() !== title.defaultValue;
  if (input === title && changed === review.hidden) {
    // Keep newly entered wording, even if the title is edited a second time.
    if (!description.dataset.edited) description.value = changed ? "" : description.defaultValue;
    reuse.checked = false;
    review.hidden = !changed;
    if (changed) panel.querySelector(".dish-description")?.setAttribute("open", "");
  } else if (input === reuse) {
    description.value = reuse.checked ? description.defaultValue : description.dataset.edited || "";
  } else if (input === description) {
    description.dataset.edited = description.value;
    reuse.checked = changed && description.value === description.defaultValue;
  }
}

function showLocations(form) {
  const value = form.elements.defaultVenue.value.trim();
  const summary = form.querySelector(".location-tools > small");
  const different = labels.filter((_, i) => {
    const venue = form.elements["venue" + i].value.trim();
    return form.elements["dish" + i].value.trim() && venue && venue !== value;
  });
  summary.textContent = value && different.length ? "Different location · " + different.join(", ") : "";
}

function applyLocations(form) {
  const value = form.elements.defaultVenue.value.trim();
  const selected = labels.flatMap((_, i) => form.elements["applyVenue" + i].checked ? [i] : []);
  const summary = form.querySelector(".location-tools > small");
  if (!value) {
    summary.textContent = "Enter a location first.";
    form.elements.defaultVenue.focus();
    return;
  }
  if (!selected.length) { summary.textContent = "Choose at least one meal."; return; }
  for (const i of selected) form.elements["venue" + i].value = value;
  form.elements.defaultVenue.dispatchEvent(new Event("input", { bubbles: true }));
  summary.textContent = "Applied to " + selected.length + (selected.length === 1 ? " meal" : " meals") +
    (summary.textContent ? " · " + summary.textContent : "");
}

// Keep the current form mounted. Local edits must never submit an order or
// mark an unshared menu as published.
export function bindPlannerControls({ on }) {
  on("change", ({ target }) => {
    if (target.name !== "copySlot") return;
    const option = target.form.querySelector(".training-only");
    if (!option) return;
    option.hidden = target.value !== "0";
    if (option.hidden) option.querySelector("input").checked = false;
  });
  on("input", ({ target }) => {
    const form = target.form;
    if (!form || !["saveDayMeals", "saveMeal"].includes(form.dataset.submit)) return;
    reviewDescription(target);
    if (form.dataset.submit === "saveDayMeals") showLocations(form);
  });
  on("click", ({ target }) => {
    const apply = target.closest("[data-apply-location]");
    if (apply && !apply.disabled) applyLocations(apply.form);
  });
}
