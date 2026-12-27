import { listIcon } from "./scouting-list-icons.mjs";
import { renderComparisonEvidence } from "./scouting-comparison-evidence.mjs";
import { attachReportSession } from "./scouting-report-session.mjs";
import { grades } from "./scouting-report-library.mjs";
import { normalizeScoutingText } from "./scouting-text-helpers.mjs";

const comparisons = new WeakMap();

export function reportFormComparison(form) {
  return comparisons.get(form);
}

const notes = [
  ["summary", "Assessment"], ["strengths", "Strengths"], ["risks", "Risks / questions"], ["nextStep", "Next step"],
];

function buildSummary(form) {
  return notes.map(([key, label]) => {
    const value = form.elements.namedItem(key).value.trim();
    return value ? label + ": " + value : "";
  }).filter(Boolean).join(" ").replace(/\s+/g, " ");
}

function updateForm(form) {
  const opposition = form.elements.type.value === "opposition";
  const target = form.elements.targetId;
  if (target) {
    target.disabled = opposition;
    target.closest("label").hidden = opposition;
  }
  const length = buildSummary(form).length;
  const count = form.querySelector("output");
  count.textContent = length > 1200 ? `Shorten notes by ${length - 1200} characters` : `${length} / 1200`;
  form.querySelector('[type="submit"]').disabled = length > 1200;
  form.elements.title.setCustomValidity(form.elements.title.value.trim() ? "" : "Enter a report title.");
}

export function reportFormSummary(form) {
  updateForm(form);
  if (!form.reportValidity() || form.querySelector('[type="submit"]').disabled) return null;
  return buildSummary(form);
}

export function openReportDialog(root, { targets, recommendations, escapeHtml: esc, owner, scope }, seed = {}) {
  if (!root || root.querySelector("[data-scouting-report-builder-overlay]")) return;
  const title = normalizeScoutingText(seed.title, 160);
  const selected = targets.find((item) => seed.recordId && item.recordId === seed.recordId);
  const dialog = root.ownerDocument.createElement("dialog");
  dialog.className = "scouting-report-builder-card is-overlay";
  dialog.dataset.scoutingReportBuilderOverlay = "";
  dialog.setAttribute("aria-label", "Create scout report");
  dialog.innerHTML = `<form data-scouting-report-form>
    <input type="hidden" name="recordId" value="${esc(seed.recordId || "")}" />
    <input type="hidden" name="revisionOf" value="${esc(seed.revisionOf || "")}" />
    <header>
      <h2>${seed.revisionOf ? "New revision" : "New report"}</h2>
      <button type="button" class="scouting-report-builder-close" data-close-scouting-report-builder aria-label="Close report builder" title="Close report builder">${listIcon("x")}</button>
    </header>
    <div class="scouting-report-fields">
      <div data-resumed-report hidden>Draft resumed <button type="button" class="scouting-flow-link">Start over</button></div>
      <label>Report title<input type="text" name="title" maxlength="160" value="${esc(title)}" required autofocus /></label>
      <div class="scouting-report-pair">
        <label>Report type<select name="type" ${seed.comparison ? "disabled" : ""}>
          <option value="player">Player</option><option value="opposition">Opposition</option>
        </select></label>
        ${targets.length && !seed.comparison ? `<label>Pipeline target<select name="targetId">
          <option value="">Not linked</option>
          ${targets.filter((target) => !seed.recordId || target === selected).map((target) => `<option value="${esc(target.id)}" ${selected === target ? "selected" : ""}>${esc([target.name, target.club].filter(Boolean).join(" / "))}</option>`).join("")}
        </select></label>` : ""}
        <label>Recommendation<select name="recommendation">
          ${recommendations.map(({ value, label }) => `<option value="${esc(value)}" ${value === "pending" ? "selected" : ""}>${esc(label)}</option>`).join("")}
        </select></label>
        <label>Source<input type="text" name="scoutType" maxlength="80" placeholder="Video/live" /></label>
      </div>
      ${renderComparisonEvidence(seed.comparison, esc)}
      <label>Assessment<textarea name="summary" rows="4">${esc(seed.summary || "")}</textarea></label>
      <label>Next step<textarea name="nextStep" rows="2"></textarea></label>
      <details>
        <summary>${listIcon("chevron-right")}Strengths and risks</summary>
        <div class="scouting-report-pair">
          <label>Strengths<textarea name="strengths" rows="3"></textarea></label>
          <label>Risks / questions<textarea name="risks" rows="3"></textarea></label>
        </div>
      </details>
      <details>
        <summary>${listIcon("chevron-right")}Grades and confidence</summary>
        <div class="scouting-report-grades">
          ${[...grades, ["confidence", "Confidence"]].map(([key, label]) => `<label>${label}
            <select name="${key}"><option value="">Ungraded</option>${[1,2,3,4,5].map((n) => `<option value="${n}">${n}/5</option>`).join("")}</select>
          </label>`).join("")}
        </div>
      </details>
    </div>
    <footer>
      <output aria-label="Notes length"></output>
      <button type="submit" class="scouting-primary-button">${seed.revisionOf ? "Save revision" : "Save report"}</button>
    </footer>
  </form>`;
  const form = dialog.querySelector("form");
  if (seed.comparison) {
    comparisons.set(form, seed.comparison);
    form.elements.scoutType.value = "Player comparison";
  }
  if (seed.revisionOf) {
    for (const field of form.elements) {
      if (field.name && Object.hasOwn(seed, field.name)) field.value = seed[field.name] ?? "";
    }
  }
  attachReportSession(form, owner, scope, seed);
  form.addEventListener("input", () => updateForm(form));
  form.addEventListener("change", () => updateForm(form));
  updateForm(form);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  root.append(dialog);
  dialog.showModal();
  if (title) form.elements.title.select();
}
