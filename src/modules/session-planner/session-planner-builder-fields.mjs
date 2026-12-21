const BUILDER_TEXT_ROWS = 3;
const BUILDER_MATERIAL_ROWS = 2;

export function renderSessionPlannerBuilderFields(renderField, block, periodizationOptionLibrary = {}, { editable, isWarmUp = false } = {}) {
  const field = (key, label, options) => renderField(block, key, label, { ...options, editable });
  return `
${isWarmUp ? "" : `
  ${field("phase", "Phase", { long: false, listOptions: periodizationOptionLibrary.matchPhases })}
  ${field("subPhase", "Sub Phase", { long: false, listOptions: periodizationOptionLibrary.subPhases })}
`}
${field("objective", "Objective", { rows: BUILDER_TEXT_ROWS })}
${field("why", "Why", { rows: BUILDER_TEXT_ROWS })}
${field("organization", "Organization", { rows: BUILDER_TEXT_ROWS })}
${field("material", "Measure & Material", { rows: BUILDER_MATERIAL_ROWS })}
${isWarmUp ? "" : field("principles", "Principles & Coaching Points", { rows: 5 })}
  `;
}

export function refreshSessionPlannerWarmUpOverview(workspace, session, block) {
  const row = workspace.querySelector(".session-block-row.is-warm-up.is-active");
  if (!row || !block) return;
  const button = row.querySelector(".session-block-button");
  const title = block.title || block.label;
  const label = button.querySelector("span");
  if (title === block.label) {
    label?.remove();
  } else if (!label) {
    const marker = workspace.ownerDocument.createElement("span");
    marker.textContent = block.label;
    button.prepend(marker);
  }
  button.title = title;
  button.querySelector("strong").textContent = title;
  button.querySelector("small").textContent = block.minutes ? `${block.minutes} min` : "Ready to build";
  row.querySelector("[data-session-delete-block]")?.setAttribute("aria-label", `Delete ${title}`);
  const total = session.blocks.reduce((minutes, exercise) => minutes + (Number(exercise.minutes) || 0), 0);
  workspace.querySelector(".session-total-time-chip b").textContent = `${total} min`;
}
