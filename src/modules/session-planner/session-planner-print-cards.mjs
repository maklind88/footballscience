import { isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";

export function createSessionPlannerPrintCards({
  escapeHtml, getMedicalAvailability, getPeriodizationDay, getPrintBlockLabel, getPrintBlockNumber,
  getSessionPlannerPrintBlocks, getSessionPlannerPrintFieldValue, getSessionPlannerPrintMultiValue,
}) {
  function renderSessionPlannerPrintMetaItem(label, value) {
    return `
    <span>
      <small>${escapeHtml(label)}</small>
      <strong>${escapeHtml(getSessionPlannerPrintFieldValue(value))}</strong>
    </span>
  `;
  }
  function renderSessionPlannerPrintPeriodizationCard(dateValue) {
    const day = getPeriodizationDay(dateValue);
    const matchPhases = getSessionPlannerPrintMultiValue(day.matchPhases, "");
    const subPhases = getSessionPlannerPrintMultiValue(day.subPhases, "");
    const principles = getSessionPlannerPrintMultiValue(day.teamPrinciples, "");
    const mainFocus = getSessionPlannerPrintFieldValue(day.mainFocus, "");
    const phaseLine = subPhases
      ? `${matchPhases || "Phase not set"} (${subPhases})`
      : matchPhases || "";
    return `
    <section class="session-print-card session-print-day-context-card">
      <dl class="session-print-compact-list session-print-day-context-list">
        <div><dt>Phases & subphases</dt><dd>${escapeHtml(phaseLine || "-")}</dd></div>
        <div><dt>Principles</dt><dd>${escapeHtml(principles || "-")}</dd></div>
        <div><dt>Main focus</dt><dd>${escapeHtml(mainFocus || "-")}</dd></div>
      </dl>
    </section>
  `;
  }
  function renderSessionPlannerPrintMedicalCard(dateValue) {
    const availability = getMedicalAvailability(dateValue);
    const buckets = [0, 10, 25, 50, 75, 100].map((participation) => ({
      participation,
      count: availability.all.filter((item) => item.record && item.participation === participation).length,
    }));
    return `
    <section class="session-print-card session-print-medical-card session-print-medical-compact-card">
      <header>
        <span>Medical availability</span>
        <strong>${availability.available.length} full / ${availability.limited.length} limited</strong>
      </header>
      <div class="session-print-medical-buckets">
        ${buckets
            .map((bucket) => `
<span class="session-print-medical-bucket is-availability-${bucket.participation}">
<strong>${bucket.participation}%</strong>
<small>${bucket.count}</small>
</span>
`)
            .join("")}
      </div>
      ${availability.unconfirmed.length > 0 ? `<small>${availability.unconfirmed.length} not set</small>` : ""}
    </section>
  `;
  }
  function renderSessionPlannerPrintMaterialCard(blocks) {
    const materialItems = blocks
      .map((block, index) => ({
        title: block.title || getPrintBlockLabel(block, getPrintBlockNumber(blocks, index)),
        material: getSessionPlannerPrintFieldValue(block.material, ""),
      }))
      .filter((item) => item.material);
    return `
    <section class="session-print-card session-print-material-card">
      <header>
        <span>Setup</span>
        <strong>Measure & material</strong>
      </header>
      <ul>
        ${
            materialItems.length
              ? materialItems
                  .map((item) => `<li><strong>${escapeHtml(item.title)}</strong> ${escapeHtml(item.material)}</li>`)
                  .join("")
              : "<li>No material added.</li>"
          }
      </ul>
    </section>
  `;
  }
  function renderSessionPlannerPrintBlockFlow(session) {
    const blocks = getSessionPlannerPrintBlocks(session);
    if (!blocks.length) {
      return `<p class="session-print-empty">No blocks planned for this session.</p>`;
    }
    return `
    <section class="session-print-flow">
      ${blocks
          .map((block, index) => `
<article>
<div class="session-print-flow-time">
<span>${escapeHtml(getPrintBlockLabel(block, getPrintBlockNumber(blocks, index), "B"))}</span>
<strong>${Number(block.minutes) || "-"}'</strong>
</div>
<div>
<strong>${escapeHtml(block.title || "Untitled block")}</strong>
${isSessionPlannerWarmUpBlock(block) ? "" : `<span>${escapeHtml(getSessionPlannerPrintMultiValue(block.phase))} / ${escapeHtml(getSessionPlannerPrintMultiValue(block.subPhase))}</span>`}
<p>${escapeHtml(getSessionPlannerPrintFieldValue(block.focus, ""))}</p>
</div>
</article>
`)
          .join("")}
    </section>
  `;
  }

  return {
    renderSessionPlannerPrintBlockFlow, renderSessionPlannerPrintMaterialCard,
    renderSessionPlannerPrintMedicalCard, renderSessionPlannerPrintMetaItem,
    renderSessionPlannerPrintPeriodizationCard,
  };
}
