import { renderSetPieceToolIcon } from "../set-pieces-room/tool-icons.mjs";

const warmUpFlame = '<path d="M12 3c1 5-4.5 6.7-4.5 10 0-1.3-.9-2.5-2-3C4.5 11.5 4 13.1 4 15a8 8 0 0 0 16 0c0-4.2-2.9-7.9-8-12Z"/>';
const iconPaths = {
  warmUp: warmUpFlame,
  warmUpLibrary: `<path d="M3 19V5h6l2 2h10v12Z"/><g transform="translate(6 8) scale(.5)" stroke-width="2.2">${warmUpFlame}</g>`,
  exercise: '<path d="M13 3H5v18h14V9l-6-6Zm0 0v6h6m-7 3v6m-3-3h6"/>',
  tacticalboard: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M12 5v14M2.5 9h4v6h-4m19-6h-4v6h4"/><circle cx="12" cy="12" r="2.5"/>',
};

function renderAddMenuOption({ action, icon, label, alreadyAdded = false }) {
  const glyph = icon === "library"
    ? renderSetPieceToolIcon("library")
    : `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${iconPaths[icon]}</svg>`;
  return `
    <button type="button" ${action}${alreadyAdded ? " disabled" : ""}>
      <span class="session-add-menu-icon" aria-hidden="true">${glyph}</span>
      <strong class="session-add-menu-copy">${label}</strong>
      ${alreadyAdded ? '<span class="session-add-menu-status">Added</span>' : ""}
    </button>
  `;
}

function renderTeamOptions(hasWarmUp, canAddExercise) {
  return `
    <div class="session-add-menu-group is-warm-up" role="group" aria-labelledby="sessionAddWarmUpLabel">
      <span class="session-add-menu-heading" id="sessionAddWarmUpLabel">Warm Up</span>
      ${renderAddMenuOption({ action: "data-session-add-warm-up", icon: "warmUp", label: "New warm-up", alreadyAdded: hasWarmUp })}
      ${renderAddMenuOption({ action: "data-session-open-warm-up-library", icon: "warmUpLibrary", label: "Warm Up Library" })}
    </div>
    ${canAddExercise ? `
      <div class="session-add-menu-group" role="group" aria-labelledby="sessionAddExercisesLabel">
        <span class="session-add-menu-heading" id="sessionAddExercisesLabel">Exercises</span>
        ${renderAddMenuOption({ action: "data-session-add-new", icon: "exercise", label: "New exercise" })}
        ${renderAddMenuOption({ action: "data-session-add-from-library", icon: "library", label: "Exercise Library" })}
        ${renderAddMenuOption({ action: "data-session-add-tacticalboard", icon: "tacticalboard", label: "Tacticalboard" })}
      </div>
    ` : ""}
  `;
}

function renderGoalkeeperOptions() {
  return `
    <div class="session-add-menu-group" role="group" aria-labelledby="sessionAddGKLabel">
      <span class="session-add-menu-heading" id="sessionAddGKLabel">GK exercises</span>
      ${renderAddMenuOption({ action: "data-session-gk-new", icon: "exercise", label: "New exercise" })}
      ${renderAddMenuOption({ action: 'data-session-gk-library aria-haspopup="dialog"', icon: "library", label: "GK Library" })}
    </div>
  `;
}

export function renderSessionPlannerAddMenu({ open, hasWarmUp, canAddExercise, goalkeeper = false }) {
  const label = goalkeeper ? "Add goalkeeper exercise" : "Add exercise";
  const disabled = goalkeeper && !canAddExercise;
  const expanded = Boolean(open && !disabled);
  return `
    <div class="session-add-menu-wrap">
      <button type="button" class="session-add-block-button" data-session-add-menu-toggle
        ${goalkeeper ? 'data-session-gk-add title="Add goalkeeper exercise"' : ""}${disabled ? " disabled" : ""}
        aria-label="${label}" aria-haspopup="menu" aria-expanded="${expanded}"${expanded ? ' aria-controls="sessionPlannerAddMenu"' : ""}>+</button>
      ${expanded ? `
        <div class="session-add-menu" id="sessionPlannerAddMenu" role="menu" aria-label="${label}">
          ${goalkeeper ? renderGoalkeeperOptions() : renderTeamOptions(hasWarmUp, canAddExercise)}
        </div>
      ` : ""}
    </div>
  `;
}
