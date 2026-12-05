import { createDefaultCodingTemplate } from "./codingTemplateService.js";

export const tagPanelId = panel => String(panel?.databaseId || panel?.id || "");
const normalizedName = value => String(value || "").trim().replace(/\s+/g, " ").toLowerCase();

export function canArchiveTagPanel(state) {
  const panel = state.template;
  return Boolean(state.canEdit && panel?.databaseId && panel.isDefault === false
    && panel.settings?.customTagPanel === true && !state.codingSession?.templateDraftBaseId);
}

export function savedTagPanels(state) {
  return state.codingPanels?.length ? state.codingPanels : state.template ? [state.template] : [];
}

export function tagPanelCatalog(records, fallback = createDefaultCodingTemplate()) {
  const panels = (Array.isArray(records) ? records : []).filter(panel => tagPanelId(panel) && Array.isArray(panel.buttons));
  return panels.some(panel => panel.isDefault || !panel.settings?.customTagPanel) ? panels : [fallback, ...panels];
}

export function tagPanelNameIssue(state) {
  const name = normalizedName(state.template?.title);
  if (!name) return "Enter a panel name.";
  if (savedTagPanels(state).some(panel => tagPanelId(panel) !== tagPanelId(state.template) && normalizedName(panel.title) === name)) {
    return "A tag panel already has this name.";
  }
  return "";
}

export function createTagPanelDraft(id, panels, source) {
  const original = source ? structuredClone(source) : createDefaultCodingTemplate();
  const base = source ? `${String(source.title || "Tag panel").slice(0, 165)} copy` : "Untitled panel";
  let title = base;
  const names = new Set(panels.map(panel => normalizedName(panel.title)));
  for (let suffix = 2; names.has(normalizedName(title)); suffix += 1) title = `${base} ${suffix}`;
  return {
    ...original,
    id,
    databaseId: "",
    title,
    isDefault: false,
    settings: { ...original.settings, customTagPanel: true },
    buttons: source ? original.buttons.map(({ databaseId, ...button }) => button) : [],
    links: source ? original.links || [] : [],
  };
}

export function codingSessionForTagPanel(template, current = {}) {
  return {
    ...current,
    mode: template.defaultMode || current.mode || "instant",
    defaultClipDurationMs: Number(template.defaultClipDurationMs || current.defaultClipDurationMs || 15000),
    preRollMs: Number(template.preRollMs || 0),
    postRollMs: Number(template.postRollMs || template.defaultClipDurationMs || current.postRollMs || 15000),
  };
}

export function selectTagPanel(state, panel, draftBaseId = "") {
  return {
    ...state,
    template: panel,
    codingSession: {
      ...codingSessionForTagPanel(panel, state.codingSession),
      templateDraftBaseId: draftBaseId,
      templateDirty: Boolean(draftBaseId),
      templateBuilder: {},
      activeButtonId: "",
      manualInMs: null,
      openTag: null,
    },
  };
}
