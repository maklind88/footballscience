import { createSessionPlannerVisualRenderer } from "../session-planner/session-planner-visual-renderer.mjs";
import { buildIdpPlayerBoardBlock } from "../idp/idp-player-board-helpers.mjs";
import { renderIdpPlayerBoardExerciseVisual } from "../idp/idp-player-board-renderer.mjs";
import { medicalFieldDetail } from "./medical-field-state.mjs";
import { renderTacticalBoardArrowMarkerDef, renderTacticalBoardSvgElement } from "../tactical-board/index.mjs";

const getPlayerInitials = (name = "") =>
  String(name || "")
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toUpperCase() || "P";

export function createMedicalRehabFieldRenderer({
  escapeHtml, renderMedicalPlayerAvatar, getMedicalRtpPhaseOption, getMedicalBoardExercises, renderRehabFocusOptions, getRehabFocusArea,
}) {
  // Use the IDP board's pitch renderer without importing its player data or editor bindings.
  const { renderPitchDiagram } = createSessionPlannerVisualRenderer({ escapeHtml });
  const diagram = renderPitchDiagram("empty", { pitchMode: "full-wide", landscape: true });

  const renderMedicalBoardElement = (element, markerId, classPrefix) => {
    if (!["arrow", "run", "zone", "dashed-zone", "ellipse"].includes(element.type)) return "";
    return renderTacticalBoardSvgElement(
      {
        lineWidth: 1.35,
        lineStyle: element.type === "zone" ? "solid" : "dashed",
        ...element,
        type: element.type === "zone" ? "dashed-zone" : element.type,
      },
      markerId,
      { escapeHtml, classPrefix }
    );
  };

  const renderMedicalBoardMarker = (element = {}) => {
    if (!["cone", "text"].includes(element.type)) return "";
    const label = element.label || (element.type === "cone" ? "Cone" : "Note");
    return `
<span
class="medical-board-editor-marker medical-board-editor-marker-${escapeHtml(element.type)}"
style="--medical-board-x: ${Number(element.x) || 50}%; --medical-board-y: ${Number(element.y) || 50}%; --medical-board-color: ${escapeHtml(element.color || "#0f766e")};"
>
${element.type === "cone" ? `<i aria-hidden="true"></i>` : ""}
<b>${escapeHtml(label)}</b>
</span>
`;
  };

  function renderPitch(player, plan, editor) {
    if (!editor && plan.medicalBoard?.fieldDrawing?.version === 1) {
      const block = buildIdpPlayerBoardBlock(medicalFieldDetail(plan, player.name));
      return `<div class="idp-profile-player-board-page medical-field-drawing" inert aria-hidden="true">
        ${renderIdpPlayerBoardExerciseVisual(block)}
      </div>`;
    }
    const elements = Array.isArray(plan.medicalBoard?.elements) ? plan.medicalBoard.elements.filter(Boolean) : [];
    const layer = editor ? "medical-board-editor" : "medical-board";
    const markerId = `${layer}-arrow-${String(plan.id).replace(/[^a-z0-9_-]/giu, "-")}`;
    const drawings = elements.map(element => renderMedicalBoardElement(element, markerId, `${layer}-shape`)).join("");
    const canvas = editor ? `data-medical-board-canvas="${escapeHtml(plan.id)}" aria-label="${escapeHtml(player.name)} board canvas"` : 'aria-hidden="true"';
    return `
<div class="medical-field session-visual-board session-visual-board-landscape session-visual-board-mode-full-wide">
  <div class="session-visual-board-surface" ${canvas}>
    ${diagram}
    <svg class="${editor ? "medical-board-editor-pitch" : "medical-board-plan-svg"}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>${renderTacticalBoardArrowMarkerDef(markerId, { escapeHtml })}</defs>
      <g class="${layer}-layer">${drawings}</g>
    </svg>
    <div class="medical-board-html-markers">${elements.map(renderMedicalBoardMarker).join("")}</div>
    <span class="medical-field-player" data-medical-board-player-home>${escapeHtml(getPlayerInitials(player.name))}</span>
  </div>
</div>`;
  }

  function renderFieldPreview({ player, plan }) {
    const id = escapeHtml(plan.id);
    const name = escapeHtml(player.name);
    return `<section class="medical-program-secondary-tool medical-field-preview" data-medical-board-plan-view="${id}">
      <header class="medical-field-heading">
        <h3>Field Board</h3>
        <button type="button" class="rehab-icon" data-medical-preview-field
          aria-label="Preview field board for ${name}" aria-haspopup="dialog" title="Preview field board"></button>
        <button type="button" class="rehab-icon rehab-edit" data-medical-board-edit-button="${id}" data-medical-open-board-plan="${id}"
          aria-label="Edit field board for ${name}" aria-haspopup="dialog" title="Edit field board"></button>
      </header>
      <div class="medical-field-picture" data-medical-open-board-plan="${id}">${renderPitch(player, plan, false)}</div>
      <dialog class="medical-field-viewer" aria-label="Field board preview for ${name}" closedby="any">
        <header class="medical-field-heading">
          <h3>${name}</h3>
          <button type="button" class="rehab-icon" data-medical-close-field-preview aria-label="Close field board preview" title="Close preview" autofocus></button>
        </header>
      </dialog>
    </section>`;
  }

  const renderMedicalBoardExerciseList = (plan = {}) => {
    const exercises = getMedicalBoardExercises(plan);
    if (!exercises.length) {
      return `<div class="medical-board-editor-empty">No player-specific board exercises yet.</div>`;
    }
    return exercises
      .map(
        (exercise) => `
<article class="medical-board-exercise-item">
<div>
<strong>${escapeHtml(exercise.title)}</strong>
<small>${escapeHtml([exercise.phase, exercise.dose || exercise.data, exercise.detail].filter(Boolean).join(" / "))}</small>
</div>
<button type="button" data-medical-remove-board-exercise="${escapeHtml(plan.id)}:${escapeHtml(exercise.id)}" aria-label="Remove ${escapeHtml(exercise.title)}" title="Remove exercise" class="rehab-icon rehab-remove"></button>
</article>
`
      )
      .join("");
  };

  function renderFieldEditor({ player, plan }) {
    if (!player?.id || !plan?.id) return "";
    const phaseLabel = getMedicalRtpPhaseOption(plan.rtpPhase).label;
    const participation = Number(plan.participation ?? 0);
    return `
<div class="medical-board-editor-overlay" data-medical-board-editor-overlay="${escapeHtml(plan.id)}" data-player-id="${escapeHtml(player.id)}" data-player-name="${escapeHtml(player.name)}" hidden aria-hidden="true">
<section class="medical-board-editor-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(player.name || "Player")} RTP Player Board" tabindex="-1">
<header class="medical-board-editor-header">
<div class="medical-board-editor-player">
${renderMedicalPlayerAvatar(player, "medical-program-avatar")}
<div>
<span>RTP Player Board</span>
<h3>${escapeHtml(player.name || "Player")}</h3>
<small>${escapeHtml([player.position, plan.injuryType, `${participation}%`, phaseLabel].filter(Boolean).join(" / "))}</small>
</div>
</div>
<div class="medical-board-editor-actions">
<span data-medical-field-status role="status"></span>
<button type="button" data-medical-toggle-board-exercises aria-expanded="false" aria-label="Player exercises"><span>Player </span>Exercises</button>
<button type="button" data-medical-edit-injury-plan="${escapeHtml(plan.id)}" aria-label="Open Medical Plan"><span>Open Medical </span>Plan</button>
<button type="button" data-medical-save-board aria-label="Save board">Save<span> board</span></button>
<button type="button" data-medical-close-board-editor aria-label="Close RTP Player Board" title="Close RTP Player Board"><span class="medical-close-symbol" aria-hidden="true"></span></button>
</div>
</header>
<div class="medical-board-editor-layout">
<div data-medical-field-host></div>
<div class="medical-field-workspace">
<div class="medical-board-editor-tools" aria-label="RTP Player Board tools">
<div>
<button type="button" class="is-active" data-medical-board-tool="arrow" aria-label="Arrow" title="Arrow"><span class="medical-tool-symbol" aria-hidden="true"></span></button>
<button type="button" data-medical-board-tool="run" aria-label="Run" title="Run"><span class="medical-tool-symbol" aria-hidden="true"></span></button>
<button type="button" data-medical-board-tool="zone" aria-label="Zone" title="Zone"><span class="medical-tool-symbol" aria-hidden="true"></span></button>
<button type="button" data-medical-board-tool="cone" aria-label="Cone" title="Cone"><span class="medical-tool-symbol" aria-hidden="true"></span></button>
<button type="button" data-medical-board-tool="text" aria-label="Text" title="Text"><span class="medical-tool-symbol" aria-hidden="true"></span></button>
</div>
</div>
${renderPitch(player, plan, true)}
</div>
<aside class="medical-board-editor-exercises" aria-label="Player board exercises">
<header>
<span>Player exercises</span>
<strong>${getMedicalBoardExercises(plan).length}</strong>
</header>
<div>${renderMedicalBoardExerciseList(plan)}</div>
<details class="medical-field-add">
<summary>New exercise</summary>
<form class="medical-board-exercise-form" data-medical-board-exercise-form="${escapeHtml(plan.id)}">
<label><span>Exercise name</span><input name="title" placeholder="Exercise name" autocomplete="off" /></label>
<label><span>Phase</span><select name="phase">
<option value="Medical restriction">Medical restriction</option>
<option value="Rehab" selected>Rehab</option>
<option value="Strength">Strength</option>
<option value="Modified team">Modified team</option>
<option value="Field exposure">Field exposure</option>
<option value="Match return">Match return</option>
</select></label>
<label><span>Dose</span><input name="dose" placeholder="Sets, reps or time" autocomplete="off" /></label>
<label><span>Focus area</span><select name="focusArea">${renderRehabFocusOptions(getRehabFocusArea(plan.bodyArea, plan.injuryType).key)}</select></label>
<label><span>Clinical note</span><textarea name="detail" rows="3" placeholder="Clinical cue, pain response or coaching point"></textarea></label>
<button type="submit">Add exercise</button>
</form>
</details>
</aside>
</div>
</section>
</div>`;
  }

  return { renderFieldPreview, renderFieldEditor };
}
