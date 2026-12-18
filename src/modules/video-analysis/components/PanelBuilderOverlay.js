import { templateHotkeyIssues } from "../services/codingTemplateService.js";
import { formatCodingHotkey, momentHotkeyActions, momentHotkeyIssues, momentHotkeysForTemplate } from "../services/codingHotkeys.js";
import { escapeHtml } from "./renderHelpers.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { renderTagPanelPicker } from "./TagPanelPicker.js";
import { tagPanelNameIssue } from "../services/tagPanelCatalogService.js";

const behaviorOptions = [
  ["create_tag", "Standard tag"],
  ["toggle_duration", "Duration tag"],
  ["label_current", "Label selected"],
  ["descriptor", "Descriptor label"],
  ["player_tag", "Player label"],
];

const targetFieldOptions = [
  ["tags", "Tag"],
  ["phase", "Phase"],
  ["subPhase", "Sub-phase"],
  ["outcome", "Outcome"],
  ["unit", "Unit"],
  ["pitchZone", "Pitch zone"],
  ["pressure", "Pressure"],
  ["decision", "Decision"],
  ["execution", "Execution"],
  ["playerId", "Player"],
];

const colorPresets = [
  ["#1f5eff", "Blue"],
  ["#0f8a63", "Green"],
  ["#d97706", "Amber"],
  ["#7c3aed", "Purple"],
  ["#dc2626", "Red"],
  ["#334155", "Slate"],
];

function secondsFromMs(value = 0, fallback = 15) {
  const seconds = Math.round(Number(value || 0) / 1000);
  return Number.isFinite(seconds) ? seconds : fallback;
}

function leadSecondsFromMs(value = 0) {
  return Math.max(0, -secondsFromMs(value, 0));
}

function behaviorOptionList(selected = "") {
  return behaviorOptions
    .map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`)
    .join("");
}

function targetFieldOptionList(selected = "") {
  return targetFieldOptions
    .map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`)
    .join("");
}

function behaviorMetaLabel(behavior = "create_tag", durationSeconds = 15) {
  if (behavior === "toggle_duration") return "toggle";
  if (behavior === "label_current") return "label";
  if (behavior === "descriptor") return "descriptor";
  if (behavior === "player_tag") return "player";
  return `${durationSeconds}s`;
}

function renderCodeButtonPreview(item = {}) {
  const durationSeconds = secondsFromMs(item.defaultDurationMs ?? item.endOffsetMs ?? 15000);
  const behavior = item.buttonBehavior || "create_tag";
  return `
    <div
      class="video-analysis-code-button"
      style="--video-analysis-button-color: ${escapeHtml(item.color || "#143522")}"
    >
      <span class="video-analysis-code-button__label">${escapeHtml(item.label)}</span>
      <span class="video-analysis-code-button__meta">
        <small>${escapeHtml(behaviorMetaLabel(behavior, durationSeconds))}</small>
        ${item.hotkey ? `<kbd>${escapeHtml(formatCodingHotkey(item.hotkey))}</kbd>` : ""}
      </span>
    </div>
  `;
}

function renderMomentHotkeys(template, issues) {
  const keys = momentHotkeysForTemplate(template, issues);
  return `
    <section class="video-analysis-builder-moment-hotkeys" aria-labelledby="tag-editor-moment-hotkeys">
      <h3 id="tag-editor-moment-hotkeys">Moment hotkeys</h3>
      ${momentHotkeyActions.map(([action, label]) => {
        const issue = issues.get(action);
        const value = issue ? template.settings?.momentHotkeys?.[action] : keys[action];
        return `
          <div>
            <label>
              <span>${label}</span>
              <input type="text" maxlength="40" autocomplete="off" spellcheck="false"
                data-video-analysis-moment-hotkey="${action}" value="${escapeHtml(formatCodingHotkey(value))}" placeholder="None"${issue ? ` aria-invalid="true" aria-describedby="tag-editor-moment-warning-${action}"` : ""}>
            </label>
            ${issue ? `<span id="tag-editor-moment-warning-${action}" class="video-analysis-hotkey-warning">${escapeHtml(issue)}</span>` : ""}
          </div>
        `;
      }).join("")}
    </section>`;
}

function renderGroupReorderList(groups, selectedGroup, builder, selectedId) {
  const index = groups.findIndex(group => group.label === selectedGroup);
  return `
    <section class="video-analysis-panel-builder-column video-analysis-panel-builder-groups" aria-labelledby="tag-editor-groups">
      <div class="video-analysis-builder-column-head">
        <h3 id="tag-editor-groups">Groups</h3>
        ${groups.length > 1 ? `<div class="video-analysis-editor-actions" role="group" aria-label="Reorder selected group">
          ${renderBuilderGroupMoveButton(selectedGroup, -1, index <= 0)}
          ${renderBuilderGroupMoveButton(selectedGroup, 1, index >= groups.length - 1)}
        </div>` : ""}
      </div>
      <div class="video-analysis-builder-list" data-video-analysis-template-group-list data-tag-editor-scroll="groups">
        ${groups.map(group => `
          <article
            class="video-analysis-builder-group-card${group.label === selectedGroup ? " is-active" : ""}"
            draggable="true"
            data-video-analysis-template-drag-group="${escapeHtml(group.label)}"
            data-video-analysis-template-drop-group="${escapeHtml(group.label)}"
          >
            <button type="button" data-video-analysis-template-select-group="${escapeHtml(group.label)}"
              aria-pressed="${group.label === selectedGroup}" data-tag-editor-focus="group-select:${escapeHtml(group.label)}">
              ${groups.length > 1 ? playerHeaderIcon("gripVertical") : ""}
              <strong>${escapeHtml(group.label)}</strong>
              <span aria-label="${group.buttons.length} buttons">${group.buttons.length}</span>
            </button>
          </article>
        `).join("")}
      </div>
      <div class="video-analysis-builder-new-group">
        <label>
          <span>New group</span>
          <input type="text" data-video-analysis-template-builder-field="newGroupName" value="${escapeHtml(builder.newGroupName || "")}" placeholder="Group name">
        </label>
        <button type="button" data-video-analysis-add-button-group aria-label="Add group" title="Add group"${builder.newGroupName?.trim() ? "" : " disabled"}>${playerHeaderIcon("plus")}</button>
      </div>
      <div class="fs-panel-preview" data-tag-editor-scroll="preview" role="group" aria-label="Panel preview">
        ${groups.flatMap(group => group.buttons).map(item => `<button type="button"
          data-panel-preview-id="${escapeHtml(item.id)}" data-tag-editor-focus="preview:${escapeHtml(item.id)}"
          aria-pressed="${item.id === selectedId}" style="--tint:${/^#[a-f0-9]{6}$/i.test(item.color) ? item.color : "#53677a"}">
          ${escapeHtml(item.label)}${item.hotkey ? `<kbd>${escapeHtml(formatCodingHotkey(item.hotkey))}</kbd>` : ""}
        </button>`).join("")}
      </div>
    </section>
  `;
}

function renderBuilderGroupMoveButton(groupLabel, direction, disabled = false) {
  const directionLabel = direction < 0 ? "up" : "down";
  return `
    <button
      type="button"
      class="video-analysis-builder-card-action-icon"
      data-video-analysis-template-move-group="${escapeHtml(groupLabel)}:${escapeHtml(String(direction))}"
      data-tag-editor-focus="group-move:${directionLabel}"
      aria-label="Move ${escapeHtml(groupLabel)} ${directionLabel}"
      title="Move ${directionLabel}"
      ${disabled ? "disabled" : ""}
    >
      ${playerHeaderIcon(direction < 0 ? "chevronUp" : "chevronDown")}
    </button>
  `;
}

function renderButtonReorderList(group, selectedButtonId, template, momentIssues) {
  const count = group.buttons?.length || 0;
  return `
    <section class="video-analysis-panel-builder-column video-analysis-panel-builder-buttons" aria-labelledby="tag-editor-buttons">
      <div class="video-analysis-builder-column-head">
        <div class="video-analysis-builder-heading">
          <h3 id="tag-editor-buttons">Tag buttons</h3>
          <p>${escapeHtml(group.label || "Custom")} &middot; ${count} ${count === 1 ? "button" : "buttons"}</p>
        </div>
        <button type="button" class="video-analysis-builder-add-button" data-video-analysis-add-code-button-group="${escapeHtml(group.label || "Custom")}">${playerHeaderIcon("plus")} Add button</button>
      </div>
      <div class="video-analysis-builder-list" data-video-analysis-template-button-list="${escapeHtml(group.label || "Custom")}" data-tag-editor-scroll="buttons">
        ${(group.buttons || []).map(item => `
          <article
            class="video-analysis-code-button-editor${item.id === selectedButtonId ? " is-active" : ""}"
            draggable="true"
            data-video-analysis-template-drag-button="${escapeHtml(item.id)}"
            data-video-analysis-template-drop-button="${escapeHtml(group.label || "Custom")}:${escapeHtml(item.id)}"
          >
              <button
                type="button"
                class="video-analysis-builder-button-card"
                style="--video-analysis-button-color: ${escapeHtml(item.color || "#143522")}"
                data-video-analysis-template-select-button="${escapeHtml(item.id)}"
                data-tag-editor-focus="button:${escapeHtml(item.id)}"
                aria-pressed="${item.id === selectedButtonId}"
              >
                ${playerHeaderIcon("gripVertical")}
                <span class="video-analysis-builder-button-color" aria-hidden="true"></span>
                <strong>${escapeHtml(item.label)}</strong>
                ${item.hotkey ? `<kbd>${escapeHtml(formatCodingHotkey(item.hotkey))}</kbd>` : ""}
              </button>
          </article>
        `).join("")}
        ${count ? "" : `<p class="video-analysis-builder-empty" data-video-analysis-template-drop-button-empty="${escapeHtml(group.label || "Custom")}">No tag buttons</p>`}
      </div>
      ${renderMomentHotkeys(template, momentIssues)}
    </section>
  `;
}

function renderBuilderActionButton({ id, action, value = "", label, title, icon, disabled = false }) {
  const attribute = action === "move-button"
    ? `data-video-analysis-template-move-button="${escapeHtml(id)}:${escapeHtml(value)}"`
    : action === "duplicate-code-button"
      ? `data-video-analysis-duplicate-code-button="${escapeHtml(id)}"`
      : `data-video-analysis-remove-code-button="${escapeHtml(id)}"`;
  return `
    <button
      type="button"
      class="video-analysis-code-button-editor__icon"
      ${attribute}
      data-tag-editor-focus="${escapeHtml(`${action}:${value}`)}"
      aria-label="${escapeHtml(label)}"
      title="${escapeHtml(title)}"
      ${disabled ? "disabled" : ""}
    >
      ${playerHeaderIcon(icon)}
    </button>
  `;
}

function renderSelectedButtonActions(item, buttons) {
  const index = buttons.indexOf(item);
  return `<div class="video-analysis-editor-actions" role="group" aria-label="Actions for ${escapeHtml(item.label)}">
    ${renderBuilderActionButton({ id: item.id, action: "move-button", value: "-1", label: `Move ${item.label} up`, title: "Move up", icon: "chevronUp", disabled: index <= 0 })}
    ${renderBuilderActionButton({ id: item.id, action: "move-button", value: "1", label: `Move ${item.label} down`, title: "Move down", icon: "chevronDown", disabled: index >= buttons.length - 1 })}
    ${renderBuilderActionButton({ id: item.id, action: "duplicate-code-button", label: `Duplicate ${item.label}`, title: "Duplicate", icon: "copy" })}
    ${renderBuilderActionButton({ id: item.id, action: "remove-code-button", label: `Archive ${item.label}`, title: "Archive", icon: "archive" })}
  </div>`;
}

function renderButtonInspector(state, selectedButton, buttons) {
  if (!selectedButton) {
    return `
      <section class="video-analysis-panel-builder-column video-analysis-panel-builder-inspector">
        <div class="video-analysis-builder-column-head"><h3>Button settings</h3></div>
        <p class="video-analysis-builder-empty">No button selected</p>
      </section>
    `;
  }
  const issues = templateHotkeyIssues(state.template || {}, selectedButton.id);
  const durationSeconds = secondsFromMs(selectedButton.defaultDurationMs, 15);
  const leadSeconds = leadSecondsFromMs(selectedButton.startOffsetMs);
  const endAfterClickSeconds = secondsFromMs(selectedButton.endOffsetMs, durationSeconds);
  return `
    <section class="video-analysis-panel-builder-column video-analysis-panel-builder-inspector" aria-labelledby="tag-editor-settings">
      <div class="video-analysis-builder-column-head" tabindex="-1">
        <h3 id="tag-editor-settings">Button settings</h3>
        ${renderSelectedButtonActions(selectedButton, buttons)}
      </div>
      <div class="video-analysis-builder-settings" data-tag-editor-scroll="settings">
      <div class="video-analysis-builder-preview">
        <p class="video-analysis-kicker">Preview</p>
        ${renderCodeButtonPreview(selectedButton)}
      </div>
      <fieldset class="video-analysis-builder-fields">
        <legend>Appearance</legend>
        <div class="video-analysis-button-editor-grid video-analysis-button-editor-grid--identity">
        <label>Button name<input type="text" data-video-analysis-button-field="${escapeHtml(selectedButton.id)}:label" value="${escapeHtml(selectedButton.label)}"></label>
        <label>Hotkey<input type="text" maxlength="40" autocomplete="off" spellcheck="false" data-video-analysis-button-field="${escapeHtml(selectedButton.id)}:hotkey" value="${escapeHtml(formatCodingHotkey(selectedButton.hotkey))}"${issues.length ? ' aria-invalid="true" aria-describedby="tag-editor-hotkey-warning"' : ""}></label>
        </div>
      ${issues.length ? `<div id="tag-editor-hotkey-warning" class="video-analysis-hotkey-warning">${issues.map((issue) => `<span>${escapeHtml(issue.message)}</span>`).join("")}</div>` : ""}
      <div class="video-analysis-builder-colors">
        <span>Button color</span>
        <div class="video-analysis-color-presets" role="group" aria-label="Button color">
        ${colorPresets.map(([color, label]) => `
          <button
            type="button"
            class="${selectedButton.color === color ? "is-active" : ""}"
            style="--video-analysis-preset-color:${escapeHtml(color)}"
            title="${escapeHtml(label)}"
            aria-label="${escapeHtml(label)}"
            aria-pressed="${selectedButton.color === color}"
            data-tag-editor-focus="color:${escapeHtml(color)}"
            data-video-analysis-button-color-preset="${escapeHtml(selectedButton.id)}:${escapeHtml(color)}"
          ></button>
        `).join("")}
        </div>
      </div>
      </fieldset>
      <fieldset class="video-analysis-builder-fields">
        <legend>Tag behavior</legend>
        <div class="video-analysis-button-editor-grid video-analysis-button-editor-grid--behavior">
          <label>Behavior<select data-video-analysis-button-field="${escapeHtml(selectedButton.id)}:buttonBehavior">${behaviorOptionList(selectedButton.buttonBehavior || "create_tag")}</select></label>
          <label>Applies to<select data-video-analysis-button-field="${escapeHtml(selectedButton.id)}:targetField">${targetFieldOptionList(selectedButton.targetField || selectedButton.type || "tags")}</select></label>
          <label class="video-analysis-builder-field-wide">Exclusive group<input type="text" maxlength="120" data-video-analysis-button-field="${escapeHtml(selectedButton.id)}:exclusiveGroupKey" value="${escapeHtml(selectedButton.exclusiveGroupKey || "")}" placeholder="Optional"></label>
        </div>
      </fieldset>
      <fieldset class="video-analysis-builder-fields">
        <legend>Clip timing</legend>
        <div class="video-analysis-button-editor-grid video-analysis-button-editor-grid--timing">
          <label>Default length (s)<input type="number" min="1" max="900" step="1" data-video-analysis-button-ms-field="${escapeHtml(selectedButton.id)}:defaultDurationMs" value="${escapeHtml(durationSeconds)}"></label>
          <label>Before click (s)<input type="number" min="0" max="120" step="1" data-video-analysis-button-ms-field="${escapeHtml(selectedButton.id)}:startOffsetMs:lead" value="${escapeHtml(leadSeconds)}"></label>
          <label>After click (s)<input type="number" min="1" max="900" step="1" data-video-analysis-button-ms-field="${escapeHtml(selectedButton.id)}:endOffsetMs" value="${escapeHtml(endAfterClickSeconds)}"></label>
        </div>
      </fieldset>
      </div>
    </section>
  `;
}

export function renderPanelBuilderOverlay(state = {}, groups = []) {
  const template = state.template || {};
  const builder = state.codingSession?.templateBuilder || {};
  const selectedGroup = groups.some((group) => group.label === builder.selectedGroup)
    ? builder.selectedGroup
    : groups[0]?.label || "Custom";
  const selectedGroupModel = groups.find((group) => group.label === selectedGroup) || groups[0] || { label: "Custom", buttons: [] };
  const selectedButton = selectedGroupModel.buttons?.find((item) => item.id === builder.selectedButtonId)
    || selectedGroupModel.buttons?.[0]
    || null;
  const dirty = Boolean(state.codingSession?.templateDirty);
  const saving = state.status === "saving-template";
  const archiving = state.status === "archiving-template";
  const busy = saving || archiving;
  const momentIssues = momentHotkeyIssues(template);
  const nameIssue = tagPanelNameIssue(state);
  const locked = busy || Boolean(state.codingSession?.openTag);
  const saveDisabled = locked || !dirty || Boolean(nameIssue || momentIssues.size);
  return `
    <div class="video-analysis-template-overlay" data-video-analysis-template-overlay>
      <div class="video-analysis-template-overlay__backdrop" data-video-analysis-panel-mode="use" aria-hidden="true"></div>
      <section class="video-analysis-template-overlay__panel" role="dialog" aria-modal="true" aria-labelledby="tag-editor-title" tabindex="-1">
        <header class="video-analysis-template-overlay__header">
          <div class="video-analysis-template-overlay__header-main">
            <h2 id="tag-editor-title">Tag panel editor</h2>
          </div>
          <label class="video-analysis-template-title-field">
            <span>Panel name</span>
            <input type="text" maxlength="180" data-video-analysis-template-field="title" value="${escapeHtml(template.title ?? "")}"${busy ? " disabled" : ""}${nameIssue ? ' aria-invalid="true" aria-describedby="tag-editor-name-issue"' : ""}>
          </label>
          <span class="video-analysis-editor-status" role="status"${dirty ? " data-video-analysis-template-dirty" : ""}>${archiving ? "Archiving..." : saving ? "Saving..." : dirty ? "Unsaved changes" : "Saved"}</span>
          <button type="button" class="video-analysis-template-save" data-video-analysis-save-template data-tag-editor-focus="save" ${saveDisabled ? "disabled" : ""}>Save panel</button>
          <button type="button" class="video-analysis-template-close" data-video-analysis-panel-mode="use" data-tag-editor-focus="close" aria-label="Close panel editor" title="Close panel editor"${archiving ? " disabled" : ""}>${playerHeaderIcon("x")}</button>
          ${state.status === "error" && state.error ? `<p class="video-analysis-editor-error" role="alert">${escapeHtml(state.error)}</p>` : ""}
          ${nameIssue ? `<p id="tag-editor-name-issue" class="video-analysis-editor-error">${escapeHtml(nameIssue)}</p>` : ""}
        </header>
        ${renderTagPanelPicker(state, locked)}
        <div class="video-analysis-template-overlay__body" data-tag-editor-scroll="body"${busy ? " inert" : ""}>
          ${renderGroupReorderList(groups, selectedGroup, builder, selectedButton?.id)}
          ${renderButtonReorderList(selectedGroupModel, selectedButton?.id || "", template, momentIssues)}
          ${renderButtonInspector(state, selectedButton, selectedGroupModel.buttons || [])}
        </div>
      </section>
    </div>
  `;
}
