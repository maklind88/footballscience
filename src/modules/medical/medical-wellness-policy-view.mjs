import { regionNames } from "../wellness/body-map-regions.mjs";

const triggers = {
  rest: "At rest", walking: "Walking", jogging: "Jogging", acceleration: "Acceleration",
  sprinting: "Sprinting", deceleration: "Deceleration", "changing-direction": "Changing direction",
  "jumping-landing": "Jumping / landing", "passing-shooting": "Passing / shooting", stretching: "Stretching",
  "specific-movement": "During specific movements",
};

function node(doc, tag, text) {
  const element = doc.createElement(tag);
  if (text) element.textContent = text;
  return element;
}

function checkbox(doc, label, checked) {
  const field = node(doc, "label");
  const input = node(doc, "input");
  input.type = "checkbox";
  input.checked = checked;
  field.append(input, " ", label);
  return { field, input };
}

function threshold(doc, legend, min, max, value) {
  const field = node(doc, "label", legend);
  const input = node(doc, "input");
  input.type = "number";
  input.min = min;
  input.max = max;
  input.step = 1;
  if (value != null) input.value = value;
  input.placeholder = "Off";
  field.append(input);
  return { field, value: () => input.value === "" ? null : Number(input.value) };
}

const selectableRegions = Object.entries(regionNames).sort(([, first],[, second]) => first.localeCompare(second));

export function renderMedicalWellnessPolicy(doc, policy, onSave, status) {
  const form = node(doc, "form");
  form.className = "medical-wellness-policy-form";
  const choices = policy.alerts;
  const newReports = checkbox(doc, "New sensations", choices.new);
  const recurring = checkbox(doc, "Recurring sensations", choices.recurring);
  const linked = checkbox(doc, "Reports linked to an injury", choices.linkedInjury);
  const significant = checkbox(doc, "Significant limitation", choices.functionalLimits.includes("significant"));
  const unable = checkbox(doc, "Unable to perform", choices.functionalLimits.includes("unable"));
  const delta = threshold(doc, "Increase of at least (points)", 1, 10, choices.increasingBy);
  const duration = threshold(doc, "Consecutive reports (days)", 2, 30, choices.persistentFor);
  const ruleFields = node(doc, "fieldset");
  ruleFields.append(node(doc, "legend", "Review alerts"), newReports.field, recurring.field, linked.field,
    significant.field, unable.field, delta.field, duration.field);
  form.append(ruleFields);

  const context = structuredClone(policy.context);
  const optionGroup = node(doc, "fieldset");
  optionGroup.append(node(doc, "legend", "Prompts by region"));
  const select = node(doc, "select");
  select.setAttribute("aria-label", "Body region");
  select.append(node(doc, "option", "Choose a region"));
  select.firstChild.value = "";
  for (const [id, label] of selectableRegions) {
    const option = node(doc, "option", label);
    option.value = id;
    select.append(option);
  }
  const promptChoices = node(doc, "div");
  optionGroup.append(select, promptChoices);
  form.append(optionGroup);
  select.addEventListener("change", () => {
    const region = select.value;
    promptChoices.replaceChildren();
    if (!region) return;
    const controls = Object.entries(triggers).map(([id, label]) => {
      const control = checkbox(doc, label, context[region]?.includes(id) ?? false);
      return { ...control, id };
    });
    for (const control of controls) {
      control.input.addEventListener("change", () => {
        const chosen = controls.filter(item => item.input.checked).map(item => item.id);
        if (chosen.length) context[region] = chosen;
        else delete context[region];
      });
      promptChoices.append(control.field);
    }
  });

  const button = node(doc, "button", "Save settings");
  button.type = "submit";
  button.className = "primary";
  form.append(button, status);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "Saving settings…";
    const alerts = { new: newReports.input.checked, recurring: recurring.input.checked, linkedInjury: linked.input.checked,
      increasingBy: delta.value(), persistentFor: duration.value(), functionalLimits: [
        ...(significant.input.checked ? ["significant"] : []), ...(unable.input.checked ? ["unable"] : []),
      ] };
    try {
      await onSave({ revision: policy.revision, alerts, context });
    } catch (error) {
      status.textContent = error?.status === 409 ? "Settings changed. Reopen the panel to reload them." : "Could not save. Try again.";
    } finally {
      button.disabled = false;
    }
  });
  return form;
}
