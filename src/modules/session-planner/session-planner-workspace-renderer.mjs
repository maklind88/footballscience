import { renderSetPieceToolIcon } from "../set-pieces-room/tool-icons.mjs";
import { getReadonlyTacticalView } from "./session-planner-readonly-playback-renderer.mjs";
import { isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";
import {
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

function defaultParseDateValue(dateValue) {
  return new Date(dateValue);
}

function defaultFormatDateValue(date) {
  return new Date(date).toISOString().slice(0, 10);
}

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

export function renderSessionPlannerBuilderFields(renderField, block, periodizationOptionLibrary = {}) {
  return `
${renderField(block, "phase", "Phase", { long: false, listOptions: periodizationOptionLibrary.matchPhases })}
${renderField(block, "subPhase", "Sub Phase", { long: false, listOptions: periodizationOptionLibrary.subPhases })}
${renderField(block, "objective", "Objective", { rows: 3 })}
${renderField(block, "why", "Why", { rows: 3 })}
${renderField(block, "organization", "Organization", { rows: 3 })}
${renderField(block, "material", "Measure & Material", { rows: 2 })}
${renderField(block, "principles", "Principles & Coaching Points", { rows: 5 })}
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
  formatDateValue = defaultFormatDateValue,
  getTeamIdentity = () => null,
  parseDateValue = defaultParseDateValue,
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

  function renderDateStrip({ selectedDate = "", startDate: rangeStart = "", dayCount = 21, sessions = {}, hasScheduledSession = () => false } = {}) {
    const selectedDateObject = parseDateValue(selectedDate);
    const startDate = rangeStart ? parseDateValue(rangeStart) : new Date(selectedDateObject);
    if (!rangeStart) startDate.setDate(selectedDateObject.getDate() - 10);
    return Array.from({ length: Math.max(1, Math.min(77, Math.trunc(dayCount) || 21)) }, (_, index) => {
      const date = new Date(startDate);
      date.setDate(startDate.getDate() + index);
      const dateValue = formatDateValue(date);
      const isSelected = dateValue === selectedDate;
      const hasSession = Boolean(sessions?.[dateValue]?.blocks?.length) || Boolean(hasScheduledSession(dateValue));
      return `
      <button
        type="button"
        class="session-date-pill${isSelected ? " is-active" : ""}${hasSession ? " has-session" : ""}"
        data-session-date="${escapeHtml(dateValue)}"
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
          <span>Medical availability</span>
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

  const renderToolsPanel = (block, historyContext = {}, awardAction = "") => {
    if (!block) {
      return `
      <aside class="session-card session-tools-card">
        <div class="session-card-head">
          <div>
            <span>Detail</span>
            <h2>Exercise Tools</h2>
          </div>
        </div>
        <p class="session-empty-state">Select a block to work with media and player setup.</p>
        ${historyContext.canEdit ? '<button type="button" data-session-review-local>Review local saves</button>' : ""}
      </aside>
    `;
    }
    return `
    <aside class="session-card session-tools-card">
      <section class="session-tool-panel">
        <div class="session-tool-panel-head">
          <span>Board</span>
          <strong>Exercise visual</strong>
        </div>
        <div class="session-media-drop">
          <div class="session-media-preview">
            ${renderSessionPlannerExerciseVisual(getReadonlyTacticalView(block))}
          </div>
          <div class="session-media-actions">
            <button type="button" data-session-preview-visual>
              ${renderSessionPlannerActionIcon("eye")}
              <span>Preview</span>
            </button>
            <button type="button" data-session-open-tacticalboard>
              ${renderSessionPlannerActionIcon("pencil")}
              <span>Edit</span>
            </button>
            <label class="session-media-upload-button">
              ${renderSessionPlannerActionIcon("upload")}
              <span>Upload</span>
              <input class="session-upload-input" type="file" accept="image/*" data-session-upload-visual />
            </label>
          </div>
        </div>
      </section>
      ${renderSessionPlannerPlayerBoard(block, { awardAction })}
      ${historyContext.canEdit ? '<button type="button" data-session-review-local>Review local saves</button>' : ""}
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
          ${renderSessionPlannerHeaderField(block, "title", isWarmUp ? "Warm Up" : "New Exercise", {
            editable,
            label: isWarmUp ? "Name" : "New Exercise",
            tag: "textarea",
            className: "session-builder-title-input",
          })}
          ${isWarmUp ? "" : renderSessionPlannerHeaderField(block, "focus", "Add the focus for this exercise.", {
            editable,
            tag: "textarea",
            className: "session-builder-focus-input",
          })}
        </div>
      </header>
    `;
  }

  function renderWarmUpBuilderFields(block, editable) {
    const legacyOrganization = String(block.organization ?? "").trim();
    return `
      ${renderSessionPlannerEditableField(block, "focus", "Set-up", { editable, rows: 4 })}
      ${legacyOrganization ? `
        <section class="session-field-readonly session-field-long">
          <span>Previous organization</span>
          <p>${escapeHtml(legacyOrganization).replaceAll("\n", "<br>")}</p>
        </section>
      ` : ""}
      ${renderSessionPlannerEditableField(block, "material", "Equipment", { editable, rows: 2 })}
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
  } = {}) => {
    const hasWarmUp = session.blocks?.some(isSessionPlannerWarmUpBlock);
    const isWarmUp = isSessionPlannerWarmUpBlock(block);
    const canEditWarmUp = isAdmin || canManageWarmUp;
    const goalkeeperView = trainingMode === "gk"
      ? getGoalkeeperPlanView({ session, date: selectedDate, selectedBlockId: selectedGoalkeeperBlockId, editable: isAdmin })
      : null;
    const sessionTitleLength = String(sessionTitle).trim().length;
    const sessionTitleSizeClass =
      sessionTitleLength > 28 ? " is-very-long" : sessionTitleLength > 16 ? " is-long" : "";

    return `
    ${renderWorkspaceHeader(`
      <div class="session-date-controls" data-session-selected-date="${escapeHtml(selectedDate)}" aria-label="Session date navigation">
        <button type="button" class="session-date-nav-button" data-session-scroll-dates="-1" aria-label="Previous dates">&larr;</button>
        <div class="session-date-strip" aria-label="Session date selector">
          ${renderSessionPlannerDateStrip()}
        </div>
        <button type="button" class="session-date-nav-button" data-session-scroll-dates="1" aria-label="Next dates">&rarr;</button>
        <button type="button" class="session-date-today-button" data-session-today>Today</button>
      </div>
    `, getTeamIdentity())}
    <section class="session-planner-grid">
      <aside class="session-card session-blocks-card">
        <div class="session-card-head">
          <div>
            <span>${escapeHtml(selectedDateLabel)}</span>
            <h2 class="session-overview-title${sessionTitleSizeClass}">${escapeHtml(sessionTitle)}</h2>
            <div class="session-planner-summary-chips">
              ${sessionMatchDayLabel ? `<strong class="session-matchday-chip">(${escapeHtml(sessionMatchDayLabel)})</strong>` : ""}
              ${goalkeeperView ? `
                <strong class="session-total-time-chip" aria-label="Total goalkeeper training time">
                  <span>GK total</span>
                  <b data-session-gk-total>${goalkeeperView.totalMinutes} min</b>
                </strong>
              ` : `
                <strong class="session-total-time-chip" aria-label="Total training time">
                  <span>Total time</span>
                  <b>${sessionTotalMinutes || 0} min</b>
                </strong>
              `}
            </div>
          </div>
          <div class="session-card-actions">
            ${goalkeeperView ? (isAdmin ? `
              <button type="button" class="session-add-block-button" data-session-gk-add
                aria-label="Add goalkeeper exercise" title="Add goalkeeper exercise"
                ${goalkeeperView.plan.blocks.length >= goalkeeperView.blockLimit ? "disabled" : ""}>+</button>
            ` : "") : `
            <button type="button" class="session-print-open-button" data-session-open-print>Print</button>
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
            ${renderSessionPlannerBlockList(session, { canManageWarmUp })}
          </div>
        </section>
        ${canManageWarmUp && !isAdmin ? '<button type="button" class="session-warm-up-review-button" data-session-review-local>Review local saves</button>' : ""}
        `}
      </aside>
      ${goalkeeperView ? `
        <main class="session-card session-builder-card session-gk-builder">
          ${renderGoalkeeperExerciseEditor(goalkeeperView)}
        </main>
        ${renderGoalkeeperTimingPanel(goalkeeperView, { canReviewLocal: historyContext.canEdit })}
      ` : `
      <main class="session-card session-builder-card${isWarmUp ? " session-warm-up-builder" : ""}">
        ${
          block
            ? `
              ${renderBuilderHeader(block, { editable: isWarmUp ? canEditWarmUp : isAdmin, isWarmUp })}
              <section class="session-builder-main">
                <div class="session-builder-fields">
                  ${isWarmUp
                    ? renderWarmUpBuilderFields(block, canEditWarmUp)
                    : renderSessionPlannerBuilderFields(renderSessionPlannerEditableField, block, periodizationOptionLibrary)}
                </div>
                ${isWarmUp && canEditWarmUp ? `
                  <div class="session-builder-action-row session-builder-template-actions">
                    <button type="button" class="session-builder-action-button" data-session-save-warm-up-template>Save as template</button>
                  </div>
                ` : ""}
                ${renderSessionPlannerPostSessionNotesCard(block, isWarmUp ? { editable: false, onlyExisting: true } : undefined)}
              </section>
            `
            : `<p class="session-empty-state">Add a block to start building this session.</p>`
        }
      </main>
      ${isWarmUp && canManageWarmUp && !isAdmin ? "" : renderToolsPanel(block, historyContext, renderLeaderboardAwardAction(leaderboardAwardAction))}
      `}
    </section>
    ${renderSessionPlannerPeriodizationOverlay()}
    ${renderSessionPlannerLibraryOverlay()}
    ${renderSessionPlannerLibrarySaveConflictOverlay()}
    ${renderSessionPlannerVisualPreviewOverlay(block)}
    ${renderSessionPlannerTacticalboardOverlay(block)}
    ${renderSessionPlannerPlayerBoardOverlay(block, { awardAction: renderLeaderboardAwardAction(leaderboardAwardAction) })}
    ${renderSessionPlannerPrintOverlay(session)}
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
