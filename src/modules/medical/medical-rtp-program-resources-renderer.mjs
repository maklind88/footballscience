const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

export function dateLabel(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? dateFormat.format(time) : "";
}

export function createMedicalRtpProgramResourcesRenderer({
  escapeHtml: text, renderMedicalPlayerAvatar, getMedicalRtpPhaseOption, getMedicalBoardExercises, getParticipationTone,
}) {
  const renderExerciseBankOverlay = () => `
<div class="medical-rtp-exercise-overlay" data-medical-rtp-exercise-overlay hidden aria-hidden="true">
<section class="medical-rtp-exercise-overlay-panel" role="dialog" aria-modal="true" aria-labelledby="medical-rtp-exercise-bank-title" tabindex="-1">
<header class="medical-rtp-exercise-overlay-header">
<div>
<strong id="medical-rtp-exercise-bank-title">RTP Exercise Bank</strong>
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
    return `<dialog class="medical-program-squad-starters" aria-labelledby="medical-rehab-pick-heading">
      <header>
        <h3 id="medical-rehab-pick-heading">Choose a player</h3>
        <button type="button" data-rehab-close aria-label="Close player list"><span class="medical-close-symbol" aria-hidden="true"></span></button>
      </header>
      <label class="medical-rehab-search"><input type="search" placeholder="Name, # or position" aria-label="Find a player" autofocus></label>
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
    const overdue = review?.key === "overdue";
    const label = overdue ? "Overdue" : review?.key === "due" && review.daysUntil === 0 ? "Today" : "";
    return `<div class="medical-rehab-review">
      <span class="medical-rehab-label">Next review</span>
      ${date ? `<strong>${date}</strong>` : "<small>Not scheduled</small>"}
      ${date && label ? `<small class="${overdue ? "is-overdue" : "is-today"}">${label}</small>` : ""}
    </div>`;
  }

  function renderActiveRow({ player, plan, tracker, signal }, review, selectedPlanId) {
    const participation = Number(plan.participation ?? signal.record?.participation ?? 100);
    const count = getMedicalBoardExercises(plan).length;
    const dates = [dateLabel(plan.startDate), dateLabel(plan.endDate)].filter(Boolean).join(" &ndash; ");
    const hold = tracker.counts.hold > 0;
    const id = text(plan.id);
    const injury = plan.injuryType || signal.primaryDriver || signal.primaryActionDriver || "Medical plan";
    return `<article class="medical-program-player-row medical-program-player-row-${getParticipationTone(participation)}"
      data-medical-select-board-plan="${id}" aria-selected="${plan.id === selectedPlanId}">
      ${renderIdentity(player)}
      <div class="medical-rehab-injury">
        <strong>${text(injury)}</strong>
        ${plan.bodyArea ? `<small>${text(plan.bodyArea)}</small>` : ""}
        ${dates ? `<small>${dates}</small>` : ""}
      </div>
      <div class="medical-rehab-stage">
        <span class="medical-rehab-label">Training</span>
        <strong>${text(getMedicalRtpPhaseOption(plan.rtpPhase).label)}</strong>
        <small>${Number.isFinite(participation) ? participation + "% recommended" : "Not set"}</small>
      </div>
      <div class="medical-rehab-exercises">
        ${count ? `<strong>${count} exercise${count === 1 ? "" : "s"}</strong>`
          : `<button type="button" data-medical-rtp-exercise-open="${id}" aria-label="Add exercises for ${text(player.name)}">Add exercises</button>`}
        ${hold ? '<small class="is-overdue">On hold</small>' : tracker.total
          ? `<small>${tracker.counts.passed}/${tracker.total} ${tracker.total === 1 ? "step" : "steps"} passed</small>` : ""}
      </div>
      ${renderReview(plan, review)}
      <button type="button" class="medical-program-row-action" data-medical-open-program-detail="${id}"
        aria-label="Open program for ${text(player.name)}: ${text(injury)}">Open</button>
    </article>`;
  }

  function renderList(items, boardItems, selectedPlanId, exerciseCount) {
    const active = items.filter(item => item.plan);
    const starters = items.filter(item => !item.plan);
    const reviews = new Map(boardItems.map(item => [item.plan.id, item.review]));
    return `<article class="medical-program-list-panel" data-medical-program-list-panel ${selectedPlanId ? "hidden" : ""}>
      <header class="medical-rehab-toolbar">
        <h2>Player programs</h2>
        <small>${active.length} active</small>
        <div class="medical-programs-resource-bar">
          <button type="button" data-medical-subtab="rtp-library">RTP Library</button>
          <button type="button" data-medical-rtp-exercise-open title="${text(exerciseCount)} exercises">Browse exercises</button>
          ${starters.length ? '<button type="button" data-rehab-new aria-haspopup="dialog">Create program</button>' : ""}
        </div>
      </header>
      <div class="medical-program-player-list medical-program-active-list" aria-label="Rehab programs">
        ${active.length ? `<div class="medical-rehab-columns" aria-hidden="true">
          <span>Player</span><span>Injury &amp; dates</span><span>Training</span><span>Program</span><span>Next review</span>
        </div>${active.map(item => renderActiveRow(item, reviews.get(item.plan.id), selectedPlanId)).join("")}`
          : '<div class="medical-empty-inline">No active programs</div>'}
      </div>
      ${starters.length ? renderPicker(starters) : ""}
    </article>`;
  }

  return { renderList, renderExerciseBankOverlay };
}

export function mountMedicalProgramPicker(workspace) {
  const dialog = workspace.querySelector?.(".medical-program-squad-starters");
  if (!dialog) return;
  const input = dialog.querySelector("input");
  const options = Array.from(dialog.querySelectorAll("[data-medical-create-program]"));
  const normalize = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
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
