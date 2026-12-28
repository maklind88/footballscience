import { getTeamGoalkeeperRequirements } from "./session-goalkeeper-requirements.mjs";
import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";
import { renderGoalkeeperPrintDocument } from "./session-goalkeeper-print-renderer.mjs";
import { createSessionPlannerPrintCards } from "./session-planner-print-cards.mjs";
import { createSessionPlannerPrintDiagrams } from "./session-planner-print-diagrams.mjs";

function defaultState() {
  return {
    printOverlayOpen: false,
    printPaper: "letter",
    printSections: {},
    selectedDate: "",
  };
}

function defaultPaperOptions() {
  return {
    letter: {
      label: "US Letter",
      detail: "11 x 8.5 in landscape",
      pageSize: "letter landscape",
      width: "11in",
      height: "8.5in",
    },
  };
}

function normalizeArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export function createSessionPlannerPrintRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const getState = typeof options.getState === "function" ? options.getState : defaultState;
  const getPaperOptions = typeof options.getPaperOptions === "function" ? () => normalizeObject(options.getPaperOptions()) : defaultPaperOptions;
  const getSectionOptions = typeof options.getSectionOptions === "function" ? () => normalizeArray(options.getSectionOptions()) : () => [];
  const normalizeMultiValue = typeof options.normalizeMultiValue === "function" ? options.normalizeMultiValue : (value) => normalizeArray(value);
  const getPeriodizationDay = typeof options.getPeriodizationDay === "function" ? options.getPeriodizationDay : () => ({});
  const getMedicalAvailability = typeof options.getMedicalAvailability === "function" ? options.getMedicalAvailability : () => ({ all: [], available: [], limited: [], unconfirmed: [] });
  const getPlayerBoardCustomColor = typeof options.getPlayerBoardCustomColor === "function" ? options.getPlayerBoardCustomColor : () => "";
  const getPlayerBoardTone = typeof options.getPlayerBoardTone === "function" ? options.getPlayerBoardTone : () => "full";
  const getPlayerBoardSummary = typeof options.getPlayerBoardSummary === "function" ? options.getPlayerBoardSummary : () => ({ boardPlayers: [], rule: { valueLabel: "Players" } });
  const getInitialLabelMap = typeof options.getInitialLabelMap === "function" ? options.getInitialLabelMap : () => new Map();
  const getBridgeRoleLabel = options.getBridgeRoleLabel ?? (() => "");
  const getTeamIdentity = options.getTeamIdentity ?? (() => null);
  const getPlayerBoardPosition = typeof options.getPlayerBoardPosition === "function" ? options.getPlayerBoardPosition : () => ({ x: 50, y: 50 });
  const getPlayerBoardTextColor = typeof options.getPlayerBoardTextColor === "function" ? options.getPlayerBoardTextColor : () => "#1d1d1f";
  const getPlayerInitials = typeof options.getPlayerInitials === "function" ? options.getPlayerInitials : () => "?";
  const renderExerciseVisual = typeof options.renderExerciseVisual === "function" ? options.renderExerciseVisual : () => "";
  const getSessionDateLabel = typeof options.getSessionDateLabel === "function" ? options.getSessionDateLabel : (value) => String(value || "");
  const getMatchDayLabel = typeof options.getMatchDayLabel === "function" ? options.getMatchDayLabel : () => "";
  const getDayScheduleLabel = typeof options.getDayScheduleLabel === "function" ? options.getDayScheduleLabel : () => "";
  const getScheduledSessionTitle = typeof options.getScheduledSessionTitle === "function" ? options.getScheduledSessionTitle : () => "";
  const getTotalMinutes = typeof options.getTotalMinutes === "function" ? options.getTotalMinutes : () => 0;

  function getSessionPlannerPrintPaperOption(value = getState().printPaper) {
    return getPaperOptions()[value] ?? getPaperOptions().letter;
  }
  function getSessionPlannerPrintFieldValue(value, fallback = "-") {
    const text = Array.isArray(value)
      ? value.map((item) => String(item ?? "").trim()).filter(Boolean).join(", ")
      : String(value ?? "").trim();
    return text || fallback;
  }
  function getSessionPlannerPrintMultiValue(value, fallback = "-") {
    const values = normalizeMultiValue(value);
    return values.length ? values.join(", ") : fallback;
  }
  function getSessionPlannerPrintBlocks(session) {
    return Array.isArray(session?.blocks) ? session.blocks : [];
  }
  function getPrintBlockNumber(blocks, index) {
    return index + 1 - blocks.slice(0, index + 1).filter(isSessionPlannerWarmUpBlock).length;
  }
  function getPrintBlockLabel(block, number, prefix = "Block ") {
    if (isSessionPlannerWarmUpBlock(block)) return "Warm Up";
    const label = block?.label?.trim();
    return label && !/^block(?:\s+\d+)?$/i.test(label) ? label : `${prefix}${number}`;
  }
  function getPrintPageCount(blocks) {
    return getState().printSections.singleSide || blocks.length <= 2 ? 1 : 2;
  }
  function renderSessionPlannerPrintPaperSelect() {
    return `
    <label class="session-print-control">
      <span>Paper</span>
      <select data-session-print-paper aria-label="Paper">
        ${Object.entries(getPaperOptions())
          .map(([key, option]) => `
<option value="${escapeHtml(key)}"${getState().printPaper === key ? " selected" : ""}>
${escapeHtml(option.label)} - ${escapeHtml(option.detail)}
</option>
`)
          .join("")}
      </select>
    </label>
  `;
  }
  function renderLayoutSelect() {
    const single = getState().printSections.singleSide;
    return `<label class="session-print-control">
      <span>Layout</span>
      <select data-session-print-layout aria-label="Layout">
        <option value="duplex"${single ? "" : " selected"}>Double-sided</option>
        <option value="single"${single ? " selected" : ""}>Single page</option>
      </select>
    </label>`;
  }
  function renderSessionPlannerPrintSectionToggles() {
    return `
    <fieldset class="session-print-section-toggles">
      <legend>Include</legend>
      <div class="session-print-section-options">
      ${getSectionOptions()
        .map((option) => `
<label>
<input
type="checkbox"
data-session-print-section="${escapeHtml(option.key)}"
${getState().printSections[option.key] ? "checked" : ""}
/>
<span>${escapeHtml(option.label)}</span>
</label>
`)
        .join("")}
      </div>
    </fieldset>
  `;
  }
  function renderSessionPlannerPrintBlockCopyItems(block) {
    const items = [
      ["Focus", getSessionPlannerPrintFieldValue(block.focus, "")],
      ["Objective", getSessionPlannerPrintFieldValue(block.objective, "")],
      ["Why", getSessionPlannerPrintFieldValue(block.why, "")],
      ["Organization", getSessionPlannerPrintFieldValue(block.organization, "")],
      ["Measure & material", getSessionPlannerPrintFieldValue(block.material, "")],
      ["Principles & coaching points", getSessionPlannerPrintFieldValue(block.principles, "")],
    ].filter(([, value]) => value);
    if (!items.length) {
      return `<p><strong>Notes</strong>No exercise text added.</p>`;
    }
    return items
      .map(([label, value]) => `<p><strong>${escapeHtml(label)}</strong>${escapeHtml(value)}</p>`)
      .join("");
  }
  function renderSessionPlannerPrintFeatureNote(label, value) {
    return `
    <p class="session-print-feature-note">
      <strong>${escapeHtml(label)}</strong>
      <span>${escapeHtml(value || "-")}</span>
    </p>
  `;
  }
  function renderSessionPlannerPrintFeatureBlock(block, number, start = 0, keepers = 0) {
    if (!block) return "";
    const sections = getState().printSections;
    const warmUp = isSessionPlannerWarmUpBlock(block);
    const minutes = Number(block.minutes) || 0;
    const label = getPrintBlockLabel(block, number);
    const board = sections.players ? renderSessionPlannerPrintPlayerBoardMini(block) : "";
    const hasSketch = block.visualImage || block.tacticalElements?.length || block.tacticalFrames?.[0]?.elements?.length;
    const visual = warmUp && !hasSketch ? "" : renderSessionPlannerPrintVisual(block, { landscape: true });
    const phase = [block.phase, block.subPhase].map(value => getSessionPlannerPrintMultiValue(value, "")).filter(Boolean).join(" / ");
    const notes = sections.details ? [
      ["Phase", phase],
      [warmUp ? "Set-up" : "Focus", block.focus],
      ["Objective", block.objective],
      ["Why", block.why],
      ["Organization", block.organization],
      [warmUp ? "Equipment" : "Measure & material", block.material],
      ["Coaching points", block.principles],
    ].map(([key, value]) => [key, getSessionPlannerPrintFieldValue(value, "")])
      .filter(([, value]) => value) : [];
    const classes = ["session-print-feature-block", board && "has-board", visual && "has-visual", notes.length && "has-notes"];
    if (warmUp && !board && !visual) classes.push("is-warm-strip");
    const density = notes.reduce((sum, [key, value]) => sum + key.length + value.length, 0);
    return `<article class="${classes.filter(Boolean).join(" ")}" data-sheet-block="${escapeHtml(block.id || "")}">
      <div class="session-print-feature-title">
        <span>${escapeHtml(label)} · ${minutes || "-"} min</span>
        <strong data-sheet-fit>${escapeHtml(block.title || "Untitled block")}</strong>
        <time>${start}–${start + minutes}′${keepers ? ` · ${keepers} GK` : ""}</time>
      </div>
      <div class="sheet-content" style="--copy-share:${Math.min(38, 11 + density / 24)}%">
        ${visual}${board}
        ${notes.length ? `<div class="sheet-notes" data-sheet-fit>${notes.map(([key, value]) =>
          `<span><b>${escapeHtml(key)}</b> ${escapeHtml(value)}</span>`).join(" ")}</div>` : ""}
      </div>
    </article>`;
  }
  function renderSessionPlannerPrintFeaturedBlocks(blocks, startIndex = 0, endIndex = blocks.length, requirements = getTeamGoalkeeperRequirements(blocks)) {
    let start = 0;
    return blocks.map((block, index) => {
      const from = start;
      start += Number(block.minutes) || 0;
      if (index < startIndex || index >= endIndex) return "";
      return renderSessionPlannerPrintFeatureBlock(block, getPrintBlockNumber(blocks, index), from, requirements.get(block.id)?.count);
    }).join("");
  }
  function renderSessionPlannerPrintBlockDetail(block, index) {
    const phaseLabel = [
      getSessionPlannerPrintMultiValue(block.phase, ""),
      getSessionPlannerPrintMultiValue(block.subPhase, ""),
    ].filter(Boolean).join(" / ");
    return `
    <article class="session-print-block-card">
      <header>
        <span>${escapeHtml(getPrintBlockLabel(block, index + 1))} · ${Number(block.minutes) || "-"} min</span>
        <strong>${escapeHtml(block.title || "Untitled block")}</strong>
        <small>${escapeHtml(phaseLabel || "Phase not set")}</small>
      </header>
      ${renderSessionPlannerPrintVisual(block)}
      <div class="session-print-block-copy">
        ${renderSessionPlannerPrintBlockCopyItems(block)}
      </div>
      ${getState().printSections.players ? renderSessionPlannerPrintPlayerBoardMini(block) : ""}
    </article>
  `;
  }
  function renderSessionPlannerPrintNotes() {
    if (!getState().printSections.notes) {
      return "";
    }
    return `
    <section class="session-print-notes">
      <div><span>Live adjustments</span></div>
      <div><span>Medical / load changes</span></div>
      <div><span>Next-session reminders</span></div>
    </section>
  `;
  }
  function renderSheetHeading(session, dateValue, day) {
    const date = getSessionDateLabel(dateValue, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    const title = session?.title && session.title.toLowerCase() !== "no session planned"
      ? session.title : getScheduledSessionTitle(dateValue) || getDayScheduleLabel(day) || day.sessionType || "Training";
    const metrics = [
      ["Duration", `${getTotalMinutes(session) || 0} min`],
      ["Match day", getMatchDayLabel(day.matchDay)],
      ["Load", day.physicalLoad],
      ["Pitch", day.pitchSize],
    ].filter(([, value]) => value);
    const club = getTeamIdentity()?.name || "Football Science";
    return `<header class="sheet-head">
      <div class="sheet-mark" aria-hidden="true">F<i>S</i></div>
      <div class="sheet-heading" data-sheet-fit><b>${escapeHtml(club)} · Coach sheet</b>
        <h1>${escapeHtml(title)} · ${escapeHtml(date)}</h1>
      </div>
      <div class="sheet-metrics">${metrics.map(([label, value]) =>
        `<div><small>${label}</small><strong>${escapeHtml(value)}</strong></div>`).join("")}</div>
    </header>`;
  }

  function renderSessionPlannerPrintDocument(session, goalkeeperRequirements) {
    const paper = getSessionPlannerPrintPaperOption();
    const blocks = getSessionPlannerPrintBlocks(session);
    const { selectedDate, printSections: sections, printPaper } = getState();
    const day = getPeriodizationDay(selectedDate);
    const heading = renderSheetHeading(session, selectedDate, day);
    const sides = getPrintPageCount(blocks);
    const split = Math.ceil(blocks.length / sides);
    const requirements = goalkeeperRequirements ?? getTeamGoalkeeperRequirements(blocks);
    const overview = sections.overview ? renderSessionPlannerPrintPeriodizationCard(selectedDate) : "";
    const medical = sections.medical ? renderSessionPlannerPrintMedicalCard(selectedDate) : "";
    const pages = Array.from({ length: sides }, (_, side) => {
      const start = side * split;
      const end = Math.min(blocks.length, start + split);
      const count = end - start;
      const columns = Math.max(1, Math.ceil(count / 5));
      const rows = Math.max(1, Math.ceil(count / columns));
      return `<section class="session-print-page session-print-page-${side ? "back" : "front"}">
        ${heading}
        ${sections.blocks ? renderSessionPlannerPrintBlockFlow(session, start, end) : ""}
        ${side === 0 ? overview : ""}
        <div class="sheet-grid${rows > 3 ? " is-compact" : ""}" style="--rows:${rows};--columns:${columns}">
          ${count ? renderSessionPlannerPrintFeaturedBlocks(blocks, start, end, requirements)
            : '<p class="session-print-empty">No blocks planned for this session.</p>'}
        </div>
        <footer class="sheet-foot">
          ${medical || "<strong>Football Science · Coach sheet</strong>"}
          <b>${side+1} / ${sides}</b>
        </footer>
      </section>`;
    });
    return `<div class="session-print-document session-coach-sheet" data-session-print-document
      data-session-print-paper="${escapeHtml(printPaper)}"
      style="--session-print-width: ${escapeHtml(paper.width)}; --session-print-height: ${escapeHtml(paper.height)};">
      ${pages.join("")}
    </div>`;
  }
  function renderSessionPlannerPrintOverlay(session, { goalkeeperView, goalkeeperRequirements } = {}) {
    const state = getState();
    if (!state.printOverlayOpen) return "";
    const documentTitle = goalkeeperView ? "Goalkeeper plan" : "Coach sheet";
    const documentMarkup = goalkeeperView
      ? renderGoalkeeperPrintDocument(goalkeeperView, {
        paper: getSessionPlannerPrintPaperOption(),
        paperKey: state.printPaper,
        dateLabel: getSessionDateLabel(goalkeeperView.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
        matchDayLabel: getMatchDayLabel(getPeriodizationDay(goalkeeperView.date).matchDay),
      })
      : renderSessionPlannerPrintDocument(session, goalkeeperRequirements);
    const duplex = !goalkeeperView && getPrintPageCount(getSessionPlannerPrintBlocks(session)) === 2;
    return `
    <div class="session-library-overlay session-print-overlay" data-session-print-overlay>
      <section class="session-library-modal session-print-modal" role="dialog" aria-modal="true" aria-label="${goalkeeperView ? "Print goalkeeper plan" : "Print session"}">
        <header class="session-library-modal-head session-print-modal-head">
          <div>
            <h2>${documentTitle}</h2>
            <p>${goalkeeperView ? "Landscape" : duplex ? "1 sheet · 2 sides · Select two-sided printing, flip on short edge" : "1 page · Landscape"}</p>
          </div>
          <div class="session-print-actions">
            ${!goalkeeperView && documentMarkup.includes('class="sheet-lineup') ? `
              <button type="button" class="sheet-enlarge" data-sheet-enlarge aria-pressed="false" aria-label="Enlarge player boards" title="Enlarge player boards in preview">
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                  <rect x="1" y="4" width="18" height="12" rx="2"/><path d="M10 4v12M1 8h3v4H1m18-4h-3v4h3"/><circle cx="10" cy="10" r="2.2"/>
                </svg><span>Enlarge boards</span>
              </button>` : ""}
            <button type="button" class="session-print-primary-button" data-session-print-now>Print</button>
            <button type="button" class="session-library-close-button" data-session-close-print aria-label="Close print preview" title="Close print preview">&times;</button>
          </div>
        </header>
        <div class="session-print-controls${goalkeeperView ? "" : " sheet-controls"}">
          ${renderSessionPlannerPrintPaperSelect()}
          ${goalkeeperView ? "" : renderLayoutSelect()}
          ${goalkeeperView ? "" : renderSessionPlannerPrintSectionToggles()}
        </div>
        <div class="session-print-preview-scroll" role="region" aria-label="${documentTitle} preview" tabindex="0">
          ${documentMarkup}
        </div>
      </section>
    </div>
  `;
  }

  const {
    renderSessionPlannerPrintBlockFlow, renderSessionPlannerPrintMaterialCard,
    renderSessionPlannerPrintMedicalCard, renderSessionPlannerPrintMetaItem,
    renderSessionPlannerPrintPeriodizationCard,
  } = createSessionPlannerPrintCards({
    escapeHtml, getMedicalAvailability, getPeriodizationDay, getPrintBlockLabel, getPrintBlockNumber,
    getSessionPlannerPrintBlocks, getSessionPlannerPrintFieldValue, getSessionPlannerPrintMultiValue,
  });
  const {
    getSessionPlannerPrintPlayerColor, renderSessionPlannerPrintPlayerBoardMini,
    renderSessionPlannerPrintVisual,
  } = createSessionPlannerPrintDiagrams({
    escapeHtml, getInitialLabelMap, getPlayerBoardCustomColor, getPlayerBoardPosition, getPlayerBoardSummary,
    getPlayerBoardTextColor, getPlayerBoardTone, getPlayerInitials, getBridgeRoleLabel,
    getState, renderExerciseVisual,
  });

  return {
    getPaperOption: getSessionPlannerPrintPaperOption,
    getFieldValue: getSessionPlannerPrintFieldValue,
    getMultiValue: getSessionPlannerPrintMultiValue,
    getBlocks: getSessionPlannerPrintBlocks,
    renderPaperSelect: renderSessionPlannerPrintPaperSelect,
    renderSectionToggles: renderSessionPlannerPrintSectionToggles,
    renderMetaItem: renderSessionPlannerPrintMetaItem,
    renderPeriodizationCard: renderSessionPlannerPrintPeriodizationCard,
    renderMedicalCard: renderSessionPlannerPrintMedicalCard,
    renderMaterialCard: renderSessionPlannerPrintMaterialCard,
    renderBlockFlow: renderSessionPlannerPrintBlockFlow,
    getPlayerColor: getSessionPlannerPrintPlayerColor,
    renderPlayerBoardMini: renderSessionPlannerPrintPlayerBoardMini,
    renderVisual: renderSessionPlannerPrintVisual,
    renderBlockCopyItems: renderSessionPlannerPrintBlockCopyItems,
    renderFeatureNote: renderSessionPlannerPrintFeatureNote,
    renderFeatureBlock: renderSessionPlannerPrintFeatureBlock,
    renderFeaturedBlocks: renderSessionPlannerPrintFeaturedBlocks,
    renderBlockDetail: renderSessionPlannerPrintBlockDetail,
    renderNotes: renderSessionPlannerPrintNotes,
    renderDocument: renderSessionPlannerPrintDocument,
    renderOverlay: renderSessionPlannerPrintOverlay,
  };
}
