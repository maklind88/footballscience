import { normalizeScoutingCountryFilters } from "./scouting-player-country.mjs";

export function renderScoutingCountryPicker(countries, selectedIds, escapeHtml) {
  return `
    <div class="scouting-country-field">
      <span id="scouting-country-label">Country</span>
      <details class="scouting-country-picker" data-scouting-country-picker>
        <summary aria-labelledby="scouting-country-label scouting-country-value">
          <span id="scouting-country-value" data-scouting-country-value>${escapeHtml(getCountrySummary(countries, selectedIds))}</span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </summary>
      </details>
    </div>`;
}

function renderCountryMenu(countries, selectedIds, escapeHtml) {
  const selected = new Set(selectedIds);
  const options = [...countries, ...selectedIds
    .filter((id) => !countries.some((country) => country.id === id)).map((id) => ({ id, label: id }))];
  return `<form class="scouting-country-menu" data-scouting-country-form>
          <input type="search" aria-label="Search countries" placeholder="Search countries" autocomplete="off" data-scouting-country-search />
          <div class="scouting-country-options">
            ${options.map(({ id, label }) => `
              <label><input type="checkbox" name="countries" value="${escapeHtml(id)}" ${selected.has(id) ? "checked" : ""} />
                <span>${escapeHtml(label)}</span>
              </label>`).join("")}
            <p class="scouting-muted" data-scouting-country-empty ${options.length ? "hidden" : ""}>No matching countries</p>
          </div>
          <div class="scouting-country-actions">
            <button type="button" class="scouting-secondary-button" data-scouting-clear-country-draft>Clear</button>
            <button type="submit" class="scouting-primary-button">Apply</button>
          </div>
        </form>`;
}

function getCountrySummary(options, ids) {
  if (!ids.length) return "All countries";
  if (ids.length > 1) return `${ids.length} selected`;
  return options.find((entry) => entry.id === ids[0])?.label || ids[0];
}

function searchKey(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
}

function filterOptions(form, query) {
  const search = searchKey(query);
  let any = false;
  for (const label of form.querySelectorAll(".scouting-country-options label")) {
    label.hidden = !searchKey(label.textContent).includes(search);
    if (!label.hidden) any = true;
  }
  form.querySelector("[data-scouting-country-empty]").hidden = any;
}

export function closeScoutingCountryPicker(picker, { focus = false } = {}) {
  if (!picker?.open) return;
  picker.open = false;
  const form = picker.querySelector("form");
  form.reset();
  filterOptions(form, "");
  if (focus) picker.querySelector("summary").focus({ preventScroll: true });
}

export function handleScoutingCountryPickerClick(event, deps) {
  const root = deps.getWorkspaceRoot?.();
  const trigger = event.target.closest("[data-scouting-country-picker] > summary");
  if (trigger) {
    event.preventDefault();
    const picker = trigger.parentElement;
    if (picker.open) {
      closeScoutingCountryPicker(picker);
    } else {
      const filters = deps.normalizeDatabaseFilters(deps.ensureState().databaseFilters);
      if (!picker.querySelector("form")) {
        picker.insertAdjacentHTML("beforeend", renderCountryMenu(deps.getDatabaseCountryOptions(), filters.countries, deps.escapeHtml));
      }
      picker.open = true;
    }
    return true;
  }
  const picker = root?.querySelector("[data-scouting-country-picker][open]");
  if (!picker) return false;
  if (event.target.closest("[data-scouting-clear-country-draft]")) {
    for (const input of picker.querySelectorAll('input[type="checkbox"]:checked')) input.checked = false;
    return true;
  }
  if (!picker.contains(event.target)) closeScoutingCountryPicker(picker);
  return false;
}

export function handleScoutingCountryPickerInput(event) {
  const field = event.target.closest("[data-scouting-country-search]");
  if (!field) return false;
  filterOptions(field.form, field.value);
  return true;
}

export function handleScoutingCountryPickerSubmit(event, deps) {
  const form = event.target.closest("[data-scouting-country-form]");
  if (!form) return false;
  event.preventDefault();
  const selected = normalizeScoutingCountryFilters(new FormData(form).getAll("countries"));
  const filters = deps.normalizeDatabaseFilters(deps.ensureState().databaseFilters);
  const picker = form.closest("[data-scouting-country-picker]");
  if (selected.join(",") !== filters.countries.join(",")) {
    deps.setDatabaseFilter("countries", selected);
    const options = Array.from(form.querySelectorAll('input[type="checkbox"]'), (input) => {
      input.defaultChecked = input.checked;
      return { id: input.value, label: input.nextElementSibling.textContent };
    });
    picker.querySelector("[data-scouting-country-value]").textContent = getCountrySummary(options, selected);
    deps.refreshDatabaseFilterBar();
    deps.scheduleDatabaseFilterRefresh({ immediate: true });
  }
  closeScoutingCountryPicker(picker, { focus: true });
  return true;
}
