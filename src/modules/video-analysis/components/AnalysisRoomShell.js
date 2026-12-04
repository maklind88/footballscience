import { renderWorkspaceTopCardIdentity } from "../../platform/workspace-top-card.mjs";
import { renderClipLibrary } from "./ClipLibrary.js";
import { renderClipIntelligence } from "./ClipIntelligence.js";
import { renderPresentationModule } from "./PresentationModule.js";
import { escapeHtml } from "./renderHelpers.js";

const analysisRoomTabs = Object.freeze([
  { id: "overview", label: "Overview", icon: "overview" },
  { id: "fs-player", label: "FS Player", icon: "play" },
  { id: "team-performance", label: "Team Performance", icon: "numbers", disabled: true },
  { id: "presentation", label: "Playlists", icon: "presentation" },
  { id: "match-report", label: "Clip Library", icon: "report" },
  { id: "clip-intelligence", label: "Clip Intelligence", icon: "numbers" },
]);

const TEAM_PERFORMANCE_DASHBOARD_URL = "https://ncskunk-harris.github.io/Team_Match_Performance_Dashboard/";

const analysisRoomTabIcons = Object.freeze({
  overview: `
    <svg class="analysis-room-tab-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="4" y="5" width="7" height="6" rx="1.5"></rect>
      <rect x="13" y="5" width="7" height="6" rx="1.5"></rect>
      <rect x="4" y="13" width="7" height="6" rx="1.5"></rect>
      <rect x="13" y="13" width="7" height="6" rx="1.5"></rect>
    </svg>
  `,
  play: `
    <svg class="analysis-room-tab-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8"></circle>
      <path d="m10 8.5 6 3.5-6 3.5Z"></path>
    </svg>
  `,
  report: `
    <svg class="analysis-room-tab-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 4h7l3 3v13H7z"></path>
      <path d="M14 4v4h4"></path>
      <path d="M9.5 12h5"></path>
      <path d="M9.5 15.5h4"></path>
    </svg>
  `,
  numbers: `
    <svg class="analysis-room-tab-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M5 19V9"></path>
      <path d="M12 19V5"></path>
      <path d="M19 19v-7"></path>
      <path d="M4 19h16"></path>
    </svg>
  `,
  presentation: `
    <svg class="analysis-room-tab-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="5" y="6" width="14" height="12" rx="2"></rect>
      <path d="M8.5 10h7"></path>
      <path d="M8.5 14h4.5"></path>
    </svg>
  `,
});

function renderAnalysisRoomTabIcon(icon) {
  return analysisRoomTabIcons[icon] || analysisRoomTabIcons.overview;
}

function renderAnalysisRoomTabs(activeId = "fs-player") {
  return `
    <nav class="analysis-room-tabs workspace-top-card__actions" aria-label="Analysis Room sections">
      ${analysisRoomTabs.filter((tab) => tab.disabled !== true).map((tab) => {
        const active = tab.id === activeId;
        return `
          <button
            type="button"
            class="analysis-room-tab${active ? " is-active" : ""}"
            ${active ? `aria-current="page"` : ""}
            data-video-analysis-room-tab="${escapeHtml(tab.id)}"
          >
            ${renderAnalysisRoomTabIcon(tab.icon)}
            <span>${escapeHtml(tab.label)}</span>
          </button>
        `;
      }).join("")}
    </nav>
  `;
}

export function renderAnalysisRoomHeader(_context, activeTabId = "fs-player") {
  return `
    <header class="analysis-room-header workspace-top-card">
      ${renderWorkspaceTopCardIdentity({ title: "Analysis Room" })}
      ${renderAnalysisRoomTabs(activeTabId)}
    </header>
  `;
}

export function activeAnalysisRoomTab(state = {}) {
  if (state.view === "library") return "overview";
  const id = state.activeAnalysisRoomTab;
  return analysisRoomTabs.some(tab => !tab.disabled && tab.id === id && id !== "overview") ? id : "fs-player";
}

export function analysisRoomTabLabel(id) {
  return analysisRoomTabs.find(tab => tab.id === id)?.label || "FS Player";
}

export function renderPresentationWorkspace(state = {}) {
  return `<section class="video-analysis-presentation-workspace">${renderPresentationModule(state)}</section>`;
}

export function renderClipLibraryWorkspace(state = {}) {
  return `<section class="video-analysis-clip-library-workspace">${renderClipLibrary(state)}</section>`;
}

export function renderClipIntelligenceWorkspace(state = {}) {
  return renderClipIntelligence(state);
}

export function renderTeamPerformanceWorkspace() {
  return `
    <section class="analysis-room-team-performance-workspace" aria-label="Team Performance">
      <iframe
        class="analysis-room-team-performance-frame"
        title="Team Performance"
        src="${escapeHtml(TEAM_PERFORMANCE_DASHBOARD_URL)}"
        sandbox="allow-scripts allow-modals allow-same-origin"
        referrerpolicy="no-referrer"
        loading="lazy"
      ></iframe>
    </section>
  `;
}
