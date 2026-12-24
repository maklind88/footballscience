import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { renderSquadAvailabilityPopover } from "./squad-availability-period-controls.mjs";

const filterChevron = `<svg class="squad-toolbar-chevron" viewBox="0 0 16 16" fill="none"
  stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"
  aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4"/></svg>`;

export function createSquadWorkspaceRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;

  function renderMessage(message) {
    if (!message) {
      return "";
    }
    if (typeof message === "string") {
      return `<div class="player-profile-message platform-inline-toast" role="status" aria-live="polite">${escapeHtml(message).replace(/\n/g, "<br>")}</div>`;
    }
    if (typeof message === "object") {
      const lines = Array.isArray(message.lines) ? message.lines.filter(Boolean) : [];
      const items = Array.isArray(message.items) ? message.items.filter(Boolean) : [];
      const status = message.status === "error"
        ? "is-error"
        : message.status === "warning"
          ? "is-warning"
          : message.status === "success"
            ? "is-success"
            : "";
      const body = [
        ...lines.map((line) => `<p>${escapeHtml(line)}</p>`),
        items.length ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : "",
      ].join("");
      return `<div class="player-profile-message ${status} platform-inline-toast" role="status" aria-live="polite">${body || ""}</div>`;
    }
    return "";
  }

  function renderPendingImport(plan, preview, canApply = false) {
    if (!plan || !preview) {
      return "";
    }
    const statusClass = preview.status === "error"
      ? "is-error"
      : preview.status === "warning"
        ? "is-warning"
        : "is-success";
    const rowItems = Array.isArray(preview.items) ? preview.items : [];
    return `
<section class="player-profile-import-preview ${statusClass}">
<div class="player-profile-import-preview-head">
<strong>Import preview</strong>
<span>${escapeHtml(preview.status || "info")}</span>
</div>
<p>Source rows: ${plan.sourceRows || 0}</p>
${preview.lines.length ? `<p>${preview.lines.map((line) => escapeHtml(line)).join("</p><p>")}</p>` : ""}
${rowItems.length
? `<div class="player-profile-import-preview-list-wrap"><ul>${rowItems.map((rowItem) => `<li>${escapeHtml(rowItem)}</li>`).join("")}</ul></div>`
: ""}
<div class="player-profile-import-preview-actions">
<button
type="button"
class="player-profile-import-apply-button"
data-player-profile-import-apply
${plan.canApply && canApply ? "" : "disabled"}
>
Apply previewed import
</button>
<button type="button" data-player-profile-import-cancel>Cancel import preview</button>
</div>
</section>
`;
  }

  function renderArchiveSeasonControls({ status = "idle", seasons = [], selectedId = "" } = {}) {
    const selected = seasons.find(({ id }) => id === selectedId);
    const busy = status === "idle" || status === "loading";
    const ready = status === "ready" && seasons.length > 0;
    const emptyLabel = busy ? "Loading seasons…" : status === "ready" && !ready ? "No team seasons" : "All seasons";
    const optionsMarkup = seasons.map(({ id, label, startsOn, endsOn }) =>
      `<option value="${escapeHtml(id)}" title="${escapeHtml(`${startsOn} – ${endsOn}`)}"${id === selected?.id ? " selected" : ""}>${escapeHtml(label)}</option>`
    ).join("");
    return `<div class="squad-archive-season-controls" data-player-profile-archive-season-controls>
<label class="squad-toolbar-filter squad-season-filter">
<span class="squad-toolbar-filter-label" aria-hidden="true">Season</span>
<select data-player-profile-archive-season aria-label="Filter by season" aria-controls="squadRosterPanel"
${busy ? 'aria-busy="true"' : ""} ${ready ? "" : "disabled"}>
<option value=""${selected ? "" : " selected"}>${emptyLabel}</option>
${optionsMarkup}
</select>
${filterChevron}
</label>
${status === "error" ? `<div class="squad-archive-season-error">
<span role="status">Could not load seasons.</span>
<button type="button" data-player-profile-archive-season-retry>Retry</button>
</div>` : ""}
</div>`;
  }

  function renderWorkspace(context = {}) {
    const teamLogoMarkup = context.teamLogoMarkup || "";
    const hasTeamLogo = /<img\b/i.test(teamLogoMarkup);
    const archivedView = context.archivedView === true;
    return `
<div class="squad-board-shell">
<header class="squad-command-bar workspace-top-card">
<div class="workspace-top-card__identity">
${teamLogoMarkup ? `<span class="workspace-top-card__mark squad-command-mark${hasTeamLogo ? " has-logo" : ""}">${teamLogoMarkup}</span>` : ""}
<div class="squad-command-title workspace-top-card__copy">
<h1 class="workspace-top-card__title">Squad Room</h1>
<p class="workspace-top-card__club">${escapeHtml(context.teamName)}</p>
</div>
</div>
${archivedView ? "" : `<div class="squad-command-actions workspace-top-card__actions">
<button
type="button"
class="squad-add-player-trigger squad-add-player-trigger-header"
data-player-profile-new-open
aria-label="Add player"
title="Add player"
${context.canEdit ? "" : "disabled"}
>
+
</button>
</div>`}
</header>
<div class="squad-command-tools" role="group" aria-label="Squad list controls">
<div class="squad-list-tools${archivedView ? " has-archive-season" : ""}">
<label class="squad-search-field">
<input
type="search"
value="${escapeHtml(context.searchQuery)}"
placeholder="Search player, role or number…"
aria-label="${archivedView ? "Search archived players" : "Search squad"}"
data-player-profile-search
/>
<svg class="squad-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false">
<circle cx="11" cy="11" r="7"/>
<path d="m16 16 4.5 4.5"/>
</svg>
</label>
<label class="squad-toolbar-filter squad-role-filter">
<span class="squad-toolbar-filter-label" aria-hidden="true">Role</span>
<select data-player-profile-role-group-filter aria-label="Filter by role group">
<option value="all" ${context.roleGroupFilter === "all" ? "selected" : ""}>All</option>
${context.roleGroupOptionsMarkup || ""}
</select>
${filterChevron}
</label>
${archivedView ? renderArchiveSeasonControls(context.archiveSeasons) : ""}
<button type="button" class="squad-archive-view-button" data-player-profile-archive-view
aria-pressed="${archivedView}" aria-controls="squadRosterPanel">
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8m-9 4h4"/>
</svg>
Archive${context.archiveCount > 0 ? ` <span class="squad-archive-view-count" aria-hidden="true">${escapeHtml(context.archiveCount)}</span>` : ""}
</button>
</div>
</div>
${context.messageMarkup || ""}
${context.pendingImportMarkup || ""}
<section class="squad-workspace-layout squad-workspace-layout-list-first">
<main id="squadRosterPanel" class="squad-list-panel" aria-label="${archivedView ? "Archived players" : "Squad overview"}">
${context.rosterSectionsMarkup || ""}
</main>
</section>
${archivedView ? "" : renderSquadAvailabilityPopover(context.availabilityRange, escapeHtml)}
${context.playerModalMarkup || ""}
${context.newPlayerModalMarkup || ""}
</div>
`;
  }

  return {
    renderArchiveSeasonControls,
    renderMessage,
    renderPendingImport,
    renderWorkspace,
  };
}
