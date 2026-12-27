import { listIcon } from "./scouting-list-icons.mjs";
import { grades } from "./scouting-report-library.mjs";
import { normalizeScoutingText } from "./scouting-text-helpers.mjs";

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

export function openReportDialog(root, { targets, recommendations, escapeHtml: esc }, seed = {}) {
  if (!root || root.querySelector("[data-scouting-report-builder-overlay]")) return;
  const title = normalizeScoutingText(seed.title);
  const selected = targets.find((item) => seed.recordId && item.recordId === seed.recordId);
  const dialog = root.ownerDocument.createElement("dialog");
  dialog.className = "scouting-report-builder-card is-overlay";
  dialog.dataset.scoutingReportBuilderOverlay = "";
  dialog.setAttribute("aria-label", "Create scout report");
  dialog.innerHTML = `<form data-scouting-report-form>
    <header>
      <h2>New report</h2>
      <button type="button" class="scouting-report-builder-close" data-close-scouting-report-builder aria-label="Close report builder" title="Close report builder">${listIcon("x")}</button>
    </header>
    <div class="scouting-report-fields">
      <label>Report title<input type="text" name="title" maxlength="160" value="${esc(title)}" required autofocus /></label>
      <div class="scouting-report-pair">
        <label>Report type<select name="type">
          <option value="player">Player</option><option value="opposition">Opposition</option>
        </select></label>
        ${targets.length ? `<label>Pipeline target<select name="targetId">
          <option value="">Not linked</option>
          ${targets.map((target) => `<option value="${esc(target.id)}" ${selected === target ? "selected" : ""}>${esc([target.name, target.club].filter(Boolean).join(" / "))}</option>`).join("")}
        </select></label>` : ""}
        <label>Recommendation<select name="recommendation">
          ${recommendations.map(({ value, label }) => `<option value="${esc(value)}">${esc(label)}</option>`).join("")}
        </select></label>
        <label>Source<input type="text" name="scoutType" maxlength="80" placeholder="Video/live" /></label>
      </div>
      <label>Assessment<textarea name="summary" rows="4"></textarea></label>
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
            <select name="${key}">${[1,2,3,4,5].map((n) => `<option value="${n}" ${n === 3 ? "selected" : ""}>${n}/5</option>`).join("")}</select>
          </label>`).join("")}
        </div>
      </details>
    </div>
    <footer>
      <output aria-label="Notes length"></output>
      <button type="submit" class="scouting-primary-button">Save report</button>
    </footer>
  </form>`;
  const form = dialog.querySelector("form");
  form.addEventListener("input", () => updateForm(form));
  form.addEventListener("change", () => updateForm(form));
  updateForm(form);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  root.append(dialog);
  dialog.showModal();
  if (title) form.elements.title.select();
}
