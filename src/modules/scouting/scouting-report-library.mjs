import { listIcon } from "./scouting-list-icons.mjs";
import { renderComparisonEvidence } from "./scouting-comparison-evidence.mjs";

const reportDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const grades = [["technical", "Technical"], ["tactical", "Tactical"], ["physical", "Physical"], ["psychological", "Mental"]];

function renderNotes(summary, esc) {
  if (!summary) return "";
  return summary.split(/\s+(?=(?:Strengths|Risks \/ questions|Next step): )/).map((part) => {
    const section = part.match(/^(Assessment|Strengths|Risks \/ questions|Next step): (.+)$/);
    return section ? `<p><b>${section[1]}</b>${esc(section[2])}</p>` : `<p>${esc(part)}</p>`;
  }).join("");
}

function reportRow(report, target, deps, editable) {
  const { escapeHtml: esc } = deps;
  const title = esc(report.title || "Scouting report");
  const date = new Date(report.createdAt);
  const opposition = report.type === "opposition";
  const recordId = report.recordId || target?.recordId;
  const subject = opposition ? "Opposition" : [target?.name === report.title ? "" : target?.name || "Player", target?.club].filter(Boolean).join(" \u00b7 ");
  const recommendation = deps.reportRecommendations.find((item) => item.value === report.recommendation)?.label || "Monitor";
  return `<article class="scouting-target-card">
    <details class="scouting-report-reader" name="scouting-report-reader">
      <summary>
        ${listIcon("chevron-right")}
        <span><strong>${title}</strong><small>${report.comparison ? "Comparison" : esc(subject)}${report.revisionOf ? " &middot; Revision" : ""}</small></span>
        <span class="scouting-report-decision">${esc(recommendation)}</span>
        <time>${Number.isFinite(date.getTime()) ? esc(reportDate.format(date)) : ""}</time>
      </summary>
      <div class="scouting-report-body">
        <small>${esc(report.scoutType)}${report.confidence ? ` &middot; Confidence ${esc(report.confidence)}/5` : ""}</small>
        ${renderNotes(report.summary, esc)}
        ${renderComparisonEvidence(report.comparison, esc)}
        ${report.comparison && editable ? `<button type="button" class="scouting-flow-link" data-reopen-comparison="${esc(report.id)}">Reopen in Compare</button>` : ""}
        <dl>${grades.filter(([key]) => report[key]).map(([key, label]) => `<div><dt>${label}</dt><dd>${esc(report[key])}/5</dd></div>`).join("")}</dl>
        ${recordId && !opposition ? `<button type="button" data-open-scouting-record="${esc(recordId)}">View player</button>` : ""}
        <div class="scouting-report-options">
          ${editable ? `<button type="button" class="scouting-flow-link" data-revise-scouting-report="${esc(report.id)}">New revision</button>` : ""}
          <button type="button" class="scouting-flow-link" data-print-saved-report>Print / PDF</button>
        </div>
      </div>
    </details>
    ${editable ? `<details class="scouting-list-menu" name="scouting-report-menu">
      <summary aria-label="Report actions for ${title}" title="Report actions">${listIcon("ellipsis")}</summary>
      <div><button type="button" data-delete-scouting-report="${esc(report.id)}">Delete report</button></div>
    </details>` : ""}
  </article>`;
}

function startWithPlayers(state, deps, collapsible) {
  const { escapeHtml: esc } = deps;
  const selected = deps.getComparisonLab(state).playerIds.filter(Boolean);
  const targets = state.targets || [];
  if (!selected.length && !targets.length && !state.favoriteRecordIds?.length) return "";
  const seen = new Set();
  const read = deps.createListReader(state);
  const rows = [];
  function add(id, source, target) {
    if (!id || seen.has(id) || rows.length >= 5) return;
    seen.add(id);
    const player = read(id, true);
    const name = player.name === "Saved player" ? target?.name : player.name;
    if (!name) return;
    const info = [player.position || target?.position, player.club || target?.club, player.season].filter(Boolean);
    rows.push(`<button type="button" class="scouting-report-start" data-open-scouting-report-builder="${esc(id)}"
        data-report-name="${esc(name)}" aria-label="Draft report for ${esc(name)}" title="Draft report for ${esc(name)}">
      ${player.avatar}
      <span><strong>${esc(name)}</strong><small>${esc(info.join(" \u00b7 "))}</small></span>
      <small>${source}</small>${listIcon("pen-line")}
    </button>`);
  }
  for (const id of selected) add(id, "Compare", targets.find((t) => t.recordId === id));
  for (const target of targets) {
    if (rows.length >= 5) break;
    if (!["signed", "archived", "rejected"].includes(target.status)) add(target.recordId, "Pipeline", target);
  }
  for (const id of (state.favoriteRecordIds || []).slice(0, 10)) add(id, "Favorites");
  if (!rows.length) return "";
  const tag = collapsible ? "details" : "section";
  return `<${tag} class="scouting-report-starters">
    ${collapsible ? `<summary>${listIcon("chevron-right")}Start with a player</summary>` : "<h3>Start with a player</h3>"}
    ${rows.join("")}
    ${selected.length > 1 && selected.every((id) => read(id, false).name !== "Saved player")
      ? `<button type="button" data-draft-scouting-comparison-report>${listIcon("chart")}Draft comparison report</button>` : ""}
  </${tag}>`;
}

export function renderReportLibrary(state, deps) {
  const reports = deps.getReports(state);
  const editable = deps.canEdit();
  const targets = new Map((state.targets || []).map((target) => [target.id, target]));
  const starters = editable ? startWithPlayers(state, deps, reports.length > 0) : "";
  return `<section class="scouting-reports-list">
    <div class="scouting-reports-list-head">
      <h2>Saved reports${reports.length ? `<small>${reports.length}</small>` : ""}</h2>
      ${reports.length ? `<label>${listIcon("search")}<input type="search" data-scouting-report-search placeholder="Search reports" aria-label="Search saved reports" /></label>` : ""}
      ${editable ? `<button type="button" class="scouting-primary-button" data-open-scouting-report-builder>${listIcon("plus")}Create report</button>` : ""}
    </div>
    <div class="scouting-report-rows">${reports.length ? `
      <p hidden role="status" data-scouting-report-empty>No matching reports</p>
      ${reports.map((report) => reportRow(report, targets.get(report.targetId), deps, editable)).join("")}
      ${starters}
    ` : starters || `<p class="scouting-report-empty">${listIcon("file-text")}No reports yet</p>`}</div>
  </section>`;
}

export function renderRecruitmentTools(state, deps) {
  const covered = deps.shadowSlots.filter((slot) => deps.getShadowSlotRecordIds(slot.id, state).length);
  const targets = state.targets || [];
  const urgent = targets.filter((target) => ["urgent", "high"].includes(target.priority));
  const active = deps.getRoleModels(state).length;
  const row = (icon, label, summary, attributes) => `<button type="button" ${attributes}>
    ${listIcon(icon)}<span><strong>${label}</strong><small>${summary}</small></span>${listIcon("chevron-right")}
  </button>`;
  return `<h3>Recruitment</h3>
    ${row("chart", "Pipeline", `${targets.length} target${targets.length === 1 ? "" : "s"}${urgent.length ? ` &middot; ${urgent.length} high priority` : ""}`, 'data-expand-scouting-reports-panel="targets"')}
    ${row("users", "Shadow XI", `${covered.length} of ${deps.shadowSlots.length} roles covered`, "data-report-shadow")}
    ${row("sliders", "Role models", `${active} active baseline${active === 1 ? "" : "s"}`, 'data-open-scouting-role-models aria-label="Manage role models"')}`;
}

// List membership is not recruitment status. Only the explicit submit creates a target.
export function renderTargetPicker(state, deps) {
  if (!deps.canEdit()) return "";
  const seen = new Set((state.targets || []).map((target) => target.recordId));
  const read = deps.createListReader(state);
  const choices = [];
  for (const source of [{ name: "Favorites", recordIds: state.favoriteRecordIds }, ...(state.lists || [])]) {
    const options = [];
    for (const id of source.recordIds || []) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const player = read(id, false);
      if (!player.name || player.name === "Saved player") continue;
      const label = [player.name, player.club, player.season].filter(Boolean).join(" / ");
      options.push(`<option value="${deps.escapeHtml(id)}">${deps.escapeHtml(label)}</option>`);
    }
    if (options.length) choices.push(`<optgroup label="${deps.escapeHtml(source.name)}">${options.join("")}</optgroup>`);
  }
  return choices.length ? `<form data-report-add-target>
    <select name="recordId" aria-label="Saved players" required>
      <option value="">Saved players</option>${choices.join("")}
    </select>
    <button type="submit" class="scouting-secondary-button">${listIcon("plus")}Add to pipeline</button>
  </form>` : "";
}
