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
    const items = [
      ["Phases", phaseLine], ["Principles", principles], ["Main focus", mainFocus],
    ].filter(([, value]) => value);
    return items.length ? `<div class="sheet-overview" data-sheet-fit>${items.map(([label, value]) =>
      `<span><b>${label}</b> ${escapeHtml(value)}</span>`).join(" ")}</div>` : "";
  }
  function renderSessionPlannerPrintMedicalCard(dateValue) {
    const availability = getMedicalAvailability(dateValue);
    const counts = [0, 10, 25, 50, 75, 100].map(value => ({
      value, count: availability.all.filter(item => item.record && item.participation === value).length,
    })).filter(({count}) => count > 0);
    return `<div class="sheet-medical"><strong>Medical availability</strong>
      <span>${availability.available.length} full · ${availability.limited.length} limited · ${availability.unconfirmed.length} not set</span>
      ${counts.map(({value, count}) => `<b>${value}% <span>${count}</span></b>`).join("")}
    </div>`;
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
  function renderSessionPlannerPrintBlockFlow(session, start = 0, end = Infinity) {
    const blocks = getSessionPlannerPrintBlocks(session);
    if (!blocks.length) return "";
    let elapsed = 0;
    const steps = blocks.map((block, index) => {
      const from = elapsed;
      elapsed += Number(block.minutes) || 0;
      const label = getPrintBlockLabel(block, getPrintBlockNumber(blocks, index));
      const title = isSessionPlannerWarmUpBlock(block) ? "Warm Up" : block.title || label;
      return `<div class="${index >= start && index < end ? "is-current" : ""}">
        <b data-sheet-fit>${escapeHtml(title)}</b><span>${from}′</span></div>`;
    });
    return `<div class="sheet-flow session-print-flow-card" aria-label="Block flow"
      style="--steps:${Math.min(steps.length, 7)}">${steps.join("")}</div>`;
  }

  return {
    renderSessionPlannerPrintBlockFlow, renderSessionPlannerPrintMaterialCard,
    renderSessionPlannerPrintMedicalCard, renderSessionPlannerPrintMetaItem,
    renderSessionPlannerPrintPeriodizationCard,
  };
}
