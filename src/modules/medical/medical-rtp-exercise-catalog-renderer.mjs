import { getMedicalRtpExerciseBankSearchText, getMedicalRtpExerciseCatalogItems, medicalRtpExerciseBankFilterOptions } from "./medical-rtp-exercise-bank-data.mjs";
import { getMedicalExerciseDemonstration, getMedicalExerciseBodyAreas, renderMedicalExerciseMedia } from "./medical-rtp-exercise-media.mjs";
import { medicalIndividualProtocols } from "./medical-exercise-demonstration-additions.mjs";

const defaultEscapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const phaseLabels = { rehab: "Rehabilitation", modified: "Modified training", full: "Full training", match: "Match preparation", video: "With video", protocol: "Individual clinical plans" };

export function createMedicalRtpExerciseCatalogRenderer({ escapeHtml: e = defaultEscapeHtml } = {}) {
  const renderSelect = (label, key, options) => `<label><span>${e(label)}</span><select data-medical-rtp-exercise-filter="${key}" aria-label="${e(label)}"><option value="all">All</option>${options.map(value => `<option value="${e(value)}">${e(phaseLabels[value] || value)}</option>`).join("")}</select></label>`;

  const renderCard = (exercise) => {
    const media = getMedicalExerciseDemonstration(exercise);
    const areas = getMedicalExerciseBodyAreas(exercise);
    return `<article class="medical-rtp-exercise-catalog-card" data-medical-rtp-exercise="${e(exercise.id)}" data-search="${e(getMedicalRtpExerciseBankSearchText(exercise))}" data-phase="${e(exercise.phases.join(" "))}" data-body="${e(areas.join("|"))}" data-tissue="${e(exercise.tissueTypes.join(" "))}" data-risk="${e(exercise.riskLevel)}" data-media="${media ? "video" : medicalIndividualProtocols[exercise.id] ? "protocol" : "none"}">
${renderMedicalExerciseMedia(exercise, e)}
<div class="medical-rtp-exercise-catalog-body"><header><span>${e(areas.slice(0, 2).join(" / "))}</span><strong>${e(exercise.name)}</strong></header>
<p>${e(exercise.equipment.join(" / "))}</p>
<footer><small>${media ? e(media.source) : e(phaseLabels[exercise.phases[0]] || "Clinical review")}</small><button type="button" data-medical-exercise-detail="${e(exercise.id)}" aria-label="View ${e(exercise.name)}">View exercise</button></footer></div></article>`;
  };

  const renderExerciseCatalog = ({ targets = [], selectedPlanId = "", canEdit = false } = {}) => {
    const exercises = getMedicalRtpExerciseCatalogItems().sort((a, b) => Number(Boolean(getMedicalExerciseDemonstration(b))) - Number(Boolean(getMedicalExerciseDemonstration(a))));
    return `<section class="medical-rtp-exercise-catalog" data-medical-rtp-exercise-catalog aria-label="RTP Exercise Bank">
<div class="medical-exercise-target"><label><span>Player / injury</span><select data-medical-exercise-target aria-label="Player / injury" ${canEdit ? "" : "disabled"}><option value="">Browse without assigning</option>${targets.map(target => `<option value="${e(target.id)}"${target.id === selectedPlanId ? " selected" : ""}>${e(target.label)}</option>`).join("")}</select></label><span data-medical-exercise-feedback role="status"></span></div>
<div data-medical-exercise-browse>
<form class="medical-rtp-exercise-controls" data-medical-rtp-exercise-controls>
<label class="medical-rtp-library-search"><span>Search exercises</span><input type="search" data-medical-rtp-exercise-search aria-label="Search exercises" placeholder="Exercise, body area or equipment" /></label>
${renderSelect("Body area", "body", [...new Set(exercises.flatMap(getMedicalExerciseBodyAreas))].sort())}
${renderSelect("Stage", "phase", medicalRtpExerciseBankFilterOptions.phases)}
${renderSelect("Demonstration", "media", ["video", "protocol"])}
</form>
<div class="medical-rtp-library-meta" role="status"><span><strong data-medical-rtp-exercise-count>${exercises.length}</strong> exercises and clinical plans</span></div>
<div class="medical-rtp-exercise-catalog-grid">${exercises.map(renderCard).join("")}</div>
<div class="medical-empty-inline" data-medical-rtp-exercise-empty hidden>No exercises match these filters.</div>
</div><div data-medical-exercise-details hidden></div></section>`;
  };

  const renderExerciseDetails = (exercise, { canEdit = false } = {}) => {
    const media = getMedicalExerciseDemonstration(exercise);
    const list = values => `<ul>${values.map(value => `<li>${e(value)}</li>`).join("")}</ul>`;
    return `<button type="button" class="medical-exercise-back" data-medical-exercise-back>Back to exercises</button>
<header class="medical-exercise-detail-heading"><span>${e(getMedicalExerciseBodyAreas(exercise).join(" / "))}</span><h3 tabindex="-1">${e(exercise.name)}</h3><p>${e(exercise.intent)}</p></header>
<div class="medical-exercise-detail-layout"><div><div data-medical-exercise-player>${renderMedicalExerciseMedia(exercise, e, { detail: true })}</div>
${media ? `<p class="medical-exercise-source">${e(media.title)} / <a href="${e(media.sourceUrl)}" target="_blank" rel="noopener noreferrer">${e(media.source)}</a></p><p class="medical-exercise-match-note">${e(media.matchNote || "Movement example only; the prescribed variation and dose take precedence.")}</p><p class="medical-exercise-video-fallback"><a href="https://www.youtube.com/watch?v=${media.videoId}" target="_blank" rel="noopener noreferrer">Open on YouTube</a><span> if playback is unavailable here.</span></p>` : ""}
<p class="medical-exercise-caution">Clinical staff must confirm suitability, restrictions and dose for this injury.</p>
<dl class="medical-exercise-facts"><dt>Equipment</dt><dd>${e(exercise.equipment.join(", ") || "None specified")}</dd><dt>Training stage</dt><dd>${e(exercise.phases.map(phase => phaseLabels[phase] || phase).join(" / "))}</dd></dl>
</div><div class="medical-exercise-detail-notes">
<section><h4>Stop or review if</h4>${list(exercise.holdRules)}</section>
<details><summary>Load and progression reference</summary><dl class="medical-exercise-facts"><dt>Catalogue dose, not a prescription</dt><dd>${e(exercise.dosage)}</dd><dt>Make easier</dt><dd>${e(exercise.regression)}</dd><dt>Progress after review</dt><dd>${e(exercise.progression)}</dd></dl></details>
<button type="button" class="medical-exercise-use" data-medical-exercise-use="${e(exercise.id)}" ${canEdit ? "" : "disabled"}>Choose for program</button>
</div></div>`;
  };
  return { renderExerciseCatalog, renderExerciseDetails };
}
