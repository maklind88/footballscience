import { getMedicalRtpTrackerSummary } from "./medical-rtp-tracker-helpers.mjs";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

export function dateLabel(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? dateFormat.format(time) : "";
}

export function programDates(plan) {
  const start = dateLabel(plan.startDate);
  const end = dateLabel(plan.endDate);
  if (start && end) return `${start} &ndash; ${end}`;
  return start ? `From ${start}` : end ? `Until ${end}` : "";
}

export function programTraining({ participation }) {
  const value = Number(participation);
  return String(participation ?? "").trim() && Number.isFinite(value)
    ? `${value}% recommended` : "Not set";
}

export function exerciseDose(exercise) {
  return String(exercise.dose ?? "").trim() || String(exercise.data ?? "").trim();
}

export function programInjury(plan) {
  const injury = String(plan.injuryType || "Medical plan");
  const area = String(plan.bodyArea || "");
  return !area || injury.toLowerCase().includes(area.toLowerCase()) ? injury : `${injury} · ${area}`;
}

export function reviewTiming(review) {
  if (review?.key === "overdue") return '<b class="is-overdue">Overdue</b>';
  if (review?.key === "due" && review.daysUntil === 0) return '<b class="is-today">Today</b>';
  return "";
}

export function trackerProgress(tracker) {
  if (!tracker.total) return "";
  const { passed } = tracker.counts;
  return `<div class="rehab-progress">
    <small>${passed}/${tracker.total} ${tracker.total === 1 ? "step" : "steps"} passed</small>
    <span class="medical-report-track" aria-hidden="true"><span style="width:${100 * passed / tracker.total}%"></span></span>
  </div>`;
}

const reviewFilters = [
  ["hold", "On hold", item => item.tracker?.counts.hold > 0],
  ["overdue", "Overdue", item => item.review?.key === "overdue"],
  ["today", "Due today", item => item.review?.daysUntil === 0],
  ["upcoming", "Next 7 days", item => item.review?.key === "due" && item.review.daysUntil > 0],
  ["unscheduled", "No review date", item => !item.plan.reviewDate],
];
const programFilters = [
  ...reviewFilters,
  ["empty", "No exercises", item => !item.exercises.length],
  ["dose", "Missing dose", item => item.missingDose],
];
const caseFilters = [
  ...reviewFilters,
  ["failed", "Failed checks", item => item.clearance.gateFailCount > 0],
];

export function caseFilterKeys(item) {
  return caseFilters.filter(([, , match]) => match(item)).map(([key]) => key).join(" ");
}

export function renderRehabFilters(active, cases = false, attentionCount = 0, { currentCount = active.length, otherCases = [] } = {}) {
  if (currentCount < 2 && !attentionCount && !otherCases.length) return "";
  const total = !currentCount && attentionCount ? `Needs attention (${attentionCount})`
    : cases ? `All cases (${currentCount})` : `${active.length} active programs`;
  const choices = (cases ? caseFilters : programFilters)
    .map(([key, label, match]) => ({ key, label, count: active.filter(match).length }))
    .filter(choice => choice.count);
  if (attentionCount && currentCount) choices.unshift({ key: "attention", label: "Needs attention", count: attentionCount });
  for (const [key, label] of [["past", "Past plans"], ["upcoming-plan", "Upcoming plans"]]) {
    const count = otherCases.filter(item => item.period === key).length;
    if (count) choices.push({ key, label, count });
  }
  const options = choices.map(({ key, label, count }) =>
    `<option value="${key}">${label} (${count})</option>`).join("");
  return `<div class="rehab-filters" role="search" aria-label="Filter ${cases ? "cases" : "rehab programs"}"${!currentCount && attentionCount ? " data-only-attention" : ""}>
    <label class="medical-rehab-search"><input type="search" placeholder="Search player or injury" aria-label="Search player or injury"></label>
    ${options ? `<select aria-label="${cases ? "Case status" : "Program status"}"><option value="">${total}</option>${options}</select>` : `<small>${total}</small>`}
    <button type="button" hidden${cases ? ' title="Clear filters" aria-label="Clear filters"' : ""}>${cases ? "" : "Clear filters"}</button>
    <span role="status"></span>
  </div>`;
}

export function createMedicalRtpProgramResourcesRenderer({
  escapeHtml: text, renderMedicalPlayerAvatar, getMedicalRtpPhaseOption, getMedicalBoardExercises,
}) {
  const renderExerciseBankOverlay = () => `
<div class="medical-rtp-exercise-overlay" data-medical-rtp-exercise-overlay hidden aria-hidden="true">
<section class="medical-rtp-exercise-overlay-panel" role="dialog" aria-modal="true" aria-labelledby="medical-rtp-exercise-bank-title" tabindex="-1">
<header class="medical-rtp-exercise-overlay-header">
<div>
<strong id="medical-rtp-exercise-bank-title">RTP Exercise Bank</strong>
</div>
<div class="exercise-bank-segments exercise-bank-views" role="radiogroup" aria-label="Exercise layout">
<label title="Gallery view"><input type="radio" name="exercise-layout" value="gallery" aria-label="Gallery view" checked></label>
<label title="List view"><input type="radio" name="exercise-layout" value="list" aria-label="List view"></label>
</div>
<button type="button" class="medical-rtp-exercise-close-button" data-medical-rtp-exercise-close aria-label="Close Exercise Bank" title="Close Exercise Bank"><span class="medical-close-symbol" aria-hidden="true"></span></button>
</header>
<div class="medical-rtp-exercise-overlay-body" data-medical-rtp-exercise-overlay-body>
<div class="medical-empty-inline">Exercise Bank loads when opened.</div>
</div>
</section>
</div>
`;

  function renderIdentity(player) {
    return `<span class="medical-program-player-identity">
      ${renderMedicalPlayerAvatar(player, "medical-program-avatar")}
      <span><strong>${text(player.name || "Player")}</strong><small>${text(player.position || "")}</small></span>
    </span>`;
  }

  function renderPicker(starters) {
    return `<dialog class="medical-program-squad-starters" aria-label="Choose a player">
      <header>
        <label class="medical-rehab-search"><input type="search" placeholder="Find a player" aria-label="Find a player" aria-description="Name, number or position" autofocus></label>
        <button type="button" data-rehab-close aria-label="Close player list"><span class="medical-close-symbol" aria-hidden="true"></span></button>
      </header>
      <div class="medical-rehab-options">
        ${starters.map(({ player }) => `<button type="button" data-medical-create-program="${text(player.id)}">
          ${renderIdentity(player)}
          ${player.number != null && player.number !== "" ? `<small>#${text(player.number)}</small>` : ""}
        </button>`).join("")}
        <p role="status" hidden>No players found</p>
      </div>
    </dialog>`;
  }

  function renderReview(plan, review) {
    const date = dateLabel(plan.reviewDate);
    return `<div class="medical-rehab-review">
      <span class="medical-rehab-label">Next review</span>
      ${date ? `<strong>${date}</strong>${reviewTiming(review)}` : "<small>Not scheduled</small>"}
    </div>`;
  }

  function renderActiveRow(item, selectedPlanId) {
    const { player, plan, tracker, review, exercises, missingDose } = item;
    const count = exercises.length;
    const dates = programDates(plan);
    const id = text(plan.id);
    const injury = programInjury(plan);
    const filters = programFilters.filter(([, , match]) => match(item)).map(([key]) => key);
    return `<article class="medical-program-player-row" data-rehab-filters="${filters.join(" ")}"
      data-rehab-number="${text(player.number ?? "")}"
      data-medical-select-board-plan="${id}" aria-selected="${plan.id === selectedPlanId}">
      ${renderIdentity(player)}
      <div class="medical-rehab-injury">
        <strong>${text(injury)}</strong>
        ${dates ? `<small>${dates}</small>` : ""}
      </div>
      <div class="medical-rehab-stage">
        <span class="medical-rehab-label">Training</span>
        <strong>${text(getMedicalRtpPhaseOption(plan.rtpPhase).label)}</strong>
        <small>${programTraining(plan)}</small>
      </div>
      <div class="medical-rehab-exercises">
        <span class="medical-rehab-label">Program</span>
        ${count ? `<strong>${count} exercise${count === 1 ? "" : "s"}</strong>`
          : `<button type="button" data-medical-rtp-exercise-open="${id}" aria-label="Add exercises for ${text(player.name)}">Add exercises</button>`}
        ${tracker.counts.hold ? '<b class="is-overdue">On hold</b>' : trackerProgress(tracker)}
        ${missingDose ? `<button type="button" class="is-missing" data-medical-exercise-plan="${id}"
          data-medical-exercise-edit="${text(missingDose.id)}"
          aria-label="Missing dose for ${text(player.name)}: ${text(missingDose.title)}"
          title="Set dose for ${text(missingDose.title)}">Missing dose</button>` : ""}
      </div>
      ${renderReview(plan, review)}
      <button type="button" class="medical-program-row-action" data-medical-open-program-detail="${id}"
        aria-label="Open program for ${text(player.name)}: ${text(injury)}">Open</button>
    </article>`;
  }

  function renderList(starters, boardItems, selectedPlanId, exerciseCount) {
    const active = boardItems.map(item => {
      const exercises = getMedicalBoardExercises(item.plan);
      return { ...item, tracker: getMedicalRtpTrackerSummary(item.plan), exercises, missingDose: exercises.find(exercise => !exerciseDose(exercise)) };
    });
    return `<article class="medical-program-list-panel" aria-label="Player programs" data-medical-program-list-panel ${selectedPlanId ? "hidden" : ""}>
      <div class="medical-program-player-list medical-program-active-list" aria-label="Rehab programs">
        <div class="rehab-list-tools">
          ${active.length === 1 ? "<small>1 active program</small>" : renderRehabFilters(active)}
          <div class="medical-rehab-toolbar">
            <div class="medical-programs-resource-bar">
              <button type="button" data-medical-subtab="rtp-library">RTP Library</button>
              <button type="button" data-medical-rtp-exercise-open title="${text(exerciseCount)} exercises">Browse exercises</button>
              ${starters.length ? '<button type="button" data-rehab-new aria-haspopup="dialog">Create program</button>' : ""}
            </div>
          </div>
        </div>
        ${active.length ? `<div class="medical-rehab-columns" aria-hidden="true">
          <span>Player</span><span>Injury &amp; dates</span><span>Training</span><span>Program</span><span>Next review</span>
        </div>${active.map(item => renderActiveRow(item, selectedPlanId)).join("")}`
          : '<div class="medical-empty-inline">No active programs</div>'}
      </div>
      ${starters.length ? renderPicker(starters) : ""}
    </article>`;
  }

  return { renderList, renderExerciseBankOverlay };
}

const normalize = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function mountProgramFilters(filters, previous) {
  if (!filters) return;
  const noun = filters.closest(".medical-rtp-case-layout") ? "cases" : "programs";
  const search = filters.querySelector("input");
  const filter = filters.querySelector("select");
  const clear = filters.querySelector(":scope > button");
  const status = filters.querySelector("[role=status]");
  const list = filters.closest(".medical-rtp-case-layout, .medical-program-active-list");
  const rows = Array.from(list.querySelectorAll("[data-rehab-filters]"), row => ({
    row, terms: normalize([row.querySelector(".medical-program-player-identity, .medical-case-identity").textContent,
      row.querySelector(".medical-rehab-injury")?.textContent, "#" + row.dataset.rehabNumber].join(" ")),
  }));
  const activeCount = rows.filter(({ row }) => !row.matches("[data-other-plan], [data-attention-only]")).length;
  const onlyAttention = filters.hasAttribute("data-only-attention");
  const attentionCount = list.querySelectorAll('[data-rehab-filters~="attention"]').length;
  const apply = () => {
    const query = normalize(search.value);
    const key = filter?.value;
    let shown = 0;
    for (const { row, terms } of rows) {
      const excluded = key ? !row.dataset.rehabFilters.split(" ").includes(key)
        : row.matches("[data-other-plan], [data-attention-only]");
      row.hidden = excluded || !terms.includes(query);
      if (!row.hidden) shown++;
    }
    clear.hidden = !query && (!key || noun === "cases");
    const attention = key === "attention" || (!key && onlyAttention);
    const other = key === "past" || key === "upcoming-plan";
    const total = attention ? attentionCount : other ? rows.filter(({ row }) => row.dataset.rehabFilters === key).length : activeCount;
    const label = attention ? (total === 1 ? "player" : "players") : noun;
    status.textContent = !shown && !query && !key ? "No active clinical cases today."
      : !shown ? `No matching ${attention ? "players" : noun}` : clear.hidden ? "" : `${shown} of ${total} ${label}`;
  };
  if (previous) {
    search.value = previous.querySelector("input").value;
    const key = previous.querySelector("select")?.value;
    if (filter && Array.from(filter.options).some(option => option.value === key)) filter.value = key;
  }
  apply();
  search.addEventListener("input", apply);
  filter?.addEventListener("change", apply);
  clear.addEventListener("click", () => {
    search.value = "";
    if (filter) filter.value = "";
    apply();
    search.focus();
  });
}

export function mountMedicalProgramPicker(workspace, previousFilters) {
  mountProgramFilters(workspace.querySelector?.(".rehab-filters"), previousFilters);
  const dialog = workspace.querySelector?.(".medical-program-squad-starters");
  if (!dialog) return;
  const input = dialog.querySelector("input");
  const options = Array.from(dialog.querySelectorAll("[data-medical-create-program]"));
  const filter = () => {
    const query = normalize(input.value);
    for (const option of options) option.hidden = !normalize(option.textContent).includes(query);
    dialog.querySelector("[role=status]").hidden = options.some(option => !option.hidden);
  };
  input.addEventListener("input", filter);
  dialog.querySelector("[data-rehab-close]").addEventListener("click", () => dialog.close());
  workspace.querySelector("[data-rehab-new]").addEventListener("click", () => {
    input.value = "";
    filter();
    dialog.showModal();
    dialog.querySelector(".medical-rehab-options").scrollTop = 0;
  });
}
