import { formatSquadAvailabilityPeriod } from "./squad-availability-period.mjs";

function defaultEscapeHtml(value = "") {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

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

  function renderAvailabilityPeriod(range) {
    return `
<details class="squad-availability-period">
<summary>Availability period <strong data-squad-availability-summary>${escapeHtml(formatSquadAvailabilityPeriod(range))}</strong></summary>
<form class="squad-availability-period-form" data-squad-availability-form aria-label="Availability date range">
<label>
Start date
<input type="date" name="startDate" value="${escapeHtml(range?.startDate)}" required />
</label>
<label>
End date
<input type="date" name="endDate" value="${escapeHtml(range?.endDate)}" required />
</label>
<div class="squad-availability-period-actions">
<button type="submit">Apply</button>
<button type="button" data-squad-availability-recent>Last 2 weeks</button>
<button type="button" data-squad-availability-reset>Reset to season</button>
</div>
<p class="squad-availability-period-error" data-squad-availability-error role="alert"></p>
</form>
</details>
`;
  }

  function renderWorkspace(context = {}) {
    return `
<div class="squad-board-shell">
<header class="squad-command-bar">
${context.teamLogoMarkup || ""}
<div class="squad-command-title">
<p>Squad Room</p>
<h1>${escapeHtml(context.teamName)}</h1>
</div>
<div class="squad-command-actions">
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
</div>
<div class="squad-command-tools" aria-label="Squad list controls">
<div class="squad-list-tools">
<label class="squad-search-field">
<input
type="search"
value="${escapeHtml(context.searchQuery)}"
placeholder="Search player, role, number..."
aria-label="Search squad"
data-player-profile-search
/>
<svg class="squad-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false">
<circle cx="11" cy="11" r="7"/>
<path d="m16 16 4.5 4.5"/>
</svg>
</label>
<select data-player-profile-role-group-filter aria-label="Filter by role group">
<option value="all" ${context.roleGroupFilter === "all" ? "selected" : ""}>All groups</option>
${context.roleGroupOptionsMarkup || ""}
</select>
<select data-player-profile-roster-filter aria-label="Filter by roster type">
${context.rosterFilterOptionsMarkup || ""}
</select>
<select data-player-profile-status-filter aria-label="Filter by status">
<option value="all">All statuses</option>
<option value="limited"${context.statusFilter === "limited" ? " selected" : ""}>Limited availability</option>
<option value="return-date"${context.statusFilter === "return-date" ? " selected" : ""}>Expected return date</option>
</select>
${renderAvailabilityPeriod(context.availabilityRange)}
</div>
</div>
</header>
${context.messageMarkup || ""}
${context.pendingImportMarkup || ""}
<section class="squad-workspace-layout squad-workspace-layout-list-first">
<main class="squad-list-panel" aria-label="Squad overview">
${context.rosterSectionsMarkup || ""}
</main>
</section>
${context.playerModalMarkup || ""}
${context.newPlayerModalMarkup || ""}
</div>
`;
  }

  return {
    renderMessage,
    renderPendingImport,
    renderWorkspace,
  };
}
