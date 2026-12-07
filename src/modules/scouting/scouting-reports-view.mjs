const REPORT_VIEWS = new Set(["briefs", "pipeline", "budget"]);
const REPORT_FILTERS = new Set(["all", "sign", "shortlist", "monitor", "reject", "opposition"]);

let activeView = "briefs";
let searchQuery = "";
let reportFilter = "all";
let selectedReportId = "";
let draftTargetId = "";

function normalized(value = "") {
  return String(value || "").trim().toLocaleLowerCase();
}

function getInitials(value = "") {
  return String(value || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toUpperCase() || "SR";
}

function getRecommendationLabel(value = "monitor") {
  return {
    sign: "Sign",
    shortlist: "Shortlist",
    monitor: "Monitor",
    reject: "Pass",
  }[value] || "Monitor";
}

function getRecommendationTone(value = "monitor") {
  return ["sign", "shortlist", "reject"].includes(value) ? value : "monitor";
}

function formatDate(value = "") {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return "No date";
  }
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function getTargetForReport(report = {}, targets = []) {
  return targets.find((target) => target.id === report.targetId) || null;
}

function getTargetRecord(target = null, deps = {}) {
  return target?.recordId ? deps.getRecordById(target.recordId) : null;
}

function getReportIdentity(report = {}, targets = [], deps = {}) {
  const target = getTargetForReport(report, targets);
  const record = getTargetRecord(target, deps);
  const playerName = record ? deps.getRecordName(record) : target?.name || (report.type === "opposition" ? "Opposition" : "Unlinked player");
  const club = record ? deps.getRecordTeam(record) : target?.club || "";
  const position = record ? deps.getRecordPosition(record) : target?.position || "";
  return { club, playerName, position, record, target };
}

function parseReportSummary(summary = "") {
  const sections = {};
  const fallback = [];
  String(summary || "")
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((part) => {
      const match = part.match(/^(Assessment|Strengths|Risks \/ questions|Next step):\s*([\s\S]*)$/i);
      if (!match) {
        fallback.push(part);
        return;
      }
      const key = match[1].toLowerCase().startsWith("risk") ? "risks" : match[1].toLowerCase().replace(/\s+/g, "");
      sections[key] = match[2].trim();
    });
  if (!sections.assessment && fallback.length) {
    sections.assessment = fallback.join("\n\n");
  }
  return sections;
}

function getReportSections(report = {}) {
  const legacy = parseReportSummary(report.summary);
  return {
    assessment: report.assessment || legacy.assessment || report.summary || "",
    strengths: report.strengths || legacy.strengths || "",
    risks: report.risks || legacy.risks || "",
    nextstep: report.nextStep || legacy.nextstep || "",
  };
}

function reportMatchesFilter(report = {}) {
  if (reportFilter === "all") return true;
  if (reportFilter === "opposition") return report.type === "opposition";
  return report.type !== "opposition" && report.recommendation === reportFilter;
}

function getFilteredReports(reports = [], targets = [], deps = {}) {
  const query = normalized(searchQuery);
  return reports.filter((report) => {
    if (!reportMatchesFilter(report)) return false;
    if (!query) return true;
    const identity = getReportIdentity(report, targets, deps);
    return normalized([
      report.title,
      report.summary,
      report.scoutType,
      report.recommendation,
      identity.playerName,
      identity.club,
      identity.position,
    ].join(" ")).includes(query);
  });
}

function getOpenTargets(targets = []) {
  return targets.filter((target) => !["signed", "rejected", "archived"].includes(target.status));
}

function renderModeButton(view, label, count, escapeHtml) {
  const active = activeView === view;
  return `
    <button type="button" role="tab" class="scouting-reports-mode${active ? " is-active" : ""}" data-scouting-reports-view="${escapeHtml(view)}" aria-selected="${active}">
      <span>${escapeHtml(label)}</span>${Number.isFinite(count) ? `<small>${count}</small>` : ""}
    </button>
  `;
}

function renderReportRow(report, identity, escapeHtml) {
  const active = report.id === selectedReportId;
  const context = [identity.position, identity.club].filter(Boolean).join(" · ");
  return `
    <button type="button" class="scouting-report-index-row${active ? " is-active" : ""}" data-select-scouting-report="${escapeHtml(report.id)}" aria-pressed="${active}">
      <span class="scouting-report-index-avatar" aria-hidden="true">${escapeHtml(getInitials(identity.playerName))}</span>
      <span class="scouting-report-index-copy">
        <strong>${escapeHtml(identity.playerName)}</strong>
        <small>${escapeHtml(report.title || context || "Scouting report")}</small>
      </span>
      <span class="scouting-report-index-meta">
        <em class="is-${getRecommendationTone(report.recommendation)}">${escapeHtml(getRecommendationLabel(report.recommendation))}</em>
        <small>${escapeHtml(formatDate(report.createdAt))}</small>
      </span>
    </button>
  `;
}

function renderDecisionQueue(queue = [], deps = {}) {
  const { escapeHtml } = deps;
  if (!queue.length) return "";
  return `
    <section class="scouting-report-queue" aria-labelledby="scouting-report-queue-title">
      <header><strong id="scouting-report-queue-title">Needs a brief</strong><span>${queue.length}</span></header>
      ${queue.slice(0, 6).map((target) => {
        const record = getTargetRecord(target, deps);
        const name = record ? deps.getRecordName(record) : target.name || "Recruitment target";
        const context = [target.position, target.club].filter(Boolean).join(" · ");
        return `
          <div class="scouting-report-queue-row">
            <span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(context || target.status || "Pipeline")}</small></span>
            ${record ? `<button type="button" data-open-scouting-report-builder data-report-target-id="${escapeHtml(target.id)}">Create brief</button>` : ""}
          </div>
        `;
      }).join("")}
    </section>
  `;
}

function renderReportEmpty(queue = [], deps = {}) {
  const { escapeHtml } = deps;
  const nextTarget = queue[0] || null;
  const record = getTargetRecord(nextTarget, deps);
  return `
    <div class="scouting-report-empty-detail">
      <span class="scouting-report-empty-mark" aria-hidden="true">✓</span>
      <h3>${queue.length ? "Turn the next target into a decision" : "Build your first decision brief"}</h3>
      <p>${queue.length ? "Capture role fit, evidence, risk and the next recruitment action in one place." : "Start from a player profile or create a structured report here."}</p>
      <div>
        <button type="button" class="scouting-primary-button" data-open-scouting-report-builder${nextTarget ? ` data-report-target-id="${escapeHtml(nextTarget.id)}"` : ""}>New report</button>
        ${record ? `<button type="button" class="scouting-secondary-button" data-open-scouting-record="${escapeHtml(nextTarget.recordId)}">Open player</button>` : `<button type="button" class="scouting-secondary-button" data-scouting-reports-open-tab="database">Open database</button>`}
      </div>
    </div>
  `;
}

function renderScore(label, value, escapeHtml) {
  const score = Math.max(1, Math.min(5, Number(value) || 3));
  return `
    <div class="scouting-report-grade">
      <span>${escapeHtml(label)}</span>
      <strong>${score}<small>/5</small></strong>
      <i aria-hidden="true"><b style="width:${score * 20}%"></b></i>
    </div>
  `;
}

function renderEvidence(report, identity, sections, market, escapeHtml) {
  const marketKnown = Boolean(market && [market.contractStatus, market.contractEnd, market.agent, market.estimatedFee, market.salaryRange, market.dealProbability].some(Boolean));
  const checks = [
    ["Player linked", Boolean(identity.target)],
    ["Source recorded", Boolean(report.scoutType && normalized(report.scoutType) !== "auto draft")],
    ["Market checked", marketKnown],
    ["Next action", Boolean(sections.nextstep || identity.target?.nextAction)],
  ];
  return `
    <section class="scouting-report-evidence" aria-label="Decision evidence">
      <header><strong>Evidence coverage</strong><span>${checks.filter(([, ready]) => ready).length}/${checks.length} complete</span></header>
      <div>${checks.map(([label, ready]) => `<span class="${ready ? "is-ready" : ""}"><i aria-hidden="true">${ready ? "✓" : ""}</i>${escapeHtml(label)}</span>`).join("")}</div>
    </section>
  `;
}

function renderReportDetail(report, targets, deps) {
  const { escapeHtml } = deps;
  const identity = getReportIdentity(report, targets, deps);
  const sections = getReportSections(report);
  const market = identity.target?.recordId ? deps.getMarketInfo(identity.target.recordId) : null;
  const context = [identity.position, identity.club].filter(Boolean).join(" · ");
  return `
    <article class="scouting-report-inspector" aria-labelledby="scouting-report-detail-title">
      <header class="scouting-report-detail-head">
        <div class="scouting-report-detail-identity">
          <span class="scouting-report-detail-avatar" aria-hidden="true">${escapeHtml(getInitials(identity.playerName))}</span>
          <span><small>${escapeHtml(context || (report.type === "opposition" ? "Opposition report" : "Recruitment report"))}</small><h3 id="scouting-report-detail-title">${escapeHtml(identity.playerName)}</h3></span>
        </div>
        <div class="scouting-report-detail-actions">
          <span class="scouting-report-decision is-${getRecommendationTone(report.recommendation)}">${escapeHtml(getRecommendationLabel(report.recommendation))}</span>
          ${identity.target?.recordId ? `<button type="button" class="scouting-secondary-button" data-open-scouting-record="${escapeHtml(identity.target.recordId)}">Open player</button>` : ""}
        </div>
      </header>

      <div class="scouting-report-titleline">
        <div><p class="placeholder-tag">Decision brief</p><h4>${escapeHtml(report.title || "Scouting report")}</h4></div>
        <span>${escapeHtml(report.scoutType || "Source not set")} · ${escapeHtml(formatDate(report.createdAt))}</span>
      </div>

      <section class="scouting-report-grades" aria-label="Scouting grades">
        ${renderScore("Confidence", report.confidence, escapeHtml)}
        ${renderScore("Technical", report.technical, escapeHtml)}
        ${renderScore("Tactical", report.tactical, escapeHtml)}
        ${renderScore("Physical", report.physical, escapeHtml)}
        ${renderScore("Mental", report.psychological, escapeHtml)}
      </section>

      ${renderEvidence(report, identity, sections, market, escapeHtml)}

      <div class="scouting-report-narrative">
        <section><span>Assessment</span><p>${escapeHtml(sections.assessment || report.summary || "No assessment recorded.")}</p></section>
        <section><span>Strengths</span><p>${escapeHtml(sections.strengths || "Not recorded")}</p></section>
        <section><span>Risks / questions</span><p>${escapeHtml(sections.risks || "Not recorded")}</p></section>
        <section class="is-next"><span>Next action</span><p>${escapeHtml(sections.nextstep || identity.target?.nextAction || "Not assigned")}</p></section>
      </div>

      <footer class="scouting-report-detail-footer">
        <span>${escapeHtml(identity.target ? `${identity.target.status || "Pipeline"} · ${identity.target.priority || "Normal"} priority` : "Not linked to pipeline")}</span>
        <div>
          ${identity.target?.recordId ? `<button type="button" class="scouting-secondary-button" data-print-scouting-profile-report="${escapeHtml(identity.target.recordId)}">Print brief</button>` : ""}
          ${deps.canEdit() ? `<button type="button" class="scouting-report-delete" data-delete-scouting-report="${escapeHtml(report.id)}">Delete</button>` : ""}
        </div>
      </footer>
    </article>
  `;
}

function renderBriefsView(state, reports, targets, deps) {
  const { escapeHtml } = deps;
  const filteredReports = getFilteredReports(reports, targets, deps);
  if (!filteredReports.some((report) => report.id === selectedReportId)) {
    selectedReportId = filteredReports[0]?.id || "";
  }
  const selectedReport = filteredReports.find((report) => report.id === selectedReportId) || null;
  const reportTargetIds = new Set(reports.map((report) => report.targetId).filter(Boolean));
  const queue = getOpenTargets(targets).filter((target) => !reportTargetIds.has(target.id));
  return `
    <div class="scouting-reports-split">
      <aside class="scouting-report-index" aria-label="Saved decision briefs">
        <div class="scouting-report-searchbar">
          <label><span class="scouting-sr-only">Search reports</span><input type="search" value="${escapeHtml(searchQuery)}" placeholder="Search reports or players" autocomplete="off" data-scouting-reports-search /></label>
          <select data-scouting-reports-filter aria-label="Filter reports">
            <option value="all"${reportFilter === "all" ? " selected" : ""}>All decisions</option>
            <option value="sign"${reportFilter === "sign" ? " selected" : ""}>Sign</option>
            <option value="shortlist"${reportFilter === "shortlist" ? " selected" : ""}>Shortlist</option>
            <option value="monitor"${reportFilter === "monitor" ? " selected" : ""}>Monitor</option>
            <option value="reject"${reportFilter === "reject" ? " selected" : ""}>Pass</option>
            <option value="opposition"${reportFilter === "opposition" ? " selected" : ""}>Opposition</option>
          </select>
        </div>
        <div class="scouting-report-index-summary" role="status"><strong>${filteredReports.length}</strong><span>${filteredReports.length === 1 ? "brief" : "briefs"}</span></div>
        <div class="scouting-report-index-list">
          ${filteredReports.map((report) => renderReportRow(report, getReportIdentity(report, targets, deps), escapeHtml)).join("") || `<div class="scouting-report-index-empty"><strong>${reports.length ? "No matching reports" : "No saved reports"}</strong><span>${reports.length ? "Adjust search or filter" : "Decision briefs will appear here"}</span></div>`}
        </div>
        ${renderDecisionQueue(queue, deps)}
      </aside>
      ${selectedReport ? renderReportDetail(selectedReport, targets, deps) : `<section class="scouting-report-inspector is-empty">${renderReportEmpty(queue, deps)}</section>`}
    </div>
    ${deps.renderReportBuilderOverlay(draftTargetId)}
  `;
}

export function renderScoutingReportsDecisionWorkspace(deps = {}, state = deps.ensureState()) {
  const reports = deps.getReports(state);
  const targets = deps.getTargets(state);
  const openTargets = getOpenTargets(targets);
  const reportTargetIds = new Set(reports.map((report) => report.targetId).filter(Boolean));
  const needsBrief = openTargets.filter((target) => !reportTargetIds.has(target.id)).length;
  const ready = reports.filter((report) => ["sign", "shortlist"].includes(report.recommendation) && Number(report.confidence) >= 4).length;
  const { escapeHtml } = deps;
  return `
    <section class="scouting-reports-command" aria-labelledby="scouting-reports-command-title">
      <header class="scouting-reports-commandbar">
        <div><p class="placeholder-tag">Recruitment workspace</p><h2 id="scouting-reports-command-title">Decisions</h2></div>
        <div class="scouting-reports-modes" role="tablist" aria-label="Reports workspace view">
          ${renderModeButton("briefs", "Briefs", reports.length, escapeHtml)}
          ${renderModeButton("pipeline", "Pipeline", openTargets.length, escapeHtml)}
          ${renderModeButton("budget", "Budget", undefined, escapeHtml)}
        </div>
        <div class="scouting-reports-toolbar">
          <button type="button" class="scouting-secondary-button" data-open-scouting-role-models>Manage role models</button>
          ${deps.canEdit() ? `<button type="button" class="scouting-primary-button" data-open-scouting-report-builder>New report</button>` : ""}
        </div>
      </header>

      <dl class="scouting-reports-pulse" aria-label="Recruitment decision overview">
        <div><dt>Needs brief</dt><dd>${needsBrief}</dd></div>
        <div><dt>Ready to decide</dt><dd>${ready}</dd></div>
        <div><dt>Active pipeline</dt><dd>${openTargets.length}</dd></div>
      </dl>

      <div class="scouting-reports-view" data-scouting-reports-active-view="${escapeHtml(activeView)}">
        ${activeView === "pipeline" ? deps.renderTargetsPanel() : activeView === "budget" ? deps.renderBudgetBoard(state) : renderBriefsView(state, reports, targets, deps)}
      </div>
    </section>
  `;
}

export function setScoutingReportsView(value = "briefs") {
  activeView = REPORT_VIEWS.has(value) ? value : "briefs";
}

export function setScoutingReportsSearchQuery(value = "") {
  searchQuery = String(value || "").slice(0, 120);
}

export function setScoutingReportsFilter(value = "all") {
  reportFilter = REPORT_FILTERS.has(value) ? value : "all";
}

export function selectScoutingReport(reportId = "") {
  selectedReportId = String(reportId || "").slice(0, 120);
}

export function setScoutingReportDraftTarget(targetId = "") {
  draftTargetId = String(targetId || "").slice(0, 120);
}

export function clearSelectedScoutingReport(reportId = "") {
  if (!reportId || selectedReportId === reportId) selectedReportId = "";
}

export function resetScoutingReportsViewState() {
  activeView = "briefs";
  searchQuery = "";
  reportFilter = "all";
  selectedReportId = "";
  draftTargetId = "";
}
