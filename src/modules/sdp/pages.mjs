import { renderWorkspaceTopCardIdentity } from "../platform/workspace-top-card.mjs";
import { meetings } from "./meetings.mjs";
import { directory } from "./directory.mjs";
import { overview } from "./overview.mjs";
import { e, button, empty, filter, header, matches, search } from "./ui.mjs";
import { profileView } from "./profile.mjs";
import { icon, personBanner } from "./day-identity.mjs";
import { recap } from "./recap.mjs";

const tabs = { overview: "Today", staff: "Staff", meetings: "Conversations" };

export function renderHeader() {
  return `<header class="workspace-top-card">
    ${renderWorkspaceTopCardIdentity({ title: "Staff Development" })}
    <div class="workspace-top-card__actions sd-workspace-actions" hidden>
      <button type="button" data-action="page" data-ref="library" title="Competency Library"
        aria-label="Competency Library">${icon("book")}</button>
      <button type="button" data-action="refresh" aria-label="Refresh" title="Refresh">${icon("refresh")}</button>
    </div>
  </header>`;
}

function completed(model, row, meetingId) {
  const meeting = row?.plan.meetings.find(m => m.id === meetingId);
  const body = recap(model, row, meeting);
  return `<div class="sd-message" role="status"></div>
    <section class="sd-content" tabindex="-1">
      <div class="sd-sheet sd-recap">${body ? personBanner(row.staff, row.role) + body :
        `<div class="sd-recap-body"><h2>Conversation saved</h2><p>Open the profile to review the saved conversation.</p>
          <div class="sd-line sd-recap-actions">${button("refresh", "Refresh")}
          ${row ? button("person", "View profile", row.staff.id, "quiet") : ""}
          ${button("page", "Back to Today", "overview", "primary")}</div></div>`}
      </div>
    </section>`;
}

export function renderPage(model, state) {
  const { page, person, filters, paused } = state;
  const selected = model.rows.find(r => r.staff.id === person);
  if (page === "recap") return completed(model, selected, state.meetingId);
  const content = selected ? profileView(model, selected, filters)
    : page === "meetings" ? meetings(model, filters, Boolean(paused))
    : ({ overview, staff: directory, library })[page](model, filters);
  return `<div class="sd-nav">
      <nav aria-label="Staff Development">${Object.entries(tabs).map(([id, label]) =>
        `<button type="button" data-action="page" data-ref="${id}" ${page === id ? 'aria-current="page"' : ""}>${label}</button>`
      ).join("")}</nav>
      ${model.managed.length ? `<button type="button" data-action="observation" aria-label="Add observation" title="Add observation">
        ${icon("note")}<span>Add observation</span></button>` : ""}
    </div>
    ${paused ? `<div class="sd-line sd-paused"><div><strong>${e(paused.row.staff.name)} · Paused</strong>
      <small>Unsaved until you finish. Stay in SDP to keep this draft.</small></div>
      ${button("resumeConversation", "Resume conversation", "", "primary")}</div>` : ""}
    <div class="sd-message" role="status" aria-live="polite"></div>
    <section class="sd-content" tabindex="-1">${content}</section>`;
}

function library({ library, admin }, f) {
  const entries = library.competencies.filter(c => matches(f, c.name, c.definition, ...c.departments) &&
    (!f.category || f.category === c.category) && (!f.department || c.category === "Core" || c.departments.includes(f.department)));
  return `<h2>Competency Library</h2><div class="sd-tools sd-filters">${search("Find a competency", f)}
    ${filter("category", "Category", ["Core", "Professional"], f)}${filter("department", "Department", library.departments, f)}
    ${admin ? button("taxonomy", "Departments & roles") + button("competencyEdit", "New competency", "", "primary") : ""}</div>
    <section class="sd-panel">${["Core", "Professional"].map(category => {
      const list = entries.filter(c => c.category === category);
      if (!list.length) return "";
      return header(category + " Competencies") + list.map(c =>
        `<button type="button" class="sd-row" data-action="competency" data-ref="${e(c.id)}">
          <span><strong>${e(c.name)}</strong><span>${e(c.definition)}</span></span>
          <small>${e(c.departments.join(" · ") || "All departments")} ›</small></button>`).join("");
    }).join("") || empty("No competencies match your search.")}</section>`;
}
