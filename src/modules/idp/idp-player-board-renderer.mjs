import { escapeHtml } from "./idp-view-helpers.mjs";
import { createSessionPlannerVisualRenderer } from "../session-planner/session-planner-visual-renderer.mjs";
import { renderIdpBoardEquipmentIcon } from "./idp-board-equipment.mjs";
import { renderIdpPlayerSharingButton } from "./idp-player-sharing.mjs";
import { readPractice } from "./idp-practice-notes.mjs";
import { practiceDetails, practiceFacts, renderExerciseEditor } from "./idp-exercise-details.mjs";
import {
  buildIdpPlayerBoardBlock,
  IDP_PLAYER_BOARD_NEW_EXERCISE_ID,
  getIdpPlayerBoardUiState,
  idpPlayerBoardHelpers,
  idpBoardPen,
  normalizeBoardText as normalizeText,
  idpPlayerBoardPitchModeOptions,
  listIdpPlayerBoardInterventions,
} from "./idp-player-board-helpers.mjs";

const exerciseBankPageSize = 3;

function getRendererState(ui = {}) {
  const state = getIdpPlayerBoardUiState(ui);
  return {
    visualPreviewOpen: state.idpPlayerBoardPreviewOpen,
    tacticalboardOpen: state.idpPlayerBoardOpen,
    tool: state.idpPlayerBoardTool,
    color: state.idpPlayerBoardColor,
    lineWidth: state.idpPlayerBoardLineWidth,
    lineStyle: state.idpPlayerBoardLineStyle,
    pendingPoint: state.idpPlayerBoardPendingPoint,
    selectedElementId: state.idpPlayerBoardSelectedElementId,
    selectedElementIds: state.idpPlayerBoardSelectedElementIds,
    numberPickerElementId: state.idpPlayerBoardNumberPickerElementId,
    draftLineState: state.idpPlayerBoardDraftLineState,
    freehandState: state.idpPlayerBoardFreehandState,
    selectionState: state.idpPlayerBoardSelectionState,
  };
}

export function createIdpPlayerBoardVisualRenderer(block = {}, ui = {}, staffEditor = false) {
  return createSessionPlannerVisualRenderer({
    escapeHtml,
    renderEditorEquipmentIcon: renderIdpBoardEquipmentIcon,
    getState: () => getRendererState(ui),
    getPitchModeOptions: () => idpPlayerBoardPitchModeOptions,
    normalizeTacticalPitchMode: idpPlayerBoardHelpers.normalizeTacticalPitchMode,
    getTacticalPitchModeOption: idpPlayerBoardHelpers.getTacticalPitchModeOption,
    isTacticalElementSelected: (elementId) => {
      const state = getIdpPlayerBoardUiState(ui);
      return state.idpPlayerBoardSelectedElementIds.includes(elementId)
        || state.idpPlayerBoardSelectedElementId === elementId;
    },
    isTacticalPlayerType: idpPlayerBoardHelpers.isTacticalPlayerType,
    normalizeTacticalColor: idpPlayerBoardHelpers.normalizeTacticalColor,
    getDefaultTacticalColor: idpPlayerBoardHelpers.getDefaultTacticalColor,
    getTacticalRenderStrokeWidth: idpPlayerBoardHelpers.getTacticalRenderStrokeWidth,
    getTacticalStrokeDasharray: idpPlayerBoardHelpers.getTacticalStrokeDasharray,
    getDefaultTacticalLineStyle: idpPlayerBoardHelpers.getDefaultTacticalLineStyle,
    getTacticalDefaultCurveControlPoint: idpPlayerBoardHelpers.getTacticalDefaultCurveControlPoint,
    getTacticalCurveControlPoint: idpPlayerBoardHelpers.getTacticalCurveControlPoint,
    isTacticalGoalType: idpPlayerBoardHelpers.isTacticalGoalType,
    normalizeTacticalRotation: idpPlayerBoardHelpers.normalizeTacticalRotation,
    normalizeTacticalPlayerBadge: idpPlayerBoardHelpers.normalizeTacticalPlayerBadge,
    getTacticalPitchDimensionsForBlock: idpPlayerBoardHelpers.getTacticalPitchDimensionsForBlock,
    cloneTacticalElement: idpPlayerBoardHelpers.cloneTacticalElement,
    createLineElement: staffEditor ? idpBoardPen(block, ui) : idpPlayerBoardHelpers.createLineElement,
    ensureTacticalFrames: () => Array.isArray(block.tacticalFrames) ? block.tacticalFrames : [],
    getTacticalActiveFrameId: () => block.tacticalActiveFrameId || block.tacticalFrames?.[0]?.id || "",
    getTacticalSelectedElementIds: () => getIdpPlayerBoardUiState(ui).idpPlayerBoardSelectedElementIds,
    getTacticalNumberPickerElementId: () => getIdpPlayerBoardUiState(ui).idpPlayerBoardNumberPickerElementId,
    clearTacticalNumberPickerElementId: () => {},
  });
}

export function renderIdpPlayerBoardExerciseVisual(block = {}, ui = {}, options = {}) {
  const html = createIdpPlayerBoardVisualRenderer(block, ui, options.staffEditor).renderExerciseVisual(block, options);
  const objectCount = Array.isArray(block.tacticalElements) ? block.tacticalElements.length : 0;
  return html.replace(
    'class="session-visual-board',
    `data-idp-board-rendered-object-count="${objectCount}" class="session-visual-board`
  );
}

function exerciseMatchesSearch(item = {}, query = "") {
  const normalizedQuery = normalizeText(query).toLowerCase();
  if (!normalizedQuery) return true;
  return [
    item.title,
    item.objective,
    item.coachingCue,
    item.status,
  ].some((value) => normalizeText(value).toLowerCase().includes(normalizedQuery));
}

function renderExerciseEntry(item, block, canEdit, uiState, detail, { canShare = false, draft = false, index = 0 } = {}) {
  const id = item.id;
  const selected = draft
    ? uiState.idpPlayerBoardSelectedInterventionId === id
    : block.interventionId === id;
  const editing = selected && canEdit && uiState.idpPlayerBoardEditingInterventionId === id;
  const practice = readPractice(item.objective, uiState.findOriginalPractice);
  if (editing) return `<article class="idp-exercise-entry is-active is-editing">
    ${renderExerciseEditor(block, detail, practice, uiState.idpExerciseEdit)}
  </article>`;
  const title = draft && !practice ? "Draft exercise" : normalizeText(item.title, `Exercise ${index + 1}`);
  const objective = practice ? practice.objective : draft ? "Unsaved individual board" : normalizeText(item.objective || item.coachingCue, "Individual intervention");
  const frameCount = item.boardState?.tacticalFrames?.length || 1;
  const status = draft ? (practice ? "Draft exercise" : "") :
    frameCount > 1 ? `${frameCount} frames` : practice ? "" : "1 frame";
  const shareButton = canShare && !draft
    ? renderIdpPlayerSharingButton("exercise", { id, status: item.status || "active" })
    : "";
  return `
    <article class="idp-exercise-entry${selected ? " is-active" : ""}">
      <div class="idp-exercise-entry-head">
        <button type="button" aria-pressed="${selected}" data-idp-board-select="${escapeHtml(id)}">
          <span>${escapeHtml(title)}</span>
          ${objective ? `<small class="idp-practice-objective">${escapeHtml(objective.length > 110 ? objective.slice(0, 107) + "…" : objective)}</small>` : ""}
          ${practiceFacts(practice)}
          ${status ? `<em>${escapeHtml(status)}</em>` : ""}
        </button>
        ${canEdit || shareButton ? `<div class="idp-exercise-entry-actions">
          ${shareButton}
          ${canEdit ? `<button type="button" data-idp-board-edit-details="${escapeHtml(id)}" aria-expanded="${editing}" aria-label="Edit exercise: ${escapeHtml(title)}" title="Edit exercise">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 3 5 5L8 21H3v-5L16 3Zm-2 2 5 5"/></svg>
          </button>` : ""}
          ${canEdit && !draft ? `<button type="button" data-idp-board-delete="${escapeHtml(id)}" data-idp-board-row-version="${escapeHtml(String(item.rowVersion || 0))}" aria-label="Delete exercise: ${escapeHtml(title)}" title="Delete exercise">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>
          </button>` : ""}
        </div>` : ""}
      </div>
      ${selected ? practiceDetails(item, practice) : ""}
    </article>
  `;
}

function renderExerciseBank(interventions, block, canEdit, uiState, detail, canShare) {
  const playerName = normalizeText(detail.profile?.playerName);
  const bankTitle = playerName ? `${playerName} · Exercise Bank` : "Exercise Bank";
  const savedInterventions = interventions.filter((item) => {
    const itemId = normalizeText(item?.id);
    return Boolean(itemId && !itemId.startsWith("draft-") && !itemId.startsWith("legacy-"));
  });
  const searchQuery = normalizeText(uiState.idpPlayerBoardExerciseSearchQuery);
  const searchOpen = Boolean(uiState.idpPlayerBoardExerciseSearchOpen || searchQuery);
  const visibleCount = Math.max(
    exerciseBankPageSize,
    Number.isInteger(Number(uiState.idpPlayerBoardExerciseVisibleCount))
      ? Number(uiState.idpPlayerBoardExerciseVisibleCount)
      : exerciseBankPageSize
  );
  const filteredInterventions = savedInterventions.filter((item) => exerciseMatchesSearch(item, searchQuery));
  const visibleInterventions = filteredInterventions.slice(0, visibleCount);
  const hiddenCount = Math.max(0, filteredInterventions.length - visibleInterventions.length);
  const draft = uiState.idpPlayerBoardSelectedInterventionId === IDP_PLAYER_BOARD_NEW_EXERCISE_ID
    ? { id: IDP_PLAYER_BOARD_NEW_EXERCISE_ID }
    : interventions.find(item => item.id === "draft-idp-player-board");
  return `
    <section class="idp-player-board-exercise-bank" aria-label="Individual exercise bank">
      <div class="idp-player-board-bank-head">
        <div class="idp-player-board-bank-heading">
          <div>
            <span>${escapeHtml(bankTitle)}</span>
            <strong>${escapeHtml(String(savedInterventions.length))} saved exercise${savedInterventions.length === 1 ? "" : "s"}</strong>
          </div>
          <button type="button" class="idp-player-board-bank-search-toggle" data-idp-board-exercise-search-toggle
            aria-label="Search exercises" title="Search exercises" aria-expanded="${searchOpen}"
            aria-controls="idp-player-board-bank-search">
            <span class="idp-search-icon" aria-hidden="true"></span>
          </button>
        </div>
        <button type="button" data-idp-board-new aria-haspopup="dialog" ${canEdit ? "" : "disabled"}>New exercise</button>
      </div>
      <div id="idp-player-board-bank-search" class="idp-player-board-bank-search" ${searchOpen ? "" : "hidden"}>
        ${searchOpen ? `
        <input
          type="search"
          value="${escapeHtml(searchQuery)}"
          placeholder="Search exercises"
          aria-label="Search exercises"
          data-idp-board-exercise-search
        >
        ` : ""}
      </div>
      <div class="idp-player-board-bank-list">
        ${draft ? renderExerciseEntry(draft, block, canEdit, uiState, detail, { draft: true }) : ""}
        ${filteredInterventions.length ? visibleInterventions.map((item, index) =>
          renderExerciseEntry(item, block, canEdit, uiState, detail, { canShare, index })
        ).join("") : draft ? "" : `
          <div class="idp-player-board-bank-empty">
            <span>${searchQuery ? "No exercises match your search." : "No saved exercises yet."}</span>
          </div>
        `}
        ${hiddenCount ? `
          <button type="button" class="idp-player-board-bank-more" data-idp-board-load-more>
            <span>Load more exercises</span>
            <small>${escapeHtml(String(hiddenCount))} more available</small>
          </button>
        ` : ""}
      </div>
    </section>
  `;
}

function renderBoardStage(renderer, block = {}, { hasBoardContent, canEdit }) {
  const title = block.interventionId ? block.title : "Player Board";
  return `
    <div class="idp-player-board-stage-head">
      <strong aria-live="polite">${escapeHtml(title)}</strong>
      <div class="idp-player-board-actions" aria-label="Board actions">
        <button type="button" data-idp-board-preview aria-label="Preview" title="Preview" ${hasBoardContent ? "" : "disabled"}>
          ${renderer.renderActionIcon("eye")}
        </button>
        <button type="button" data-idp-board-open aria-label="Edit" title="Edit" ${canEdit ? "" : "disabled"}>
          ${renderer.renderActionIcon("pencil")}
        </button>
      </div>
    </div>
    <div class="idp-player-board-pitch-preview${hasBoardContent ? " has-content" : " is-empty"}">
      ${renderer.renderExerciseVisual(block, { large: true })}
    </div>
  `;
}

function renderIdpTacticalboardOverlay(renderer, block = {}, canEdit = false, playerName = "") {
  const overlay = renderer.renderTacticalboardOverlay({ ...block, title: normalizeText(playerName, "Player") });
  if (!overlay) return "";
  const saveDisabled = !canEdit ? "disabled" : "";
  const blockRowVersion = Number(block.rowVersion);
  const deleteButton = !block.isDraft && block.interventionId ? `
            <button
              type="button"
              class="idp-player-board-editor-delete"
              data-idp-board-delete="${escapeHtml(block.interventionId)}"
              data-idp-board-row-version="${escapeHtml(String(blockRowVersion > 0 ? blockRowVersion : 0))}"
              ${canEdit ? "" : "disabled"}
            >Delete exercise</button>
  ` : "";
  const closeButton = `<button type="button" class="session-library-close-button" data-session-close-tacticalboard aria-label="Close tacticalboard">Close</button>`;
  const actions = `
          <div class="idp-player-board-editor-actions">
            <label class="idp-player-board-editor-name">
              <span>Exercise name</span>
              <input type="text" data-idp-board-title value="${escapeHtml(block.title || "")}" maxlength="180" placeholder="Exercise name" ${canEdit ? "" : "readonly"}>
            </label>
            ${deleteButton}
            <button type="button" class="idp-player-board-editor-save" data-idp-board-save ${saveDisabled}>Save exercise</button>
            ${closeButton}
          </div>`;

  const closeButtonPattern = /<button\b[^>]*data-session-close-tacticalboard\b[^>]*>(?:.|[\r\n])*?<\/button>/;
  const withActions = closeButtonPattern.test(overlay)
    ? overlay.replace(closeButtonPattern, actions)
    : overlay.replace("</header>", `${actions}</header>`);
  return withActions;
}

export function renderIdpPlayerBoardPage(detail = {}, canEdit = false, ui = {}, { canShare = false, renderTrainingBoard, findOriginalPractice } = {}) {
  const uiState = getIdpPlayerBoardUiState(ui);
  uiState.findOriginalPractice = findOriginalPractice;
  const interventions = listIdpPlayerBoardInterventions(detail);
  const block = buildIdpPlayerBoardBlock(detail, {
    selectedInterventionId: uiState.idpPlayerBoardSelectedInterventionId,
  });
  const renderer = createIdpPlayerBoardVisualRenderer(block, ui, true);
  // The shell also uses the shared pitch renderer before IDP is open.
  const training = renderTrainingBoard?.(detail, ui, canEdit) ?? { html: "", diagram: "" };
  const hasBoardContent = Boolean(block.visualImage || block.tacticalFrames.some((frame) => frame.elements.length));
  return `
    <section class="idp-profile-subpage idp-profile-player-board-page">
      <article class="idp-player-board-panel">
        <aside class="idp-player-board-sidebar">
          ${training.html}
          ${renderExerciseBank(interventions, block, canEdit, uiState, detail, canShare)}
        </aside>
        <div class="idp-player-board-visual-stack">
          <div class="idp-player-board-stage">
            ${training.diagram || renderBoardStage(renderer, block, { hasBoardContent, canEdit })}
          </div>
        </div>
      </article>
      ${renderer.renderVisualPreviewOverlay(block, { readOnlyPlayback: true })}
      ${renderIdpTacticalboardOverlay(renderer, block, canEdit, detail.profile?.playerName)}
    </section>
  `;
}
