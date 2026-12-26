import { canPinSidebarItem, sidebarPinLimit, sidebarSections } from "./sidebar-favorites.mjs";

function defaultEscapeHtml(value = "") {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function createPlatformNavigationRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const getTopIconSvg = typeof options.getTopIconSvg === "function" ? options.getTopIconSvg : () => "";
  const getTopIconLabel = typeof options.getTopIconLabel === "function" ? options.getTopIconLabel : (workspace = {}) => workspace.title || workspace.id || "";

  function renderPlatformNavItem(workspace, activeWorkspaceId, extraClass = "", shortcut = false) {
    const label = getTopIconLabel(workspace);
    const isActive = workspace.id === activeWorkspaceId;
    const activeClass = isActive ? " is-active" : "";
    const destination = shortcut ? "data-sidebar-open" : "data-open-workspace";
    return `
          <button type="button" class="platform-nav-item${extraClass}${activeClass}" ${destination}="${escapeHtml(workspace.id)}" aria-label="${shortcut ? "Open " : ""}${escapeHtml(label)}"${isActive && !shortcut ? ' aria-current="page"' : ""}>
            <span class="platform-nav-icon" aria-hidden="true">${getTopIconSvg(workspace.id)}</span>
            <span class="platform-nav-text">
              <strong>${escapeHtml(label)}</strong>
              <small>${escapeHtml(workspace.meta)}</small>
            </span>
          </button>
        `;
  }

  function renderTopIconMenu({ workspaces = [], activeWorkspaceId = "", hasHomeNotification = false } = {}) {
    return workspaces
      .map((workspace) => {
        const isActive = workspace.id === activeWorkspaceId;
        const label = getTopIconLabel(workspace);
        const hasNotification = workspace.id === "home" && hasHomeNotification;
        return `
        <button
          type="button"
          class="top-icon-menu-item${isActive ? " is-active" : ""}${hasNotification ? " has-notification" : ""}"
          data-open-workspace="${escapeHtml(workspace.id)}"
          aria-label="${escapeHtml(hasNotification ? `${label}, new activity` : label)}"
        >
          <span class="top-icon-menu-graphic">${getTopIconSvg(workspace.id)}</span>
          <span class="top-icon-menu-label">${escapeHtml(label)}</span>
        </button>
      `;
      })
      .join("");
  }

  function renderSidebarPin(item, pins) {
    if (!canPinSidebarItem(item.id)) return "";
    const pinned = pins.includes(item.id);
    const label = `${pinned ? "Unpin" : "Pin"} ${getTopIconLabel(item)}`;
    return `<button type="button" class="sidebar-pin" data-sidebar-pin="${escapeHtml(item.id)}"
      aria-label="${escapeHtml(label)}" aria-pressed="${pinned}"${!pinned && pins.length >= sidebarPinLimit ? " disabled" : ""}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="m12 2.8 2.95 6 6.65.96-4.8 4.69 1.13 6.61L12 17.94l-5.93 3.12 1.13-6.61-4.8-4.69 6.65-.96z"/>
      </svg>
    </button>`;
  }

  function renderSidebarGroups(favorites, primaryWorkspaces, activeWorkspaceId) {
    const { all, pins, recent } = favorites;
    const sync = favorites.syncFailed ? "Sync pending · " : favorites.pending ? "Saving… · " : "";
    const recentMarkup = recent.length ? `
      <div class="sidebar-recent">
        <span>Recently opened</span>
        ${recent.map(item => `<button type="button" data-sidebar-open="${escapeHtml(item.id)}"
          aria-label="Reopen ${escapeHtml(getTopIconLabel(item))}">${escapeHtml(getTopIconLabel(item))}</button>`).join("")}
      </div>` : "";
    return `
      <div class="sidebar-group-heading">
        <strong>My sidebar</strong>
        <span role="status">${sync}${pins.length} / ${sidebarPinLimit} pinned</span>
      </div>
      ${recentMarkup}
      <div class="sidebar-groups">
        ${sidebarSections(all).map(([title, items]) => `
          <div class="sidebar-group" role="group" aria-label="${title}">
            <div class="sidebar-group-title">${title}</div>
            ${items.map(item => `
              <div class="sidebar-group-row">
                ${renderPlatformNavItem(item, activeWorkspaceId, " platform-nav-more-item", primaryWorkspaces.includes(item))}
                ${renderSidebarPin(item, pins)}
              </div>`).join("")}
          </div>`).join("")}
      </div>`;
  }

  function renderPlatformWorkspaceList({ primaryWorkspaces = [], overflowWorkspaces = [], activeWorkspaceId = "", favorites, canReviewCoaches } = {}) {
    const hasActiveOverflowWorkspace = overflowWorkspaces.some((workspace) => workspace.id === activeWorkspaceId);
    const overflowMarkup = overflowWorkspaces.length || favorites || canReviewCoaches
      ? `
        <details class="platform-nav-more">
          <summary class="platform-nav-item platform-nav-more-trigger${hasActiveOverflowWorkspace ? " is-active" : ""}" aria-label="More sections" title="More sections">
            <span class="platform-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <circle cx="5" cy="12" r="1.5"></circle>
                <circle cx="12" cy="12" r="1.5"></circle>
                <circle cx="19" cy="12" r="1.5"></circle>
              </svg>
            </span>
            <span class="platform-nav-text">
              <strong>More</strong>
              <small>Team, admin, identity</small>
            </span>
          </summary>
          <div class="platform-nav-more-menu${favorites ? " sidebar-favorites" : ""}" role="menu" aria-label="More platform sections">
            ${favorites ? renderSidebarGroups(favorites, primaryWorkspaces, activeWorkspaceId)
              : overflowWorkspaces.map((workspace) => renderPlatformNavItem(workspace, activeWorkspaceId, " platform-nav-more-item")).join("")}
            ${canReviewCoaches ? `<button type="button" class="platform-nav-item platform-nav-more-item" data-review-coaches aria-haspopup="dialog">
              <span class="platform-nav-icon" aria-hidden="true">${getTopIconSvg("season-review")}</span>
              <span class="platform-nav-text"><strong>Season Review · Coaches</strong></span>
            </button>` : ""}
          </div>
        </details>
      `
      : "";
    return `${primaryWorkspaces.map((workspace) => renderPlatformNavItem(workspace, activeWorkspaceId)).join("")}${overflowMarkup}`;
  }

  function renderWorkspaceList({ visibleWorkspaces = [], activeWorkspaceId = "", isPlatformNav = false, primaryWorkspaces = [], overflowWorkspaces = [], favorites, canReviewCoaches } = {}) {
    if (isPlatformNav) {
      return renderPlatformWorkspaceList({ primaryWorkspaces, overflowWorkspaces, activeWorkspaceId, favorites, canReviewCoaches });
    }
    return visibleWorkspaces
      .map((workspace) => {
        const activeClass = workspace.id === activeWorkspaceId ? " is-active" : "";
        return `
        <button type="button" class="workspace-nav-item${activeClass}" data-open-workspace="${workspace.id}">
          <div class="workspace-nav-head">
            <span class="workspace-nav-title">${escapeHtml(workspace.title)}</span>
            <span class="workspace-nav-status">${escapeHtml(workspace.status)}</span>
          </div>
          <span class="workspace-nav-meta">${escapeHtml(workspace.meta)}</span>
          <span class="workspace-nav-copy">${escapeHtml(workspace.description)}</span>
        </button>
      `;
      })
      .join("");
  }

  function renderWorkspaceQuickSwitchOptions(workspaces = []) {
    return workspaces
      .map((workspace) => `<option value="${escapeHtml(workspace.id)}">${escapeHtml(workspace.title)}</option>`)
      .join("");
  }

  return {
    renderWorkspaceIcon: getTopIconSvg,
    renderTopIconMenu,
    renderWorkspaceList,
    renderWorkspaceQuickSwitchOptions,
  };
}
