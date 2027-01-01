import { getContext, level, names, times } from "./nutrition-state.mjs";
import { area, button, clean, icon, input, pressed } from "./nutrition-renderer.mjs";
import { mealPrefill } from "./nutrition-bulk-model.mjs";
import { fields } from "./nutrition-editor.mjs";
import { educationPage, suggestedText, templatesPage } from "./nutrition-library.mjs";
import { NutritionInputError, prepareChange } from "./nutrition-actions.mjs";

const tabs = { defaults: "Meal defaults", templates: "Templates", education: "Education" };
const locations = ["Club", "Hotel", "Stadium", "Team bus", "Home"];

function locationControl(place, name, k) {
  const custom = !!place && !locations.includes(place);
  return `<div class="ns-location">
    <select aria-label="${name} location" data-location="${k}" name="defaultPlace${k}">
      <option value="">Not set</option>
      ${locations.map(item => `<option${item === place ? " selected" : ""}>${item}</option>`).join("")}
      <option value="custom"${custom ? " selected" : ""}>Other…</option>
    </select>
    <input name="customPlace${k}" aria-label="${name} custom location" type="text" maxlength="100"
      value="${custom ? clean(place) : ""}" placeholder="Location" required ${custom ? "" : "hidden disabled"}>
  </div>`;
}

function defaultRow(data, name, k) {
  const [time, place, title, details] = mealPrefill(data, k);
  const service = data.serviceDefaults?.[k] || {};
  const extra = "ns-extra-" + k;
  return `<div class="ns-meal">
    <div class="ns-grid">
      ${button(icon(name) + name + icon("down"), "details", k, "ns-name",
        `aria-expanded="false" aria-controls="${extra}" title="Standard meal and catering"`)}
      <input aria-label="${name} time" type="time" name="defaultTime${k}" value="${clean(time)}" required>
      ${locationControl(place, name, k)}
    </div>
    <div class="ns-extra" id="${extra}" hidden>
      ${input("Standard meal", "defaultMeal" + k, title, 100)}
      ${area("Details · optional", "defaultDetails" + k, details, 400, 2)}
      <div class="ns-order">
        <label>Portions<input type="number" min="1" max="9999" name="defaultCount${k}" value="${clean(service.count)}"></label>
        ${input("Supplier", "defaultSupplier" + k, service.supplier, 100)}
        ${input("Order by · previous day", "defaultDeadline" + k, service.deadline, 5, "time")}
      </div>
    </div>
  </div>`;
}

function defaultsPage({ data }) {
  return `<form class="ns-defaults" autocomplete="off" data-submit="saveDefaults">
    <div class="ns-scroll">
      <div class="ns-hint">${icon("calendarPlus")}New meal plans only</div>
      <div class="ns-grid ns-labels" aria-hidden="true"><span>Meal</span><span>Time</span><span>Location</span></div>
      ${names.map((name, k) => defaultRow(data, name, k)).join("")}
    </div>
    <footer>${button("Cancel", "dismiss")}<button type="submit" class="primary" disabled>Save changes</button></footer>
  </form>`;
}

function setExpanded(b, expanded) {
  b.setAttribute("aria-expanded", String(expanded));
  b.closest(".ns-meal").querySelector(".ns-extra").hidden = !expanded;
}

function formValues(form) {
  const values = fields(form);
  for (const [i] of names.entries()) {
    if (values["defaultPlace" + i] === "custom") values["defaultPlace" + i] = values["customPlace" + i];
    delete values["customPlace" + i];
  }
  return values;
}

export function openNutritionSettings({ suite, ui, action, save, navigate, canLeave, onClose }) {
  if (suite.querySelector(".n-settings-dialog")) return;
  const dialog = suite.ownerDocument.createElement("dialog");
  dialog.className = "n-settings-dialog";
  dialog.setAttribute("aria-labelledby", "ns-title");
  const food = action === "mealTemplates";
  const state = { tab: food ? "templates" : "defaults", library: food ? "food" : "plans",
    view: "", temp: {}, edu: Math.max(0, level(getContext(ui).day)) };
  const context = () => getContext({ ...ui, ...state });
  const find = selector => dialog.querySelector(selector);
  const current = () => JSON.stringify(formValues(find("form")));
  let initial, saving = false, saved = false, conflict = false;
  const discard = () => current() === initial || window.confirm("Discard unsaved changes in Nutrition settings?");

  dialog.innerHTML = `<header><h2 id="ns-title"><span>${icon("settings")}</span>Nutrition settings</h2>
      ${button(icon("close"), "dismiss", "", "ns-close", 'aria-label="Close settings" title="Close settings"')}
    </header>
    <nav aria-label="Nutrition settings">${Object.entries(tabs).map(([key, name]) =>
      button(name, "section", key, "", pressed(key === state.tab))).join("")}</nav>
    <div role="status" class="ns-status"></div>
    <div class="ns-content"></div>`;
  const status = find(".ns-status");
  const content = find(".ns-content");

  function render(next = {}, message = "") {
    Object.assign(state, { view: "", temp: {} }, next);
    for (const b of dialog.querySelectorAll("nav button")) b.setAttribute("aria-pressed", String(state.tab === b.dataset.key));
    const page = { defaults: defaultsPage, templates: templatesPage, education: educationPage }[state.tab];
    content.classList.toggle("nx", state.tab !== "defaults");
    content.innerHTML = page(context());
    content.scrollTop = 0;
    status.textContent = message;
    status.setAttribute("role", "status");
    initial = current();
  }

  function finish(next) {
    dialog.close();
    dialog.remove();
    onClose({ next, saved, conflict });
  }

  function error(message) {
    const area = find(".error") || status;
    area.setAttribute("role", "alert");
    area.textContent = message;
    area.scrollIntoView({ block: "nearest" });
  }

  async function run(act, key, submit = false) {
    if (saving) return;
    if (act === "dismiss") {
      if (discard()) finish();
      return;
    }
    if (act === "details") {
      const b = find(`[data-act="details"][data-key="${key}"]`);
      return setExpanded(b, b.getAttribute("aria-expanded") !== "true");
    }
    if (conflict) return;
    if (act === "suggest") {
      [find('[name="shortText"]').value, find('[name="longText"]').value] = suggestedText[state.edu];
      return;
    }
    if (act === "section" && state.tab === key) return;
    if (!submit && !discard()) return;
    try {
      const ctx = context();
      const values = formValues(find("form"));
      const next = act === "section" ? { tab: key } : navigate(ctx, act, key, values);
      if (next && act !== "section" && next.tab) {
        if (canLeave()) finish(next);
        return;
      }
      if (next) return render(next);
      if (!submit || (act === "saveDefaults" && initial === current())) return;
      if (act === "saveDefaults") {
        const missing = [...dialog.querySelectorAll(".ns-location input:enabled")].find(el => !el.value.trim());
        if (missing) {
          missing.focus();
          return error("Enter a custom location or choose Not set.");
        }
      }
      const change = prepareChange(ctx, act, values);
      if (act === "applyFood" && !canLeave()) return;
      saving = true;
      status.textContent = "Saving…";
      content.inert = true;
      await save(change, dialog);
      if (!dialog.isConnected) return;
      saved = true;
      if (act === "applyFood") return finish(change.ui);
      if (act === "saveDefaults") return finish();
      render({}, change.ui.message);
    } catch (e) {
      if (e instanceof NutritionInputError) {
        const k = names.findIndex(name => e.message.startsWith(name + " "));
        if (k >= 0 && state.tab === "defaults") setExpanded(find(`[data-act="details"][data-key="${k}"]`), true);
        error(e.message);
      } else {
        conflict = e?.code === "conflict" || e?.status === 409;
        if (conflict) {
          for (const b of dialog.querySelectorAll('button:not([data-act="dismiss"], [data-act="details"])')) b.disabled = true;
        }
        status.textContent = "";
        error(conflict ? "Another version was saved. Copy your edits, close settings and refresh Nutrition."
          : e?.code === "unavailable" ? e.message : "Could not save changes. Check your connection and try again.");
      }
    } finally {
      saving = false;
      content.inert = false;
    }
  }

  // Keep workspace editors, shortcuts and inbox drafts independent of the dialog.
  for (const type of ["click", "submit", "keydown", "change", "input"]) {
    dialog.addEventListener(type, event => event.stopPropagation());
  }
  dialog.addEventListener("cancel", e => { e.preventDefault(); run("dismiss"); });
  dialog.addEventListener("click", e => {
    const b = e.target.closest("button[data-act]");
    if (b) run(b.dataset.act, b.dataset.key);
  });
  dialog.addEventListener("submit", e => { e.preventDefault(); run(e.target.dataset.submit, "", true); });
  dialog.addEventListener("invalid", e => {
    if (e.target.closest(".ns-extra")) setExpanded(e.target.closest(".ns-meal").querySelector(".ns-name"), true);
  }, true);
  function update({ target }) {
    if (target.matches("[data-location]")) {
      const other = target.nextElementSibling;
      other.disabled = other.hidden = target.value !== "custom";
      if (!other.hidden) other.focus();
    }
    if (target.name === "foodKind") {
      const time = find('[name="foodTime"]');
      if (time.value === time.defaultValue) time.value = time.defaultValue = times[Number(target.value)];
    }
    if (state.tab === "defaults") find('[type="submit"]').disabled = conflict || initial === current();
  }
  dialog.addEventListener("input", update);
  dialog.addEventListener("change", update);
  render();
  suite.append(dialog);
  dialog.showModal();
}
