import { canArchiveTagPanel, savedTagPanels, tagPanelId } from "../services/tagPanelCatalogService.js";
import { escapeHtml } from "./renderHelpers.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";

export function renderTagPanelSelect(state, surface) {
  const selectedId = tagPanelId(state.template);
  const panels = savedTagPanels(state);
  const drafting = Boolean(state.codingSession?.templateDraftBaseId);
  const locked = ["saving-template", "archiving-template"].includes(state.status) || Boolean(state.codingSession?.openTag);
  return `<select class="video-analysis-tag-panel-select" aria-label="Tag panel"
    data-video-analysis-select-tag-panel="${surface}" data-tag-editor-focus="select-panel"${locked ? " disabled" : ""}>
    ${drafting ? `<option value="${escapeHtml(selectedId)}" selected>Unsaved panel</option>` : ""}
    ${panels.map(panel => `<option value="${escapeHtml(tagPanelId(panel))}"${tagPanelId(panel) === selectedId ? " selected" : ""}>${escapeHtml(panel.title)}</option>`).join("")}
  </select>`;
}

export function renderTagPanelActions(state, locked) {
  return `<div class="video-analysis-tag-panel-picker__actions">
      <button type="button" data-video-analysis-create-tag-panel="new" data-tag-editor-focus="new-panel"${locked ? " disabled" : ""}>${playerHeaderIcon("plus")} New panel</button>
      <button type="button" data-video-analysis-create-tag-panel="duplicate" data-tag-editor-focus="duplicate-panel" aria-label="Duplicate" title="Duplicate panel"${locked || state.codingSession?.templateDraftBaseId ? " disabled" : ""}>${playerHeaderIcon("copy")}</button>
      ${canArchiveTagPanel(state) ? `<button type="button" data-video-analysis-archive-tag-panel data-tag-editor-focus="archive-panel" aria-label="Archive panel" title="Archive panel"${locked ? " disabled" : ""}>${playerHeaderIcon("archive")}</button>` : ""}
  </div>`;
}
