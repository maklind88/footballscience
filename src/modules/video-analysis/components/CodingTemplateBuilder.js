import { canonicalCodingTargetField, groupCodingTemplateButtons } from "../services/codingTemplateService.js";
import { renderTagButtonFeedback } from "../services/tagButtonFeedbackService.js";
import { playerChoice, rosterButton, selectionControls } from "./PlayerSelection.js";
import { renderPlayerRoster } from "./PlayerRoster.js";
import { playerSelection } from "../services/trainingSession.js";
import { renderMiniGamePrincipleLauncher, renderMiniGamePrinciplePicker } from "./MiniGamePrinciplePicker.js";
import { renderPanelBuilderOverlay } from "./PanelBuilderOverlay.js";
import { renderTagPanelSelect } from "./TagPanelPicker.js";
import { savedTagPanels } from "../services/tagPanelCatalogService.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { ariaCodingHotkey, codingHotkeyIssue, formatCodingHotkey, isTagPanelGroup, momentHotkeysForTemplate } from "../services/codingHotkeys.js";
import { escapeHtml } from "./renderHelpers.js";
import { renderOutcomeTagLauncher, renderUnitLauncher, renderUnitPicker } from "./UnitOutcomeTags.js";

function secondsFromMs(value = 0, fallback = 15) {
  const seconds = Math.round(Number(value || 0) / 1000);
  return Number.isFinite(seconds) ? seconds : fallback;
}

function renderButton(item = {}, state = {}) {
  const active = state.codingSession?.openTag?.buttonId === item.id;
  const durationSeconds = secondsFromMs(item.defaultDurationMs ?? item.endOffsetMs ?? 15000);
  const behavior = item.buttonBehavior || "create_tag";
  const actionLabel = canonicalCodingTargetField(item.targetField || item.type) === "outcome" ? "sets clip outcome"
    : behavior === "create_tag" ? `creates ${durationSeconds} second tag` : behavior;
  const hotkey = codingHotkeyIssue(item.hotkey) ? "" : formatCodingHotkey(item.hotkey);
  const shortcut = ariaCodingHotkey(item.hotkey);
  return `
    <button type="button" class="video-analysis-code-button${active ? " is-active" : ""}${/^(CMD|CTRL)\+/.test(hotkey) ? " has-hotkey-chord" : ""}"
      data-video-analysis-code-button="${escapeHtml(item.id)}"
      style="--video-analysis-button-color: ${escapeHtml(item.color || "#143522")}"
      ${shortcut ? `aria-keyshortcuts="${escapeHtml(shortcut)}"` : ""}
      aria-label="${escapeHtml(`${item.label} ${actionLabel}`)}">
      <span class="video-analysis-code-button__label">${escapeHtml(item.label)}</span>
      ${hotkey ? `<span class="video-analysis-code-button__meta"><kbd>${escapeHtml(hotkey)}</kbd></span>` : ""}
      ${renderTagButtonFeedback(state, `code:${item.id}`)}
    </button>
  `;
}

function renderButtonGroup(group = "", buttons = [], state = {}, momentState = state) {
  const showHeading = group !== "Sub-phase";
  const gridTracks = [1, 2, 3, 4, 5, 6]
    .map(columns => {
      const rows = Math.max(1, Math.ceil(buttons.length / columns));
      const filledColumns = Math.max(1, Math.ceil(buttons.length / rows));
      return `--video-analysis-code-rows-${columns}: ${rows}; --video-analysis-code-cols-${columns}: ${filledColumns}`;
    })
    .join("; ");
  return `
    <section class="video-analysis-code-group" data-video-analysis-code-group="${escapeHtml(group)}" style="${gridTracks}"${showHeading ? "" : ` aria-label="${escapeHtml(group)}"`}>
      ${showHeading ? `<div class="video-analysis-code-group__header">
        <span>${escapeHtml(group)}</span>
      </div>` : ""}
      <div class="video-analysis-code-grid">
        ${buttons.map((item) => renderButton(item, state)).join("")}
      </div>
      ${showHeading ? "" : renderMomentTagLaunchers(momentState)}
    </section>
  `;
}

function playerDisplayName(player = {}) {
  return String(player.name || player.playerName || player.player_label || player.id || "").trim();
}

function playerInitials(player = {}) {
  const name = playerDisplayName(player);
  const number = String(player.number ?? "").trim();
  if (!name) return number || "P";
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}

function renderPlayerButton(player = {}, state = {}) {
  const id = String(player.id || player.playerId || player.player_id || "").trim();
  if (!id) return "";
  const name = playerDisplayName(player) || id;
  const number = String(player.number ?? "").trim();
  const position = String(player.position || "").trim();
  const numberText = number ? `<span class="video-analysis-player-tag-button__number">${escapeHtml(number)}</span>` : "";
  return `
    <button type="button" class="video-analysis-player-tag-button${number ? " has-number" : ""}"
      data-video-analysis-player-tag="${escapeHtml(id)}"
      title="${escapeHtml(`${name}${position ? ` - ${position}` : ""}`)}"
      ${playerChoice(state, id, (number ? "number " + number + ", " : "") + name)}>
      ${numberText}
      <span class="video-analysis-player-tag-button__initials">${escapeHtml(playerInitials(player))}</span>
      ${renderTagButtonFeedback(state, `player:${id}`)}
    </button>
  `;
}

function renderPlayersPanel(state = {}) {
  const players = Array.isArray(state.players) ? state.players : [];
  return `
    <section class="video-analysis-player-tag-panel" aria-label="Players">
      ${players.length ? selectionControls(state) : ""}
      ${players.length ? `
        <div class="video-analysis-player-tag-grid">
          ${players.map((player) => renderPlayerButton(player, state)).join("")}
        </div>
      ` : `
        <p class="video-analysis-player-tag-empty">No squad players available.</p>
      `}
    </section>
  `;
}

function renderMomentTagLaunchers(state = {}) {
  const hotkeys = momentHotkeysForTemplate(state.template);
  return `
    <section class="video-analysis-moment-tag-row" aria-label="Moment tags">
      ${renderMiniGamePrincipleLauncher(state, hotkeys.mg)}
      ${renderUnitLauncher(state, hotkeys.unit)}
      ${renderOutcomeTagLauncher(state, hotkeys)}
    </section>
  `;
}

export function renderCodingTemplateBuilder(state = {}) {
  const template = state.template || {};
  const editing = state.codingSession?.panelMode === "edit";
  const roster = rosterButton(state);
  if (roster && !editing && playerSelection(state).roster) {
    return renderPlayerRoster(state) + renderMiniGamePrinciplePicker(state) + renderUnitPicker(state);
  }
  const groups = groupCodingTemplateButtons(template).filter((group) => isTagPanelGroup(group.label));
  const groupEntries = groups.map((group) => [group.label, group.buttons]);
  const codingState = editing
    ? { ...state, codingSession: { ...(state.codingSession || {}), panelMode: "use" } }
    : state;
  return `
    <section class="video-analysis-template-builder is-coding${editing ? " has-edit-overlay" : ""}" data-video-analysis-code-window>
      <div class="video-analysis-panel-header">
        <div class="video-analysis-code-panel-identity">
          <p class="video-analysis-kicker">Code Window</p>
          ${savedTagPanels(state).length > 1 && !editing ? renderTagPanelSelect(state, "code") : `<h3>${escapeHtml(template.title || "Football Science Coding")}</h3>`}
        </div>
        <div class="video-analysis-template-actions">
          ${state.fsPlayer?.mode === "code" ? "" : roster}
          <button type="button" class="video-analysis-code-window-edit" data-video-analysis-panel-mode="edit" aria-haspopup="dialog" title="Edit tag panel">
            ${playerHeaderIcon("pencil")} Edit
          </button>
        </div>
      </div>
      <div class="video-analysis-template-scroll">
        ${groupEntries.map(([group, buttons]) => renderButtonGroup(group, buttons, codingState, state)).join("")}
        ${groupEntries.some(([group]) => group === "Sub-phase") ? "" : renderMomentTagLaunchers(state)}
        ${renderPlayersPanel(state)}
      </div>
    </section>
    ${editing ? renderPanelBuilderOverlay(state, groups) : ""}
    ${renderMiniGamePrinciplePicker(state)}
    ${renderUnitPicker(state)}
  `;
}
