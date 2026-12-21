import {
  normalizePeriodizationMultiValue,
  periodizationOptionLibrary,
  periodizationPhaseLibrary,
  periodizationTeamPrinciplesBySubPhase,
  periodizationMiniGamePrinciplesBySubPhase,
} from "./periodization-state.mjs";

export function createPeriodizationFields({
  escapeHtml, getDay, getGameModelCatalog, getMultiSelectOpenField, legacyCombinedSubPhases,
  subPhaseIdByLabel,
}) {
  function renderOptions(values = [], selectedValue = "", includeBlank = true) {
    const selected = String(selectedValue ?? "");
    const blank = includeBlank ? `<option value=""></option>` : "";
    return `${blank}${values
      .map((option) => {
        const value = String(option);
        return `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(value)}</option>`;
      })
      .join("")}`;
  }

  function renderMultiOptions(values = [], selectedValues = []) {
    const selectedSet = new Set(normalizePeriodizationMultiValue(selectedValues));
    return values
      .map((option) => {
        const value = String(option);
        return `<option value="${escapeHtml(value)}"${selectedSet.has(value) ? " selected" : ""}>${escapeHtml(value)}</option>`;
      })
      .join("");
  }

  function renderStaticDatalist(id, values = []) {
    if (!id || !values?.length) {
      return "";
    }
    return `
    <datalist id="${escapeHtml(id)}">
      ${values.map((option) => `<option value="${escapeHtml(String(option))}"></option>`).join("")}
    </datalist>
  `;
  }

  function getCustomValues(values = [], staticOptions = []) {
    const optionSet = new Set(staticOptions.map((option) => String(option)));
    return normalizePeriodizationMultiValue(values).filter((value) => value && !optionSet.has(value));
  }

  function parseCustomValues(value = "") {
    return String(value ?? "")
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  function readCustomValues(value, selectedValues, optionSet) {
    const savedValues = selectedValues.filter((item) => !optionSet.has(item));
    if (value === undefined || value === savedValues.join(", ")) return savedValues;
    return parseCustomValues(value).filter((item) => !optionSet.has(item));
  }

  function getPrincipleSourceKeys(subPhases = []) {
    const keys = new Set(normalizePeriodizationMultiValue(subPhases));
    if (keys.has("High Press") || keys.has("High Press vs GK")) {
      keys.add("High Press vs GK & High Press");
    }
    if (keys.has("Throw Ins (Off)") || keys.has("Throw Ins (Def)")) {
      keys.add("Throw Ins (Off & Def)");
    }
    return [...keys];
  }

  function getSubPhaseOptions(day) {
    const phases = normalizePeriodizationMultiValue(day.matchPhases);
    if (!phases.length) {
      return periodizationOptionLibrary.subPhases;
    }
    return [...new Set(phases.flatMap((phase) => periodizationPhaseLibrary[phase] ?? []))];
  }

  function getPrincipleOptions(day, source, { requirePhase = false } = {}) {
    const kind = source === periodizationTeamPrinciplesBySubPhase ? "team-principle"
      : source === periodizationMiniGamePrinciplesBySubPhase ? "mini-game-principle" : "";
    const catalogItems = getGameModelCatalog()?.items;
    if (kind && Array.isArray(catalogItems)) {
      const subPhaseIds = new Set(normalizePeriodizationMultiValue(day.subPhases)
        .flatMap((label) => legacyCombinedSubPhases.get(label) || [label])
        .map((label) => subPhaseIdByLabel.get(label))
        .filter(Boolean));
      // Catalog entries already include the shared High Press and Throw Ins
      // defaults. Keep a successfully loaded empty selection empty.
      if (requirePhase && !subPhaseIds.size) return [];
      return [...new Set(catalogItems
        .filter((item) => item.kind === kind && !item.archived && (!subPhaseIds.size || subPhaseIds.has(item.subPhaseId)))
        .map((item) => item.title))];
    }
    const keys = getPrincipleSourceKeys(day.subPhases);
    if (!keys.length) {
      return requirePhase ? [] : Object.values(source).flat();
    }
    const values = keys.flatMap((key) => source[key] ?? []);
    return values.length || requirePhase ? [...new Set(values)] : Object.values(source).flat();
  }

  function getMultiFieldOptions(key, dateValue) {
    const day = getDay(dateValue);
    if (key === "matchPhases") {
      return periodizationOptionLibrary.matchPhases;
    }
    if (key === "subPhases") {
      return getSubPhaseOptions(day);
    }
    if (key === "teamPrinciples") {
      return getPrincipleOptions(day, periodizationTeamPrinciplesBySubPhase);
    }
    if (key === "miniGamePrinciples") {
      return getPrincipleOptions(day, periodizationMiniGamePrinciplesBySubPhase);
    }
    return [];
  }

  function getMultiFieldValue(field, dateValue) {
    const key = field.dataset.periodizationField;
    const fieldContainer = field.closest(".periodization-field");
    const checkboxOptions = Array.from(
      fieldContainer?.querySelectorAll(`[data-periodization-multi-option="${key}"]`) ?? []
    );
    const staticOptions = checkboxOptions.length
      ? checkboxOptions.map((option) => option.value).filter(Boolean)
      : getMultiFieldOptions(key, dateValue);
    const staticOptionSet = new Set(staticOptions);
    const currentValues = normalizePeriodizationMultiValue(getDay(dateValue)?.[key]);
    const selectedStaticValues = checkboxOptions.length
      ? checkboxOptions.filter((option) => option.checked).map((option) => option.value)
      : currentValues.filter((value) => staticOptionSet.has(value));
    const customInput = fieldContainer?.querySelector("[data-periodization-custom-field]");
    // When a catalog label changes it becomes a saved custom value. An untouched
    // custom input must not split a historical label containing a comma.
    const customValues = readCustomValues(customInput?.value, currentValues, staticOptionSet);
    return [...new Set([...selectedStaticValues, ...customValues])];
  }

  function getCustomFieldValue(field, dateValue) {
    const key = field.dataset.periodizationCustomField;
    const fieldContainer = field.closest(".periodization-field");
    const checkboxOptions = Array.from(
      fieldContainer?.querySelectorAll(`[data-periodization-multi-option="${key}"]`) ?? []
    );
    const select = fieldContainer?.querySelector("select[data-periodization-field][multiple]");
    const staticOptions = checkboxOptions.length
      ? checkboxOptions.map((option) => option.value).filter(Boolean)
      : select
        ? Array.from(select.options)
            .map((option) => option.value)
            .filter(Boolean)
        : getMultiFieldOptions(key, dateValue);
    const staticOptionSet = new Set(staticOptions);
    const currentValues = normalizePeriodizationMultiValue(getDay(dateValue)?.[key]);
    const selectedStaticValues = checkboxOptions.length
      ? checkboxOptions.filter((option) => option.checked).map((option) => option.value)
      : select
        ? Array.from(select.selectedOptions).map((option) => option.value)
        : currentValues.filter((value) => staticOptionSet.has(value));
    const customValues = readCustomValues(field.value, currentValues, staticOptionSet);
    return [...new Set([...selectedStaticValues, ...customValues])];
  }

  function renderSelectField(label, key, value, values, className = "") {
    const listId = `periodization-${key}-options`;
    return `
    <label class="periodization-field ${className}">
      <span>${escapeHtml(label)}</span>
      <input
        data-periodization-field="${escapeHtml(key)}"
        value="${escapeHtml(value ?? "")}"
        list="${escapeHtml(listId)}"
      />
      ${renderStaticDatalist(listId, values)}
    </label>
  `;
  }

  function renderMultiField(label, key, value, values, className = "") {
    const customValues = getCustomValues(value, values);
    const selectedValues = normalizePeriodizationMultiValue(value);
    const selectedSet = new Set(selectedValues);
    const isOpen = getMultiSelectOpenField() === key;
    return `
    <section
      class="periodization-field periodization-field-multi ${className}"
      data-periodization-multi-field="${escapeHtml(key)}"
    >
      <span>${escapeHtml(label)}</span>
      <button
        type="button"
        class="periodization-multi-trigger${selectedValues.length ? " has-value" : ""}"
        data-periodization-multi-toggle="${escapeHtml(key)}"
        aria-expanded="${isOpen ? "true" : "false"}"
      >
        <span class="periodization-multi-value-list">
          ${
            selectedValues.length
              ? selectedValues.map((item) => `<i>${escapeHtml(item)}</i>`).join("")
              : `<em>Select ${escapeHtml(label)}</em>`
          }
        </span>
        <span class="periodization-multi-caret">⌄</span>
      </button>
      ${
        isOpen
          ? `
<div class="periodization-choice-menu" role="group" aria-label="${escapeHtml(label)}">
${values
  .map((option) => {
    const optionValue = String(option);
    return `
                    <label class="periodization-choice-option">
                      <input
                        type="checkbox"
                        data-periodization-field="${escapeHtml(key)}"
                        data-periodization-multi-option="${escapeHtml(key)}"
                        value="${escapeHtml(optionValue)}"
                        ${selectedSet.has(optionValue) ? "checked" : ""}
                      />
                      <span>${escapeHtml(optionValue)}</span>
                    </label>
                  `;
  })
  .join("")}
</div>
`
          : ""
      }
      <input
        class="periodization-custom-list-input"
        data-periodization-custom-field="${escapeHtml(key)}"
        value="${escapeHtml(customValues.join(", "))}"
        placeholder="Own text"
      />
    </section>
  `;
  }

  function renderTextField(label, key, value, optionsId = "", className = "") {
    return `
    <label class="periodization-field ${className}">
      <span>${escapeHtml(label)}</span>
      <input
        data-periodization-field="${escapeHtml(key)}"
        value="${escapeHtml(value ?? "")}"
        ${optionsId ? `list="${escapeHtml(optionsId)}"` : ""}
      />
    </label>
  `;
  }

  function renderTextAreaField(label, key, value, className = "") {
    return `
    <label class="periodization-field periodization-field-textarea ${className}">
      <span>${escapeHtml(label)}</span>
      <textarea data-periodization-field="${escapeHtml(key)}" rows="4">${escapeHtml(value ?? "")}</textarea>
    </label>
  `;
  }

  function renderMultiFieldForDate(key, dateValue) {
    const day = getDay(dateValue);
    const fieldConfigs = {
      matchPhases: {
        label: "Match Phase(s)",
        value: day.matchPhases,
        values: getMultiFieldOptions("matchPhases", dateValue),
        className: "",
      },
      subPhases: {
        label: "Sub Phase(s)",
        value: day.subPhases,
        values: getMultiFieldOptions("subPhases", dateValue),
        className: "",
      },
      teamPrinciples: {
        label: "Team Principles",
        value: day.teamPrinciples,
        values: getMultiFieldOptions("teamPrinciples", dateValue),
        className: "periodization-field-wide",
      },
      miniGamePrinciples: {
        label: "Mini-Game Principles",
        value: day.miniGamePrinciples,
        values: getMultiFieldOptions("miniGamePrinciples", dateValue),
        className: "periodization-field-wide",
      },
    };
    const config = fieldConfigs[key];
    return config ? renderMultiField(config.label, key, config.value, config.values, config.className) : "";
  }

  function renderDatalists(day) {
    const teamPrinciples = getPrincipleOptions(day, periodizationTeamPrinciplesBySubPhase);
    return `
    <datalist id="periodizationMainFocusOptions">
      ${teamPrinciples.map((option) => `<option value="${escapeHtml(option)}"></option>`).join("")}
    </datalist>
    <datalist id="periodizationBlockOptions">
      ${periodizationOptionLibrary.block.map((option) => `<option value="${escapeHtml(option)}"></option>`).join("")}
    </datalist>
  `;
  }

  return {
    getCustomFieldValue, getMultiFieldOptions, getMultiFieldValue, getPrincipleOptions, getSubPhaseOptions,
    parseCustomValues, renderDatalists, renderMultiField, renderMultiFieldForDate, renderMultiOptions,
    renderOptions, renderSelectField, renderTextAreaField, renderTextField,
  };
}
