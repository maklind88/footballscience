import { medicalProgramExerciseLine } from "./medical-program-exercise-update.mjs";
import { getMedicalRtpExerciseCatalogItems } from "./medical-rtp-exercise-bank-data.mjs";
import { getMedicalExerciseDemonstration, renderMedicalExerciseMedia } from "./medical-rtp-exercise-media.mjs";
import { dateLabel, exerciseDose, programDates, programInjury, reviewTiming } from "./medical-rtp-program-resources-renderer.mjs";
import { getMedicalRtpActionQueueItems, getMedicalRtpTrackerSummary } from "./medical-rtp-tracker-helpers.mjs";

const entries = values => Array.isArray(values) ? values.filter(Boolean) : [];

function exerciseRow(exercise, index, catalog, text) {
  const match = catalog.find(item => item.name === exercise.title);
  const video = match && getMedicalExerciseDemonstration(match);
  const inlineId = `medicalRehabVideo${index}`;
  const dose = exerciseDose(exercise);
  const area = exercise.focusArea?.replaceAll("-", " ").replace(/^./, letter => letter.toUpperCase());
  const context = [exercise.phase, area].filter(Boolean).map(text).join(" &middot; ");
  return `<li>
    <div class="player-rehab-row">
      ${video ? renderMedicalExerciseMedia(match, text, { detail: true, inlineId })
        : '<span class="player-rehab-placeholder" aria-hidden="true"></span>'}
      <div>
        <strong>${text(exercise.title)}</strong>
        ${context ? `<small>${context}</small>` : ""}
        ${exercise.detail ? `<p>${text(exercise.detail)}</p>` : ""}
      </div>
      <div class="player-rehab-dose">${dose ? `<small>Dose</small><strong>${text(dose)}</strong>` : "<span>Dose missing</span>"}</div>
    </div>
    ${video ? `<div id="${inlineId}" data-medical-exercise-player hidden></div>
      <small class="player-rehab-example">${text(video.matchNote || "Movement example only; the prescribed variation and dose take precedence.")}</small>` : ""}
  </li>`;
}

function referenceList(title, items, text) {
  const values = entries(items);
  if (!values.length) return "";
  return `<h4>${title}</h4><ul>${values.map(item => `<li>${text(item)}</li>`).join("")}</ul>`;
}

function renderCriteria(items, text) {
  const groups = { holdRules: "Stop or review if", nextSteps: "Next steps", gateCriteria: "Before progressing" };
  return Object.entries(groups).map(([key, label]) => {
    const rows = items.filter(item => item.groupKey === key && item.status !== "hold");
    return rows.length ? `<section class="player-rehab-checks">
      <h4>${label}</h4><ul>${rows.map(({ item, statusOption }) =>
        `<li><span>${text(item)}</span><strong class="is-${text(statusOption.key)}">${text(statusOption.label)}</strong></li>`).join("")}</ul>
    </section>` : "";
  }).join("");
}

function renderExercises(plan, tracker, text) {
  const exercises = entries(plan.medicalBoard?.exercises);
  const catalog = exercises.length ? getMedicalRtpExerciseCatalogItems() : [];
  // The plan's free-text starters can also include serialized copies of board exercises.
  const assigned = new Set(exercises.flatMap(item => [item.title, medicalProgramExerciseLine(item)]));
  const starters = entries(plan.rtpProgramExercises).filter(item => !assigned.has(item));
  const reference = [
    referenceList("Exercise starters", starters, text),
    referenceList("Load focus", plan.rtpProgramLoadText, text),
    referenceList("Phases", plan.rtpProgramPhases, text),
    referenceList("Risk factors", plan.rtpProgramRiskFactors, text),
    referenceList("Warning points", plan.rtpProgramWarningPoints, text),
    plan.rtpLibraryProfileName ? `<p>Guide: ${text(plan.rtpLibraryProfileName)}</p>` : "",
    plan.rtpLibraryEvidenceLevel ? `<p>Evidence: ${text(plan.rtpLibraryEvidenceLevel)}</p>` : "",
  ].join("");
  return `<section class="player-rehab-work">
    <section class="rehab-agenda" data-rehab-agenda="${text(plan.id)}" data-rehab-player="${text(plan.playerId)}" aria-label="Rehab schedule">
      <div class="agenda-summary">
        <strong>Schedule unavailable</strong>
        <button type="button" class="player-rehab-open" data-medical-open-program-detail="${text(plan.id)}">Open rehab program</button>
      </div>
    </section>
    ${exercises.length ? `<details class="player-rehab-templates" open>
      <summary>Program templates <span>${exercises.length}</span></summary>
      <ol class="medical-player-exercises">
      ${exercises.map((item, index) => exerciseRow(item, index, catalog, text)).join("")}
    </ol></details>` : ""}
    ${renderCriteria(tracker.items, text)}
    ${reference ? `<details${!exercises.length && starters.length ? " open" : ""}>
      <summary>Program reference</summary>${reference}
    </details>` : ""}
  </section>`;
}

function renderProgress(tracker, action, edit, text) {
  if (!tracker.total) return `<div class="player-rehab-steps">
    <strong>Progress</strong>
    <button type="button" ${edit} data-medical-rtp-focus="setup">Set review criteria</button>
  </div>`;
  const { blocker, counts, total } = tracker;
  return `<div class="player-rehab-steps">
    <div><strong>Progress</strong><span>${counts.passed} of ${total} passed</span></div>
    <progress value="${counts.passed}" max="${total}" aria-label="Steps passed"></progress>
    <button type="button" ${edit} data-medical-rtp-focus="${text(action?.key || "review")}"
      data-medical-rtp-focus-group="${text(blocker?.groupKey || "")}" data-medical-rtp-focus-index="${blocker?.index ?? ""}">Review progress</button>
  </div>`;
}

export function renderPlayerRehab(plan, { escapeHtml: text, getClinicalReview, getMedicalRtpPhaseOption }) {
  if (!plan) return `<div class="player-rehab player-rehab-empty">
    <h3>No active plan</h3>
    <button type="button" class="player-rehab-open" data-medical-modal-tab="plan">Create medical plan</button>
  </div>`;
  const id = text(plan.id);
  const edit = `data-medical-edit-injury-plan="${id}"`;
  const review = getClinicalReview(plan);
  const [action] = getMedicalRtpActionQueueItems([{ plan, review }]);
  const tracker = action?.tracker ?? getMedicalRtpTrackerSummary(plan);
  const holds = tracker.items.filter(item => item.status === "hold");
  const phase = plan.rtpPhase ? getMedicalRtpPhaseOption(plan.rtpPhase).label : "";
  const date = dateLabel(plan.reviewDate);
  const timing = reviewTiming(review);
  return `<div class="player-rehab">
    <header>
      <div>
        <h3>${text(programInjury(plan))}${phase ? `<span>${text(phase)}</span>` : ""}</h3>
        <p>${programDates(plan)}</p>
      </div>
      <button type="button" class="player-rehab-plan" ${edit}>Open Medical Plan</button>
    </header>
    ${holds.length ? `<div class="player-rehab-hold">${referenceList("On hold", holds.map(entry => `${entry.groupLabel}: ${entry.item}`), text)}</div>` : ""}
    <div class="player-rehab-body">
      ${renderExercises(plan, tracker, text)}
      <aside aria-label="Follow-up" class="${timing || holds.length ? "is-priority" : ""}">
        <h3>Follow-up</h3>
        <div class="player-rehab-date">
          <strong>Next review</strong>
          <button type="button" ${edit} data-medical-rtp-focus="review-date" ${date ? `aria-label="Edit review date: ${date}"` : ""}>${date || "Set review date"}</button>
          ${timing}
        </div>
        ${renderProgress(tracker, action, edit, text)}
        <small>Private to Medical</small>
      </aside>
    </div>
  </div>`;
}
