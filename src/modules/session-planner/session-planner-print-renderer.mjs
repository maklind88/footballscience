import { plannerTitle } from "./session-planner-training.mjs";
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
    return normalizeArray(session?.blocks).filter(block => !isSessionPlannerWarmUpBlock(block));
  }
  function getPrintBlockLabel(block, number, prefix = "Block ") {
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
  function coachingNotes(block) {
    const phase = [block.phase, block.subPhase].map(value => getSessionPlannerPrintMultiValue(value, "")).filter(Boolean).join(" / ");
    const cues = getSessionPlannerPrintFieldValue(block.principles, "");
    const split = cues.match(/^(.*?)\bcoaching points?\s*:\s*(.+)$/is);
    const label = split?.[1].trim().match(/^(?:(?:mg|team|mini[- ]game) )?principles?\s*:/i);
    const principles = split ? split[1].trim().slice(label?.[0].length || 0) : "";
    const columns = [
      [["Organization", block.organization], ["Measure & material", block.material]],
      [["Phase", phase], ["Objective", block.objective], ["Why", block.why], [label ? label[0].slice(0, -1) : "Principles", principles]],
      [[split ? "Coaching points" : "Principles & coaching points", split ? split[2] : cues]],
    ].map(items => items.map(([label, value]) => [label, getSessionPlannerPrintFieldValue(value, "")])
      .filter(([, text]) => text)).filter(items => items.length);
    if (!columns.length) return { markup: "", share: 0 };
    const length = items => items.reduce((sum, [key, text]) => sum + key.length + text.length, 0);
    const longest = Math.max(...columns.map(length));
    const markup = `<div class="sheet-notes">${columns.map(items =>
      `<div data-sheet-fit style="--weight:${Math.min(2, Math.max(1, length(items) / 140))}">${items.map(([key, text]) =>
        `<span><b>${escapeHtml(key)}</b> ${escapeHtml(text)}</span>`).join(" ")}</div>`).join("")}</div>`;
    return { markup, share: Math.min(39, 18 + Math.max(0, longest - 85) * .095) };
  }

  function renderSessionPlannerPrintFeatureBlock(block, number, start = 0, keepers = 0, snapshot) {
    if (!block || isSessionPlannerWarmUpBlock(block)) return "";
    const sections = getState().printSections;
    const minutes = Number(block.minutes) || 0;
    const board = sections.players ? (snapshot?.markup ?? renderSessionPlannerPrintPlayerBoardMini(block)) : "";
    const visual = renderSessionPlannerPrintVisual(block, { landscape: true });
    const focus = sections.details && getSessionPlannerPrintFieldValue(block.focus, "");
    const notes = sections.details && coachingNotes(block);
    const classes = ["session-print-feature-block", board && "has-board", visual && "has-visual", notes?.markup && "has-notes"];
    return `<article class="${classes.filter(Boolean).join(" ")}" data-sheet-block="${escapeHtml(block.id || "")}">
      <div class="session-print-feature-title">
        <span>${String(number).padStart(2, "0")}</span>
        <strong data-sheet-fit>${escapeHtml(block.title || getPrintBlockLabel(block, number))}</strong>
        ${focus ? `<em data-sheet-fit>${escapeHtml(focus)}</em>` : ""}
        <time title="${start}–${start + minutes}′">${minutes || "-"} min${keepers ? ` · ${keepers} GK` : ""}</time>
      </div>
      <div class="sheet-content" style="--copy-share:${notes?.share || 0}%">
        ${visual && board ? `<div class="sheet-exercise"><b>Exercise</b>${visual}</div>` : visual}
        ${board}${notes?.markup || ""}
      </div>
    </article>`;
  }
  function renderSessionPlannerPrintFeaturedBlocks(blocks, startIndex = 0, endIndex = blocks.length, requirements = getTeamGoalkeeperRequirements(blocks), snapshots) {
    let start = 0;
    return blocks.filter(block => !isSessionPlannerWarmUpBlock(block)).map((block, index) => {
      const from = start;
      start += Number(block.minutes) || 0;
      if (index < startIndex || index >= endIndex) return "";
      return renderSessionPlannerPrintFeatureBlock(block, index + 1, from, requirements.get(block.id)?.count, snapshots?.get(block));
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
  function renderSheetHeading(session, dateValue, day, blocks, snapshots) {
    const date = getSessionDateLabel(dateValue, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const title = plannerTitle(session?.title) || getScheduledSessionTitle(dateValue)
      || plannerTitle(getDayScheduleLabel(day)) || plannerTitle(day.sessionType) || "Training";
    const total = blocks.reduce((sum, block) => sum + (Number(block.minutes) || 0), 0);
    const metrics = [
      ["Block time", `${total} min`],
      ["Format", blocks.length && blocks.every(block => snapshots.get(block)?.format === "11v11") ? "11v11" : ""],
      ["Load", day.physicalLoad],
      ["Pitch", day.pitchSize],
    ].filter(([, value]) => value);
    const team = getTeamIdentity();
    const logo = team?.logoUrl;
    const subheading = [team?.name && title, date, getMatchDayLabel(day.matchDay)].filter(Boolean).join("   /   ");
    return `<header class="sheet-head">
      ${logo || team?.initials ? `<span class="sheet-mark" data-workspace-club-mark aria-hidden="true">
        ${logo ? `<img src="${escapeHtml(logo)}" alt="">` : ""}
        <strong${logo ? " hidden" : ""}>${escapeHtml(team.initials || "")}</strong>
      </span>` : ""}
      <div class="sheet-heading" data-sheet-fit>
        <h1>${escapeHtml(team?.name || title)}</h1><b>${escapeHtml(subheading)}</b>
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
    const snapshots = new Map(sections.players ? blocks.map(block => [block, getBoardSnapshot(block)]) : []);
    const heading = renderSheetHeading(session, selectedDate, day, blocks, snapshots);
    const sides = getPrintPageCount(blocks);
    const split = Math.ceil(blocks.length / sides);
    const requirements = goalkeeperRequirements ?? getTeamGoalkeeperRequirements(normalizeArray(session?.blocks));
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
          ${count ? renderSessionPlannerPrintFeaturedBlocks(blocks, start, end, requirements, snapshots)
            : '<p class="session-print-empty">No blocks planned for this session.</p>'}
        </div>
        <footer class="sheet-foot">
          ${medical || "<strong>Coach sheet</strong>"}
          <b>${count > 1 ? `Blocks ${start + 1}–${end}   ·   ` : ""}${side+1} / ${sides}</b>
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
    escapeHtml, getMedicalAvailability, getPeriodizationDay, getPrintBlockLabel,
    getSessionPlannerPrintBlocks, getSessionPlannerPrintFieldValue, getSessionPlannerPrintMultiValue,
  });
  const {
    getBoardSnapshot, getSessionPlannerPrintPlayerColor, renderSessionPlannerPrintPlayerBoardMini,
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
