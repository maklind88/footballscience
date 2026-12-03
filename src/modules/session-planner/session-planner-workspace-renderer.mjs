import { formatScheduleDateValue, parseScheduleDateValue } from "../schedule/events.mjs";
import { getSessionPlannerWeekDates } from "./session-planner-date-navigation.mjs";
import { formatSessionPlannerMatchDayLabel } from "./session-planner-matchday-label.mjs";
import { renderSetPieceToolIcon } from "../set-pieces-room/tool-icons.mjs";
import { getReadonlyTacticalView } from "./session-planner-readonly-playback-renderer.mjs";
import { isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";
import { newWarmUpTitle } from "./session-planner-warm-up-write.mjs";
import { getTeamGoalkeeperRequirements } from "./session-goalkeeper-requirements.mjs";
import { renderTeamGoalkeeperRequest } from "./session-goalkeeper-request-renderer.mjs";
import {
  formatGoalkeeperHandoverTime,
  getGoalkeeperPlanView,
  renderGoalkeeperExerciseEditor,
  renderGoalkeeperExerciseList,
  renderGoalkeeperTimingPanel,
  renderSessionPlannerModeSwitch,
} from "./session-goalkeeper-plan-renderer.mjs";

const defaultEscapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

const warmUpFlame = '<path d="M12 3c1 5-4.5 6.7-4.5 10 0-1.3-.9-2.5-2-3C4.5 11.5 4 13.1 4 15a8 8 0 0 0 16 0c0-4.2-2.9-7.9-8-12Z"/>';
const addMenuIconPaths = {
  warmUp: warmUpFlame,
  warmUpLibrary: `<path d="M3 19V5h6l2 2h10v12Z"/><g transform="translate(6 8) scale(.5)" stroke-width="2.2">${warmUpFlame}</g>`,
  exercise: '<path d="M13 3H5v18h14V9l-6-6Zm0 0v6h6m-7 3v6m-3-3h6"/>',
  tacticalboard: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M12 5v14M2.5 9h4v6h-4m19-6h-4v6h4"/><circle cx="12" cy="12" r="2.5"/>',
};

function renderAddMenuOption(icon, title, description) {
  const glyph = icon === "library"
    ? renderSetPieceToolIcon("library")
    : `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${addMenuIconPaths[icon]}</svg>`;
  return `
    <span class="session-add-menu-icon" aria-hidden="true">${glyph}</span>
    <span class="session-add-menu-copy"><strong>${title}</strong><span>${description}</span></span>
  `;
}

const BUILDER_TEXT_ROWS = 3;
const BUILDER_MATERIAL_ROWS = 2;

export function renderSessionPlannerBuilderFields(renderField, block, periodizationOptionLibrary = {}, { editable } = {}) {
  const field = (key, label, options) => renderField(block, key, label, { ...options, editable });
  return `
${field("phase", "Phase", { long: false, listOptions: periodizationOptionLibrary.matchPhases })}
${field("subPhase", "Sub Phase", { long: false, listOptions: periodizationOptionLibrary.subPhases })}
${field("objective", "Objective", { rows: BUILDER_TEXT_ROWS })}
${field("why", "Why", { rows: BUILDER_TEXT_ROWS })}
${field("organization", "Organization", { rows: BUILDER_TEXT_ROWS })}
${field("material", "Measure & Material", { rows: BUILDER_MATERIAL_ROWS })}
${field("principles", "Principles & Coaching Points", { rows: 5 })}
  `;
}

export function refreshSessionPlannerWarmUpOverview(workspace, session, block) {
  const row = workspace.querySelector(".session-block-row.is-warm-up.is-active");
  if (!row || !block) return;
  const button = row.querySelector(".session-block-button");
  const title = block.title || block.label;
  const label = button.querySelector("span");
  if (title === block.label) {
    label?.remove();
  } else if (!label) {
    const marker = workspace.ownerDocument.createElement("span");
    marker.textContent = block.label;
    button.prepend(marker);
  }
  button.title = title;
  button.querySelector("strong").textContent = title;
  button.querySelector("small").textContent = block.minutes ? `${block.minutes} min` : "Ready to build";
  row.querySelector("[data-session-delete-block]")?.setAttribute("aria-label", `Delete ${title}`);
  const total = session.blocks.reduce((minutes, exercise) => minutes + (Number(exercise.minutes) || 0), 0);
  workspace.querySelector(".session-total-time-chip b").textContent = `${total} min`;
}

export function createSessionPlannerWorkspaceRenderer({
  escapeHtml = defaultEscapeHtml,
  formatDateValue = formatScheduleDateValue,
  getTeamIdentity = () => null,
  parseDateValue = parseScheduleDateValue,
  periodizationOptionLibrary = {},
  renderSessionPlannerActionIcon,
  renderSessionPlannerBlockList,
  renderSessionPlannerDateStrip,
  renderSessionPlannerEditableField,
  renderSessionPlannerExerciseVisual,
  renderSessionPlannerHeaderField,
  renderSessionPlannerLibraryOverlay,
  renderSessionPlannerLibrarySaveConflictOverlay,
  renderSessionPlannerMedicalAvailability,
  renderSessionPlannerPeriodizationOverlay,
  renderSessionPlannerPeriodizationSummary,
  renderSessionPlannerPlayerBoard,
  renderSessionPlannerPlayerBoardOverlay,
  renderSessionPlannerPostSessionNotesCard,
  renderSessionPlannerPrintOverlay,
  renderSessionPlannerTacticalboardOverlay,
  renderSessionPlannerVisualPreviewOverlay,
} = {}) {
  function getDateLabel(dateValue, options = {}) {
    return new Intl.DateTimeFormat("en-GB", options).format(parseDateValue(dateValue));
  }

  function renderDateStrip({ selectedDate = "", weekDate = selectedDate, sessions = {}, hasScheduledSession = () => false } = {}) {
    return getSessionPlannerWeekDates(parseDateValue(weekDate)).map((date) => {
      const dateValue = formatDateValue(date);
      const isSelected = dateValue === selectedDate;
      const hasSession = Boolean(sessions?.[dateValue]?.blocks?.length) || Boolean(hasScheduledSession(dateValue));
      return `
      <button
        type="button"
        class="session-date-pill${isSelected ? " is-active" : ""}${hasSession ? " has-session" : ""}"
        data-session-date="${escapeHtml(dateValue)}"
        aria-pressed="${isSelected}"
      >
        <span>${escapeHtml(getDateLabel(dateValue, { weekday: "short" }))}</span>
        <strong>${escapeHtml(getDateLabel(dateValue, { day: "numeric" }))}</strong>
        <em>${escapeHtml(getDateLabel(dateValue, { month: "short" }))}</em>
      </button>
    `;
    }).join("");
  }

  function renderMedicalAvailability(availability = {}) {
    const buckets = [0, 10, 25, 50, 75, 100]
      .map((participation) => ({
        participation,
        count: (availability.all ?? []).filter((item) => item.record && item.participation === participation).length,
      }))
      .filter((bucket) => bucket.count > 0);
    const summaryParts = [
      `${availability.available?.length ?? 0} available`,
      `${availability.limited?.length ?? 0} limited`,
    ];
    if ((availability.unconfirmed?.length ?? 0) > 0) {
      summaryParts.push(`${availability.unconfirmed.length} not set`);
    }
    const summaryLabel = summaryParts.join(" \u00b7 ");
    return `
    <section class="session-medical-availability" aria-label="Medical availability for selected session">
      <header>
        <div>
          <span>Availability</span>
          <strong>${escapeHtml(summaryLabel)}</strong>
        </div>
      </header>
      ${buckets.length ? `
        <div class="session-medical-summary">
          ${buckets.map(({ participation, count }) => `
            <span class="session-medical-bucket is-availability-${participation} has-count">
              <strong>${participation}%</strong>
              <small>${count}</small>
            </span>
          `).join("")}
        </div>
      ` : ""}
    </section>
  `;
  }

  const renderHistoryPanel = ({
    entries = [],
    isAdmin = false,
    isLoading = false,
    loadedDate = "",
    loadError = "",
    open = false,
    selectedDate = "",
    formatHistoryTime,
    getHistoryActionLabel,
    getHistoryActorLabel,
  } = {}) => {
    if (!isAdmin) {
      return "";
    }
    const visibleEntries = entries.filter((entry) => entry.date === selectedDate).slice(0, 6);
    let body = "";
    if (isLoading && loadedDate !== selectedDate) {
      body = `<p class="session-history-empty">Loading versions...</p>`;
    } else if (loadError) {
      body = `<p class="session-history-empty is-error">${escapeHtml(loadError)}</p>`;
    } else if (!visibleEntries.length) {
      body = `<p class="session-history-empty">No versions saved for this date yet. New changes will be tracked from now.</p>`;
    } else {
      body = visibleEntries
        .map((entry) => {
          const beforeCount = Number(entry.beforeBlockCount) || 0;
          const afterCount = Number(entry.afterBlockCount) || 0;
          const restoreLabel = entry.beforeSession ? "Restore" : "Undo";
          return `
          <article class="session-history-row">
            <div>
              <strong>${escapeHtml(getHistoryActionLabel(entry.action))}</strong>
              <span>${escapeHtml(beforeCount)} &rarr; ${escapeHtml(afterCount)} blocks</span>
              <small>${escapeHtml(getHistoryActorLabel(entry))} &middot; ${escapeHtml(formatHistoryTime(entry.createdAt))}</small>
            </div>
            <button type="button" data-session-restore-history="${escapeHtml(entry.id)}">${escapeHtml(restoreLabel)}</button>
          </article>
        `;
        })
        .join("");
    }
    return `
    <section class="session-tool-panel session-history-panel${open ? " is-open" : " is-collapsed"}">
      <div class="session-tool-panel-head session-history-head">
        <button type="button" class="session-history-toggle" data-session-toggle-history aria-expanded="${open ? "true" : "false"}">
          <div>
            <span>Version history</span>
            <strong>Session restore</strong>
          </div>
          <small>${open ? "Hide" : "Show"}</small>
        </button>
        ${open ? `<button type="button" data-session-refresh-history>Refresh</button>` : ""}
      </div>
      ${open ? `<div class="session-history-list">${body}</div>` : ""}
    </section>
  `;
  };

  const renderToolsPanel = (block, awardAction = "", goalkeeperAction = "") => {
    if (!block) {
      return `
      <aside class="session-card session-tools-card">
        <p class="session-empty-state">Add a block to draw this session.</p>
      </aside>
    `;
    }
    return `
    <aside class="session-card session-tools-card">
      <section class="session-tool-panel" aria-label="Exercise visual">
        <div class="session-media-drop">
          <div class="session-media-preview">
            ${renderSessionPlannerExerciseVisual(getReadonlyTacticalView(block))}
          </div>
          <div class="session-media-toolbar">
            ${goalkeeperAction}
            <div class="session-media-actions" role="group" aria-label="Exercise visual actions">
              <button type="button" data-session-preview-visual aria-label="Preview" title="Preview">
                ${renderSessionPlannerActionIcon("eye")}
              </button>
              <button type="button" data-session-open-tacticalboard aria-label="Edit" title="Edit">
                ${renderSessionPlannerActionIcon("pencil")}
              </button>
            </div>
          </div>
        </div>
      </section>
      ${renderSessionPlannerPlayerBoard(block, { awardAction })}
    </aside>
  `;
  };

  const renderLeaderboardAwardAction = (action = {}) => {
    if (!action?.visible) return "";
    const command = action.command && typeof action.command === "object" ? action.command : null;
    const enabled = Boolean(action.enabled && command?.occurredOn && command?.title);
    const reason = String(action.reason ?? "").trim();
    const statusLabel = String(action.statusLabel ?? "").trim();
    if (!enabled) {
      const accessibleLabel = reason ? `Award points. ${reason}` : "Award points is unavailable.";
      return `
        <button
          type="button"
          class="session-print-open-button session-leaderboard-award-button"
          data-session-open-leaderboard-award
          data-session-leaderboard-award-enabled="false"
          disabled
          aria-disabled="true"
          aria-label="${escapeHtml(accessibleLabel)}"
          title="${escapeHtml(reason || accessibleLabel)}"
        >Award points${statusLabel ? ` · ${escapeHtml(statusLabel)}` : ""}</button>
      `;
    }
    return `
      <button
        type="button"
        class="session-print-open-button session-leaderboard-award-button"
        data-session-open-leaderboard-award
        data-session-leaderboard-award-enabled="true"
        data-session-leaderboard-award-date="${escapeHtml(command.occurredOn)}"
        data-session-leaderboard-award-title="${escapeHtml(command.title)}"
      >Award points</button>
    `;
  };

  function renderWorkspaceHeader(dateControls = "", team = null) {
    const clubMark = team?.name ? `
      <span class="session-planner-club-mark${team.logoUrl ? " has-logo" : ""}" aria-hidden="true">
        ${team.logoUrl ? `<img src="${escapeHtml(team.logoUrl)}" alt="">` : escapeHtml(team.initials)}
      </span>` : "";
    return `<header class="session-planner-hero">
      <div class="session-planner-hero-lockup">
        ${clubMark}
        <div>
          <h1>Session Planner</h1>
          ${team?.name ? `<p class="session-planner-club-name">${escapeHtml(team.name)}</p>` : ""}
        </div>
      </div>
      ${dateControls}
    </header>`;
  }

  function renderOfflineWorkspace({ status, content }) {
    return `${renderWorkspaceHeader()}${status}${content}`;
  }

  function renderBuilderHeader(block, { editable, isWarmUp }) {
    const libraryLabel = isWarmUp ? "Warm Up Library" : "Library";
    const libraryTrigger = isWarmUp ? "data-session-open-warm-up-library" : "data-session-open-library";
    const saveTrigger = isWarmUp ? "data-session-save-warm-up" : "data-session-save-exercise";
    return `
      <header class="session-builder-head">
        <div class="session-builder-toolbar">
          <span class="session-builder-block-label">${escapeHtml(isWarmUp ? "Warm Up" : block.label)}</span>
          <div class="session-builder-side-actions">
            <div class="session-builder-metrics">
              ${renderSessionPlannerEditableField(block, "minutes", "Minutes", { editable, long: false, type: "number" })}
            </div>
            ${editable ? `
              <div class="session-builder-action-row">
                <button type="button" class="session-builder-action-button session-builder-action-button-save" ${saveTrigger}>Save</button>
                <button type="button" class="session-builder-action-button session-builder-action-icon" ${libraryTrigger} aria-label="${libraryLabel}" title="${libraryLabel}">
                  ${renderSetPieceToolIcon("library")}
                </button>
                <button
                  type="button"
                  class="session-builder-action-button session-builder-action-button-danger session-builder-action-icon"
                  data-session-delete-block="${escapeHtml(block.id)}"
                  aria-label="Delete"
                  title="${isWarmUp ? "Delete Warm Up" : "Delete exercise"}"
                >${renderSetPieceToolIcon("trash")}</button>
              </div>
            ` : ""}
          </div>
        </div>
        <div class="session-builder-identity">
          ${renderSessionPlannerHeaderField(block, "title", isWarmUp ? newWarmUpTitle : "New Exercise", {
            editable,
            label: isWarmUp ? "Name" : "New Exercise",
            tag: "textarea",
            className: "session-builder-title-input",
          })}
          ${renderSessionPlannerHeaderField(block, "focus", "Add the focus for this exercise.", {
            editable,
            tag: "textarea",
            className: "session-builder-focus-input",
          })}
        </div>
      </header>
    `;
  }

  const renderWorkspace = ({
    addMenuOpen = false,
    block = null,
    canManageWarmUp = false,
    historyContext = {},
    isAdmin = false,
    leaderboardAwardAction = {},
    selectedDate = "",
    selectedDateLabel = "",
    session = {},
    sessionMatchDayLabel = "",
    sessionTitle = "Session",
    sessionTotalMinutes = 0,
    trainingMode = "team",
    selectedGoalkeeperBlockId = "",
    goalkeeperAvailability,
  } = {}) => {
    const hasWarmUp = session.blocks?.some(isSessionPlannerWarmUpBlock);
    const isWarmUp = isSessionPlannerWarmUpBlock(block);
    const canEditWarmUp = isAdmin || canManageWarmUp;
    const editable = isWarmUp ? canEditWarmUp : isAdmin;
    const goalkeeperView = trainingMode === "gk"
      ? getGoalkeeperPlanView({
          session, date: selectedDate, selectedBlockId: selectedGoalkeeperBlockId, editable: isAdmin, goalkeeperAvailability,
        })
      : null;
    const goalkeeperRequirements = goalkeeperView ? null : getTeamGoalkeeperRequirements(session.blocks, goalkeeperAvailability);
    const goalkeeperAction = !goalkeeperView && isAdmin ? renderTeamGoalkeeperRequest(block, {
      requirement: goalkeeperRequirements.get(block?.id),
      ...goalkeeperAvailability?.get(block?.id),
      editable: true,
    }) : "";
    const matchDayChipLabel = formatSessionPlannerMatchDayLabel(sessionMatchDayLabel);
    const sessionTitleLength = String(sessionTitle).trim().length;
    const sessionTitleSizeClass =
      sessionTitleLength > 28 ? " is-very-long" : sessionTitleLength > 16 ? " is-long" : "";

    return `
    ${renderWorkspaceHeader(`
      <div class="session-date-controls" data-session-selected-date="${escapeHtml(selectedDate)}" role="group" aria-label="Session date navigation">
        <button type="button" class="session-date-nav-button" data-session-scroll-dates="-1" aria-label="Previous week">&larr;</button>
        <div class="session-date-strip" role="group" aria-label="Session date selector">
          ${renderSessionPlannerDateStrip()}
        </div>
        <button type="button" class="session-date-nav-button" data-session-scroll-dates="1" aria-label="Next week">&rarr;</button>
        <button type="button" class="session-date-today-button" data-session-today>Today</button>
      </div>
    `, getTeamIdentity())}
    <section class="session-planner-grid">
      <aside class="session-card session-blocks-card">
        <div class="session-card-head">
          <div>
            <span>${escapeHtml(selectedDateLabel)}</span>
            <div class="session-overview-heading">
              <h2 class="session-overview-title${sessionTitleSizeClass}">${escapeHtml(sessionTitle)}</h2>
              <div class="session-planner-summary-chips">
                ${matchDayChipLabel ? `<strong class="session-matchday-chip">${escapeHtml(matchDayChipLabel)}</strong>` : ""}
              </div>
            </div>
            ${goalkeeperView ? `
              <strong class="session-total-time-chip" role="group" aria-label="Goalkeeper time before joining the team" title="Goalkeeper time before joining the team">
                <span>GK</span>
                ${renderSessionPlannerActionIcon("clock")}
                <b data-session-gk-handover-time>${formatGoalkeeperHandoverTime(goalkeeperView.handover)}</b>
              </strong>
            ` : `
              <strong class="session-total-time-chip" role="group" aria-label="Total training time" title="Total training time">
                ${renderSessionPlannerActionIcon("clock")}
                <b>${sessionTotalMinutes || 0} min</b>
              </strong>
            `}
          </div>
          <div class="session-card-actions">
            <button type="button" class="session-print-open-button" data-session-open-print
              aria-label="${goalkeeperView ? "Print goalkeeper plan" : "Print"}"
              title="${goalkeeperView ? "Print goalkeeper plan" : "Print"}">
              ${renderSessionPlannerActionIcon("print")}
            </button>
            ${goalkeeperView ? (isAdmin ? `
              <button type="button" class="session-add-block-button" data-session-gk-add
                aria-label="Add goalkeeper exercise" title="Add goalkeeper exercise"
                ${goalkeeperView.plan.blocks.length >= goalkeeperView.blockLimit ? "disabled" : ""}>+</button>
            ` : "") : `
            ${
              isAdmin || (canManageWarmUp && !hasWarmUp)
                ? `
<div class="session-add-menu-wrap">
<button
type="button"
class="session-add-block-button"
data-session-add-menu-toggle
aria-label="Add exercise"
aria-expanded="${addMenuOpen ? "true" : "false"}"
>+</button>
${
  addMenuOpen
    ? `
                          <div class="session-add-menu" role="menu">
                            <button type="button" data-session-add-warm-up ${hasWarmUp ? "disabled" : ""}>
                              ${renderAddMenuOption("warmUp", "Warm Up", hasWarmUp ? "Already added to this session" : "Start the session with a warm-up")}
                            </button>
                            <button type="button" data-session-open-warm-up-library>
                              ${renderAddMenuOption("warmUpLibrary", "Warm Up Library", "Use a saved warm-up template")}
                            </button>
                            ${isAdmin ? `
                            <button type="button" data-session-add-new>
                              ${renderAddMenuOption("exercise", "New exercise", "Start from a clean block")}
                            </button>
                            <button type="button" data-session-add-from-library>
                              ${renderAddMenuOption("library", "From Library", "Use a saved exercise template")}
                            </button>
                            <button type="button" data-session-add-tacticalboard>
                              ${renderAddMenuOption("tacticalboard", "Tacticalboard", "Create and draw directly")}
                            </button>
                            ` : ""}
                          </div>
                        `
    : ""
}
</div>
`
                : ""
            }`}
          </div>
        </div>
        ${renderSessionPlannerModeSwitch(goalkeeperView ? "gk" : "team")}
        ${renderSessionPlannerPeriodizationSummary(selectedDate)}
        ${goalkeeperView ? renderGoalkeeperExerciseList(goalkeeperView) : `
        ${renderSessionPlannerMedicalAvailability(selectedDate)}
        <section class="session-exercise-list" aria-labelledby="sessionExerciseListTitle">
          <h3 id="sessionExerciseListTitle">Exercises</h3>
          <div class="session-block-list">
            ${renderSessionPlannerBlockList(session, { canManageWarmUp, goalkeeperAvailability, goalkeeperRequirements })}
          </div>
        </section>
        `}
        ${historyContext.canEdit || (!goalkeeperView && canManageWarmUp && !isAdmin)
          ? '<button type="button" data-session-review-local>Review local saves</button>'
          : ""}
      </aside>
      ${goalkeeperView ? `
        <main class="session-card session-builder-card session-gk-builder">
          ${renderGoalkeeperExerciseEditor(goalkeeperView)}
        </main>
        ${renderGoalkeeperTimingPanel(goalkeeperView)}
      ` : `
      <main class="session-card session-builder-card${isWarmUp ? " session-warm-up-builder" : ""}">
        ${
          block
            ? `
              ${renderBuilderHeader(block, { editable, isWarmUp })}
              <section class="session-builder-main">
                <div class="session-builder-fields">
                  ${renderSessionPlannerBuilderFields(renderSessionPlannerEditableField, block, periodizationOptionLibrary, { editable })}
                </div>
                ${renderSessionPlannerPostSessionNotesCard(block, { editable })}
                ${isWarmUp && canEditWarmUp ? `
                  <div class="session-builder-action-row session-builder-template-actions">
                    <button type="button" class="session-builder-action-button" data-session-save-warm-up-template>Save as template</button>
                  </div>
                ` : ""}
              </section>
            `
            : `<p class="session-empty-state">Add a block to start building this session.</p>`
        }
      </main>
      ${isWarmUp && canManageWarmUp && !isAdmin ? "" : renderToolsPanel(block, renderLeaderboardAwardAction(leaderboardAwardAction), goalkeeperAction)}
      `}
    </section>
    ${renderSessionPlannerPeriodizationOverlay()}
    ${renderSessionPlannerLibraryOverlay()}
    ${renderSessionPlannerLibrarySaveConflictOverlay()}
    ${renderSessionPlannerVisualPreviewOverlay(block)}
    ${renderSessionPlannerTacticalboardOverlay(block)}
    ${renderSessionPlannerPlayerBoardOverlay(block, { awardAction: renderLeaderboardAwardAction(leaderboardAwardAction) })}
    ${renderSessionPlannerPrintOverlay(session, { goalkeeperView })}
  `;
  };

  return {
    renderDateStrip,
    renderHistoryPanel,
    renderMedicalAvailability,
    renderToolsPanel,
    renderWorkspace,
    renderOfflineWorkspace,
    escapeText: escapeHtml,
  };
}
