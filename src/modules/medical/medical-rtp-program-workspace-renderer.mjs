import { createMedicalRehabFieldRenderer } from "./medical-rehab-field-renderer.mjs";
import { getMedicalRtpActionQueueItems, getMedicalRtpTrackerSummary } from "./medical-rtp-tracker-helpers.mjs";
import { createMedicalRtpProgramResourcesRenderer, dateLabel } from "./medical-rtp-program-resources-renderer.mjs";
import { getMedicalRtpExerciseCatalogItems } from "./medical-rtp-exercise-bank-data.mjs";
import { createMedicalDisplayHelpers } from "./medical-display-helpers.mjs";
import { getMedicalExerciseDemonstration, renderMedicalExerciseMedia } from "./medical-rtp-exercise-media.mjs";

const defaultEscapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

const defaultFormatMedicalDateLabel = (value) => String(value || "-");
const defaultGetMedicalRtpPhaseOption = (value) => ({ label: String(value || "Not set") });

const getParticipationTone = (participation) => {
  const value = Number(participation);
  if (!Number.isFinite(value)) return "neutral";
  if (value <= 0) return "unavailable";
  if (value < 100) return "modified";
  return "full";
};

const getProgramPlayerItems = (summary = {}) => {
  const signals = Array.isArray(summary.signals) ? summary.signals : [];
  const items = signals
    .map((signal) => {
      const plan = signal.activePlan || null;
      return {
        player: signal.player || {},
        plan,
        signal,
        tracker: plan ? getMedicalRtpTrackerSummary(plan) : null,
      };
    });
  const playerIds = new Set(items.map((item) => String(item.player?.id || "")).filter(Boolean));
  (Array.isArray(summary.activeCases) ? summary.activeCases : []).forEach(({ player = {}, plan = {} } = {}) => {
    const playerId = String(player.id || "");
    if (!playerId || !plan?.id || playerIds.has(playerId)) return;
    playerIds.add(playerId);
    items.push({
      player,
      plan,
      signal: { player, activePlan: plan, primaryActionDriver: plan.injuryType || "Active RTP case" },
      tracker: getMedicalRtpTrackerSummary(plan),
    });
  });
  return items.sort((first, second) => {
      const firstActive = first.plan ? 1 : 0;
      const secondActive = second.plan ? 1 : 0;
      if (firstActive !== secondActive) return secondActive - firstActive;
      const firstParticipation = Number(first.plan?.participation ?? 101);
      const secondParticipation = Number(second.plan?.participation ?? 101);
      if (firstParticipation !== secondParticipation) return firstParticipation - secondParticipation;
      return String(first.player.name || "").localeCompare(String(second.player.name || ""));
    });
};

const getBoardItems = (summary = {}) =>
  (Array.isArray(summary.activeCases) ? summary.activeCases : [])
    .filter(({ player, plan }) => player?.id && plan?.id)
    .sort((first, second) => {
      const firstParticipation = Number(first.plan?.participation ?? 101);
      const secondParticipation = Number(second.plan?.participation ?? 101);
      if (firstParticipation !== secondParticipation) return firstParticipation - secondParticipation;
      return String(first.player?.name || "").localeCompare(String(second.player?.name || ""));
    });

const getMedicalBoardExercises = (plan = {}) =>
  (Array.isArray(plan?.medicalBoard?.exercises) ? plan.medicalBoard.exercises : []).filter(Boolean);

const rehabProgramFocusAreas = Object.freeze([
  { key: "posterior-thigh", label: "Posterior thigh", aliases: ["hamstring", "posterior thigh", "baklar", "baksida"] },
  { key: "anterior-thigh", label: "Anterior thigh", aliases: ["quad", "quadriceps", "front thigh", "framsida"] },
  { key: "groin", label: "Groin / adductor", aliases: ["groin", "adductor", "adduktor", "ljumske"] },
  { key: "hip", label: "Hip / glute", aliases: ["hip", "glute", "hoft", "sate"] },
  { key: "knee", label: "Knee", aliases: ["knee", "acl", "mcl", "meniscus", "patella", "kna"] },
  { key: "calf", label: "Calf", aliases: ["calf", "soleus", "gastrocnemius", "vad"] },
  { key: "ankle", label: "Ankle", aliases: ["ankle", "achilles", "foot", "fot", "hal"] },
  { key: "trunk", label: "Trunk / core", aliases: ["trunk", "core", "back", "lumbar", "rygg"] },
  { key: "shoulder", label: "Shoulder", aliases: ["shoulder", "arm", "skuldra"] },
  { key: "general", label: "General", aliases: ["general", "whole body", "capacity"] },
]);

const normalizeFocusText = (value = "") => String(value || "").trim().toLowerCase();

const getRehabFocusArea = (...values) => {
  const explicit = rehabProgramFocusAreas.find(area => area.key === normalizeFocusText(values[0]));
  if (explicit) return explicit;
  const text = normalizeFocusText(values.filter(Boolean).join(" "));
  const fallback = rehabProgramFocusAreas[rehabProgramFocusAreas.length - 1];
  if (!text) return fallback;
  return (
    rehabProgramFocusAreas.find((area) => (
      area.key === text ||
      normalizeFocusText(area.label) === text ||
      area.aliases.some((alias) => text.includes(normalizeFocusText(alias)))
    )) || fallback
  );
};

const renderRehabFocusOptions = (selectedKey = "") =>
  rehabProgramFocusAreas
    .map((area) => `<option value="${area.key}"${area.key === selectedKey ? " selected" : ""}>${area.label}</option>`)
    .join("");

export function createMedicalRtpProgramWorkspaceRenderer({
  escapeHtml = defaultEscapeHtml,
  formatMedicalDateLabel = defaultFormatMedicalDateLabel,
  renderMedicalPlayerAvatar = createMedicalDisplayHelpers({ escapeHtml }).renderMedicalPlayerAvatar,
  getMedicalRtpPhaseOption = defaultGetMedicalRtpPhaseOption,
} = {}) {
  const { renderList, renderExerciseBankOverlay } = createMedicalRtpProgramResourcesRenderer({
    escapeHtml, renderMedicalPlayerAvatar, getMedicalRtpPhaseOption, getMedicalBoardExercises, getParticipationTone,
  });

  const { renderFieldPreview, renderFieldEditor } = createMedicalRehabFieldRenderer({
    escapeHtml, renderMedicalPlayerAvatar, getMedicalRtpPhaseOption, getMedicalBoardExercises, renderRehabFocusOptions, getRehabFocusArea,
  });

  function renderProgramHeader({ player, plan }, selected) {
    const id = escapeHtml(plan.id);
    const dates = [dateLabel(plan.startDate), dateLabel(plan.endDate)].filter(Boolean).join(" &ndash; ");
    const area = normalizeFocusText(plan.injuryType).includes(normalizeFocusText(plan.bodyArea)) ? "" : plan.bodyArea;
    const injury = [plan.injuryType, area].filter(Boolean).map(escapeHtml).join(" &middot; ");
    return `<div class="rehab-identity" data-medical-board-name-option="${id}" ${selected ? "" : "hidden"}>
      ${renderMedicalPlayerAvatar(player, "medical-program-avatar")}
      <div class="rehab-person">
        <h2><span class="rehab-sr">Medical RTP program: </span>${escapeHtml(player.name || "Player")}</h2>
        ${player.position ? `<span>${escapeHtml(player.position)}</span>` : ""}
      </div>
      <div class="rehab-injury">
        <strong>${injury || "Medical plan"}</strong>
        ${dates ? `<span class="rehab-dates">${dates}</span>` : ""}
      </div>
      <div class="rehab-training">
        <strong>${escapeHtml(getMedicalRtpPhaseOption(plan.rtpPhase).label)}</strong>
        <span>${plan.participation == null ? "Not set" : escapeHtml(plan.participation) + "% recommended"}</span>
      </div>
      <button type="button" class="rehab-edit-plan" data-medical-edit-injury-plan="${id}">Edit plan</button>
    </div>`;
  }

  const renderMedicalBoard = (items, selectedPlanId) => {
    if (!items.length) return "";
    const selected = (item, index) => selectedPlanId ? item.plan.id === selectedPlanId : index === 0;
    return `
<article class="medical-program-board-card" data-medical-board-card ${selectedPlanId ? "" : "hidden"}>
  <div class="rehab-detail-top">
    <button type="button" class="rehab-icon rehab-back" data-medical-programs-back aria-label="Player programs" title="Back to player programs"></button>
    ${items.map((item, index) => renderProgramHeader(item, selected(item, index))).join("")}
  </div>
  ${items.map((item, index) => renderIndividualRehabProgram(item, selected(item, index))).join("")}
</article>`;
  };

  function renderExercise(exercise, plan, index) {
    const dose = String(exercise.dose ?? "").trim() || String(exercise.data ?? "").trim();
    const detail = String(exercise.detail || "").trim();
    const catalogExercise = getMedicalRtpExerciseCatalogItems().find(item => item.name === exercise.title);
    const id = escapeHtml(exercise.id);
    const planId = escapeHtml(plan.id);
    const title = escapeHtml(exercise.title);
    const edit = `data-medical-exercise-edit="${id}" data-medical-exercise-plan="${planId}"`;
    const focus = getRehabFocusArea(exercise.focusArea, exercise.focus, plan.bodyArea).label;
    return `
<article class="medical-rehab-program-row rehab-exercise">
  <div class="medical-program-exercise-visual">${catalogExercise && getMedicalExerciseDemonstration(catalogExercise)
    ? renderMedicalExerciseMedia(catalogExercise, escapeHtml)
    : '<span class="rehab-custom-visual" aria-hidden="true"></span>'}</div>
  <div class="rehab-movement">
    <strong><span class="rehab-sr">Exercise ${index + 1}: </span>${title}</strong>
    <small>${escapeHtml([exercise.phase || "Rehab", focus].join(" / "))}</small>
    ${detail ? `<p>${escapeHtml(detail)}</p>` : ""}
  </div>
  <div class="rehab-volume">${dose
    ? `<small>Dose</small><span class="medical-rehab-program-dose">${escapeHtml(dose)}</span>`
    : `<button type="button" ${edit} aria-label="Set dose for ${title}">Set dose</button>`}</div>
  <div class="rehab-row-tools">
    <button type="button" class="rehab-icon rehab-edit" ${edit} aria-label="Edit ${title}" title="Edit exercise"></button>
    <button type="button" class="rehab-icon rehab-remove" data-medical-remove-board-exercise="${planId}:${id}" aria-label="Remove ${title}" title="Remove exercise"></button>
  </div>
</article>`;
  }

  function renderFollowUp({ plan, review }, tracker, action) {
    const renderGroup = (key, label) => {
      const items = tracker.items.filter(item => item.groupKey === key);
      return !items.length ? "" : `<section class="rehab-checks">
        <h4>${label}</h4>
        <ul>${items.map(item => `<li class="is-${escapeHtml(item.status)}"><span>${escapeHtml(item.statusOption.label)}</span>${escapeHtml(item.item)}</li>`).join("")}</ul>
      </section>`;
    };
    const hasCriteria = tracker.items.some(item => ["gateCriteria", "nextSteps"].includes(item.groupKey));
    const date = dateLabel(plan.reviewDate) || (plan.reviewDate ? escapeHtml(formatMedicalDateLabel(plan.reviewDate)) : "");
    const planId = escapeHtml(plan.id);
    const timing = review?.key === "overdue" ? '<b class="is-overdue">Overdue</b>'
      : review?.daysUntil === 0 && review.key === "due" ? "<b>Today</b>" : "";
    return `<section class="rehab-review" aria-label="Clinical program decisions">
      <div class="rehab-review-heading">
        <div class="rehab-review-date">
          <h3>Next review</h3>
          <button type="button" data-medical-edit-injury-plan="${planId}" data-medical-rtp-focus="review-date"
            ${date ? `aria-label="Edit review date: ${date}"` : ""}>${date || "Set review date"}</button>
          ${date ? timing : ""}
        </div>
        ${tracker.total ? `<div class="rehab-next${tracker.counts.hold ? " is-hold" : ""}">
          <div><strong>Next step</strong><small>${escapeHtml(tracker.completionLabel)}</small></div>
          <p>${escapeHtml(tracker.nextDecision)}</p>
        </div>
        <button type="button" data-medical-edit-injury-plan="${planId}" data-medical-rtp-focus="${escapeHtml(action?.key || "review")}"
          data-medical-rtp-focus-group="${escapeHtml(action?.focusGroupKey || "")}" data-medical-rtp-focus-index="${escapeHtml(action?.focusIndex || "")}">Review progress</button>`
          : `<div class="rehab-next">
            <strong>Next step</strong>
            <button type="button" data-medical-edit-injury-plan="${planId}" data-medical-rtp-focus="setup">Set review criteria</button>
          </div>`}
      </div>
      ${renderGroup("holdRules", "Stop or review if")}
      ${hasCriteria ? `<details${tracker.items.some(item => item.status === "hold" && item.groupKey !== "holdRules") ? " open" : ""}>
        <summary>Progression criteria</summary>
        ${renderGroup("gateCriteria", "Before progressing")}
        ${renderGroup("nextSteps", "Next exposure")}
      </details>` : ""}
    </section>`;
  }

  function renderIndividualRehabProgram(item, selected) {
    const { player, plan } = item;
    const exercises = getMedicalBoardExercises(plan);
    const defaultFocusKey = getRehabFocusArea(plan.bodyArea, plan.injuryType).key;
    const [action] = getMedicalRtpActionQueueItems([item]);
    const tracker = action?.tracker ?? getMedicalRtpTrackerSummary(plan);
    const reviewFirst = tracker.counts.hold > 0 || item.review?.key === "overdue" || item.review?.daysUntil === 0;
    const followUp = renderFollowUp(item, tracker, action);
    return `
<section class="medical-rehab-program-panel rehab-detail" data-medical-rehab-program-panel="${escapeHtml(plan.id)}" ${selected ? "" : "hidden"}>
  <div class="medical-program-workflow">
  <div class="rehab-program-content">
  ${reviewFirst ? followUp : ""}
  <div class="rehab-session">
    <header>
      <h3><span class="rehab-sr">Individual rehab program: </span>Exercises <small>${exercises.length}</small></h3>
      <button type="button" data-medical-rtp-exercise-open="${escapeHtml(plan.id)}" title="Add from Exercise Bank">Choose exercises</button>
    </header>
    <div role="group" aria-label="${escapeHtml(player.name || "Player")} exercises">
      ${exercises.length
        ? exercises.map((exercise, index) => renderExercise(exercise, plan, index)).join("")
        : '<p class="rehab-empty">No exercises assigned</p>'}
    </div>
    <details class="medical-program-add-exercise rehab-custom">
      <summary><span>Custom exercise</span><span>Edit exercise</span></summary>
      <form class="medical-rehab-program-form medical-board-exercise-form" data-medical-board-exercise-form="${escapeHtml(plan.id)}">
      <label>
      <span>Exercise</span>
      <input name="title" placeholder="Exercise name" autocomplete="off" required maxlength="90" />
      </label>
      <label>
      <span>Phase</span>
      <select name="phase">
      <option value="Medical restriction">Medical restriction</option>
      <option value="Rehab" selected>Rehab</option>
      <option value="Strength">Strength</option>
      <option value="Modified team">Modified team</option>
      <option value="Field exposure">Field exposure</option>
      <option value="Match return">Match return</option>
      </select>
      </label>
      <label>
      <span>Dose</span>
      <input name="dose" placeholder="Sets, reps, time or distance" autocomplete="off" maxlength="90" required />
      </label>
      <label>
      <span>Focus area</span>
      <select name="focusArea">${renderRehabFocusOptions(defaultFocusKey)}</select>
      </label>
      <label class="medical-rehab-program-note-field">
      <span>Comment</span>
      <textarea name="detail" rows="2" maxlength="180" placeholder="Technique cue, restrictions or response to monitor"></textarea>
      </label>
      <button type="submit">Add to program</button>
      </form>
    </details>
  </div>
  ${reviewFirst ? "" : followUp}
  </div>
  ${renderFieldPreview(item)}
  </div>
</section>`;
  }

  const renderRtpProgramsWorkspace = (summary = {}, exerciseCount = 0) => {
    const playerItems = getProgramPlayerItems(summary);
    const boardItems = getBoardItems(summary);
    const requestedSelectedPlanId = String(summary.selectedMedicalBoardPlanId || "");
    const selectedPlanId = boardItems.some((item) => item.plan?.id === requestedSelectedPlanId)
      ? requestedSelectedPlanId
      : "";
    const programView = selectedPlanId ? "detail" : "list";
    return `
<div class="medical-rtp-programs-workspace medical-programs-workspace">
<section class="medical-programs-layout medical-programs-layout-${escapeHtml(programView)}" data-medical-programs-layout data-medical-program-view="${escapeHtml(programView)}" aria-label="Medical programs workspace">
${renderList(playerItems, boardItems, selectedPlanId, exerciseCount)}
${renderMedicalBoard(boardItems, selectedPlanId)}
</section>
${boardItems.map(renderFieldEditor).join("")}
</div>
${renderExerciseBankOverlay()}
`;
  };

  return {
    renderRtpProgramsWorkspace,
  };
}
