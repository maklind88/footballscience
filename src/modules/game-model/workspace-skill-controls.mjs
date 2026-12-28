import { matchesSkill, renderLibraryDetail, renderSkillGroups } from "./workspace-technical-skills.mjs";
import { buildSkillIndex } from "./skill-index.mjs";

export function refreshSkillIndex(model) {
  model.skillIndex = buildSkillIndex(model.items, model.catalog.technicalSkills);
}

export function storeSkill(model, saved) {
  const technicalSkills = model.skillIndex.skills.map((s) => s.id === saved.id ? saved : s);
  model.catalog = { ...model.catalog, technicalSkills };
  if (!matchesSkill(saved, model.skillFilters)) model.skillFilters = {};
}

const findSkill = (model, id) => model.skillIndex.skills.find((s) => s.id === id);

function showControl(element) {
  element?.scrollIntoView({ block: "nearest" });
  element?.focus({ preventScroll: true });
}

export function focusSkill(root, id) {
  const target = Array.from(root.querySelectorAll("[data-gm-skill]")).find((row) => row.dataset.gmSkill === id);
  if (!target) return;
  const category = target.closest(".gm-skill-category");
  if (category) category.open = true;
  target.open = true;
  showControl(target.querySelector("summary"));
}

function updatePicker(picker, index) {
  const filters = {};
  picker.querySelectorAll("[data-gm-skill-filter]").forEach((control) => {
    filters[control.dataset.gmSkillFilter] = control.value;
  });
  const selectedOnly = picker.querySelector("[data-gm-selected-only]").checked;
  const matches = new Set(index.skills.filter((skill) => matchesSkill(skill, filters)).map(({ id }) => id));
  let selected = 0;
  let visible = 0;
  for (const checkbox of picker.querySelectorAll('[name="technicalSkillIds"]')) {
    const show = (!selectedOnly || checkbox.checked) && matches.has(checkbox.value);
    checkbox.closest("label").hidden = !show;
    if (show) visible++;
    if (checkbox.checked) selected++;
  }
  picker.querySelector("[data-gm-selected-count]").textContent = `${selected} selected`;
  picker.querySelector("[data-gm-match-count]").textContent = visible ? `${visible} ${visible === 1 ? "skill" : "skills"}` : "No matches";
}

export function createSkillControls({ root, getModel, canWrite, startDraft, paint }) {
  root.addEventListener("toggle", ({ target }) => {
    if (!target.matches?.("[data-gm-skill]") || !target.open || target.childElementCount !== 1) return;
    // Build only the expanded skill's reverse links when browsing the full catalogue.
    const model = getModel();
    const skill = findSkill(model, target.dataset.gmSkill);
    if (skill) target.insertAdjacentHTML("beforeend", renderLibraryDetail(skill, { ...model, editable: canWrite() }));
  }, true);

  root.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.matches('.gm-skill-picker input[type="search"]')) event.preventDefault();
  });

  function filter(control) {
    const model = getModel();
    const picker = control.closest(".gm-skill-picker");
    if (picker) {
      if (!model.saving) updatePicker(picker, model.skillIndex);
      return true;
    }
    const field = control.dataset.gmSkillFilter;
    if (!field || model.view !== "technical-skills") return false;
    if (!model.saving && !model.draft && model.skillFilters[field] !== control.value) {
      model.skillFilters[field] = control.value;
      root.querySelector(".gm-skill-groups").innerHTML = renderSkillGroups(model);
    }
    return true;
  }

  function click(control) {
    const model = getModel();
    if (control.hasAttribute("data-gm-clear-skills")) {
      const picker = control.closest(".gm-skill-picker");
      if (picker) {
        picker.querySelectorAll("[data-gm-skill-filter]").forEach((field) => { field.value = ""; });
        picker.querySelector("[data-gm-selected-only]").checked = false;
        updatePicker(picker, model.skillIndex);
        picker.querySelector("input[type=search]").focus();
      } else {
        model.skillFilters = {};
        paint('[data-gm-skill-filter="query"]');
      }
      return true;
    }
    if (model.draft || model.loading) return false;
    const { gmEditSkill, gmLinkedSkill, gmLinkedItem } = control.dataset;
    if (gmEditSkill) {
      const skill = findSkill(model, gmEditSkill);
      if (canWrite() && skill) {
        startDraft({ ...skill, kind: "technical-skill" });
        showControl(root.querySelector('[name="title"]'));
      }
      return true;
    }
    if (gmLinkedSkill && findSkill(model, gmLinkedSkill)) {
      model.skillFilters = {};
      model.view = "technical-skills";
      model.status = "";
      paint();
      focusSkill(root, gmLinkedSkill);
      return true;
    }
    if (!gmLinkedItem) return false;
    const item = model.items.find((entry) => entry.id === gmLinkedItem && !entry.archived);
    if (item) {
      model.view = "game-model";
      model.kind = item.kind;
      model.subPhaseId = item.subPhaseId;
      if (item.kind === "individual-action" && !item.positionIds?.includes(model.positionId)) model.positionId = "";
      model.showArchived = false;
      model.status = "";
      paint();
      const target = Array.from(root.querySelectorAll("[data-gm-item-id]")).find((row) => row.dataset.gmItemId === item.id);
      showControl(target?.querySelector("h3"));
    }
    return true;
  }
  return { click, filter };
}
