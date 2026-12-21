import { getMedicalRtpExerciseBankSearchText, getMedicalRtpExerciseCatalogItems, medicalRtpExerciseBankFilterOptions } from "./medical-rtp-exercise-bank-data.mjs";
import { getMedicalExerciseDemonstration, getMedicalExerciseBodyAreas, renderMedicalExerciseMedia } from "./medical-rtp-exercise-media.mjs";
import { medicalIndividualProtocols } from "./medical-exercise-demonstration-additions.mjs";

const defaultEscapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const phaseLabels = { rehab: "Rehabilitation", modified: "Modified training", full: "Full training", match: "Match preparation" };
const allLabels = { body: "All body areas", phase: "All stages" };
const labelFor = value => phaseLabels[value] || value.charAt(0).toUpperCase() + value.slice(1);

export function createMedicalRtpExerciseCatalogRenderer({ escapeHtml: e = defaultEscapeHtml } = {}) {
  const renderSelect = (label, key, options) => `<select data-medical-rtp-exercise-filter="${key}" aria-label="${e(label)}">
      <option value="all">${allLabels[key]}</option>
      ${options.map(value => `<option value="${e(value)}">${e(labelFor(value))}</option>`).join("")}
    </select>`;

  const renderFormat = (key, label, count) => `<label>
    <input type="radio" name="exercise-format" data-medical-rtp-exercise-filter="media" value="${key}" aria-label="${label}"${key === "all" ? " checked" : ""}>
    ${label}<small data-exercise-format-count="${key}" aria-hidden="true">${count}</small>
  </label>`;

  const renderCard = (exercise) => {
    const media = getMedicalExerciseDemonstration(exercise);
    const areas = getMedicalExerciseBodyAreas(exercise);
    const protocol = medicalIndividualProtocols[exercise.id];
    const searchText = [getMedicalRtpExerciseBankSearchText(exercise), ...areas].join(" ");
    return `<article class="medical-rtp-exercise-catalog-card" data-medical-rtp-exercise="${e(exercise.id)}" data-search="${e(searchText)}" data-phase="${e(exercise.phases.join(" "))}" data-body="${e(areas.join("|"))}" data-tissue="${e(exercise.tissueTypes.join(" "))}" data-risk="${e(exercise.riskLevel)}" data-media="${media ? "video" : protocol ? "protocol" : "none"}">
${media ? renderMedicalExerciseMedia(exercise, e) : `<div class="medical-exercise-media-empty">${protocol ? "Clinical plan" : "No video"}</div>`}
<button type="button" class="medical-rtp-exercise-catalog-body" data-medical-exercise-detail="${e(exercise.id)}" aria-label="View ${e(exercise.name)}">
<span class="rehab-exercise-name"><strong>${e(exercise.name)}</strong><small>${e(exercise.equipment.join(", "))}</small></span>
<span>${e(areas.map(labelFor).join(" / "))}</span>
<span>${e(exercise.phases.map(labelFor).join(" / ") || "Clinical review")}</span>
<b class="rehab-resource-arrow" aria-hidden="true"></b>
</button></article>`;
  };

  const renderExerciseCatalog = ({ targets = [], selectedPlanId = "", canEdit = false } = {}) => {
    const exercises = getMedicalRtpExerciseCatalogItems();
    const videos = exercises.filter(getMedicalExerciseDemonstration);
    const plans = exercises.filter(item => !getMedicalExerciseDemonstration(item));
    return `<section class="medical-rtp-exercise-catalog" data-medical-rtp-exercise-catalog aria-label="RTP Exercise Bank">
<div data-medical-exercise-browse>
<div class="exercise-bank-tools">
<div class="medical-exercise-toolbar rehab-resource-controls">
<label class="medical-exercise-search"><span>Search exercises</span><span class="medical-exercise-search-field"><img src="/src/modules/medical/icons/search.svg" alt="" width="18" height="18"><input type="search" data-medical-rtp-exercise-search aria-label="Search exercises" placeholder="Name, area or equipment" /></span></label>
<div class="medical-exercise-target rehab-resource-controls"><label><span>Player program</span><select data-medical-exercise-target aria-label="Player / injury" ${canEdit && targets.length ? "" : "disabled"}><option value="">${targets.length ? "Browse without assigning" : "No active programs"}</option>${targets.map(target => `<option value="${e(target.id)}"${target.id === selectedPlanId ? " selected" : ""}>${e(target.label)}</option>`).join("")}</select></label>
<span data-medical-exercise-feedback role="status"></span>
</div>
</div>
<form class="exercise-bank-filters rehab-resource-controls" data-medical-rtp-exercise-controls>
<div class="exercise-bank-segments exercise-bank-formats" role="radiogroup" aria-label="Exercise format">
${renderFormat("all", "All", exercises.length)}
${renderFormat("video", "Videos", videos.length)}
${renderFormat("protocol", "Clinical plans", plans.length)}
</div>
${renderSelect("Body area", "body", [...new Set(exercises.flatMap(getMedicalExerciseBodyAreas))].sort())}
${renderSelect("Stage", "phase", medicalRtpExerciseBankFilterOptions.phases)}
</form>
<div class="exercise-bank-results">
<span role="status">Showing <strong data-medical-rtp-exercise-count>${exercises.length}</strong> of ${exercises.length}</span>
<button type="button" data-medical-rtp-exercise-reset hidden>Clear filters</button>
</div>
</div>
<div class="rehab-exercise-columns" aria-hidden="true"><span>Exercise or plan</span><span>Body area</span><span>Stage</span></div>
<div class="medical-rtp-exercise-catalog-grid exercise-bank-videos">${videos.map(renderCard).join("")}</div>
<div class="medical-rtp-exercise-catalog-grid exercise-bank-plans">${plans.map(renderCard).join("")}</div>
<div class="medical-empty-inline" data-medical-rtp-exercise-empty hidden>No matching exercises or plans</div>
</div><div data-medical-exercise-details hidden></div></section>`;
  };

  const renderExerciseDetails = (exercise, { canEdit = false } = {}) => {
    const media = getMedicalExerciseDemonstration(exercise);
    const list = values => `<ul>${values.map(value => `<li>${e(value)}</li>`).join("")}</ul>`;
    return `<header class="medical-exercise-detail-heading">
<button type="button" class="medical-exercise-back" data-medical-exercise-back aria-label="Back to exercises" title="Back to exercises"></button>
<h3 tabindex="-1">${e(exercise.name)}</h3>
${exercise.intent ? `<p>${e(exercise.intent)}</p>` : ""}
</header>
<div class="medical-exercise-detail-layout"><div><div data-medical-exercise-player>${renderMedicalExerciseMedia(exercise, e, { detail: true })}</div>
<dl class="medical-exercise-facts"><dt>Body area</dt><dd>${e(getMedicalExerciseBodyAreas(exercise).map(labelFor).join(" / "))}</dd><dt>Equipment</dt><dd>${e(exercise.equipment.join(", ") || "None specified")}</dd><dt>Training stage</dt><dd>${e(exercise.phases.map(labelFor).join(" / "))}</dd></dl>
</div><div class="medical-exercise-detail-notes">
<section><h4>Stop or review if</h4>${list(exercise.holdRules)}</section>
<details><summary>Load and progression reference</summary>${media ? `<p class="medical-exercise-match-note">${e(media.matchNote || "Movement example only; the prescribed variation and dose take precedence.")}</p>` : ""}<p class="medical-exercise-caution">Clinical staff must confirm suitability, restrictions and dose for this injury.</p><dl class="medical-exercise-facts"><dt>Catalogue dose, not a prescription</dt><dd>${e(exercise.dosage)}</dd><dt>Make easier</dt><dd>${e(exercise.regression)}</dd><dt>Progress after review</dt><dd>${e(exercise.progression)}</dd></dl></details>
<button type="button" class="medical-exercise-use" data-medical-exercise-use="${e(exercise.id)}" ${canEdit ? "" : "disabled"}>Choose for program</button>
</div></div>`;
  };
  return { renderExerciseCatalog, renderExerciseDetails };
}
