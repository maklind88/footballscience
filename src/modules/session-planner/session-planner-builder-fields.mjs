export const sessionExerciseFields = [
  { key: "phase", label: "Phase" },
  { key: "subPhase", label: "Sub Phase" },
  { key: "objective", label: "Objective", rows: 3 },
  { key: "why", label: "Why", rows: 3 },
  { key: "organization", label: "Organization", rows: 3 },
  { key: "material", label: "Measure & Material", rows: 2 },
  { key: "principles", label: "Principles & Coaching Points", rows: 5 },
];

export function renderSessionPlannerBuilderFields(renderField, block, periodizationOptionLibrary = {}, { editable, isWarmUp = false } = {}) {
  const options = { phase: periodizationOptionLibrary.matchPhases, subPhase: periodizationOptionLibrary.subPhases };
  return sessionExerciseFields.map(({ key, label, rows }) => {
    if (isWarmUp && (!rows || key === "principles")) return "";
    return renderField(block, key, label, rows ? { rows, editable } : { long: false, listOptions: options[key], editable });
  }).join("\n");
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
