import { confirmPlatformAction } from "../../../core/platform-confirm-dialog.mjs";
import { momentHotkeyIssues } from "../services/codingHotkeys.js";
import {
  canArchiveTagPanel, codingSessionForTagPanel, createTagPanelDraft, savedTagPanels, selectTagPanel,
  tagPanelCatalog, tagPanelId, tagPanelNameIssue,
} from "../services/tagPanelCatalogService.js";

function preference(context) {
  const user = context.currentUser || context.user || context.getCurrentPlatformUser?.() || {};
  const userId = user.id || user.userId;
  const scope = user.teamId || user.team_id || user.organizationId || user.clubId;
  return userId && scope ? `football-fs-player-tag-panel-v1:${JSON.stringify([scope, userId])}` : "";
}

function panelPreference(context, id) {
  const key = preference(context);
  if (!key) return "";
  try {
    const storage = (context.win || window).sessionStorage;
    if (id !== undefined) storage.setItem(key, id);
    return storage.getItem(key) || "";
  } catch {
    return "";
  }
}

export function createTagPanelCatalogController({ store, repository, getContext, shouldLoadMetadata }) {
  let changing = false;
  let saving = false;
  const blocked = state => saving || Boolean(state.codingSession?.openTag);

  async function load({ silent = false } = {}) {
    const context = getContext();
    if (!shouldLoadMetadata(context, store.getState())) return;
    try {
      const payload = await repository.list(20);
      store.update(state => {
        if (state.codingSession?.templateDirty || blocked(state)) return state;
        const panels = tagPanelCatalog(payload.templates, state.template);
        const selected = panels.find(panel => tagPanelId(panel) === panelPreference(context)) || panels[0];
        return {
          ...state,
          template: selected,
          codingPanels: panels,
          codingSession: codingSessionForTagPanel(selected, state.codingSession),
          message: silent ? state.message : "Tag panel loaded.",
          error: silent ? state.error : "",
        };
      });
    } catch {
      if (!silent) store.setState({ error: "Could not load tag panels." });
    }
  }

  async function save() {
    const state = store.getState();
    if (changing || blocked(state) || !state.canEdit || !state.codingSession?.templateDirty || tagPanelNameIssue(state) || momentHotkeyIssues(state.template).size) return false;
    saving = true;
    const context = getContext();
    try {
      store.setState({ status: "saving-template", error: "", message: "" });
      const { template } = await repository.save(state.template);
      if (!tagPanelId(template)) throw new Error("The saved panel was not returned.");
      const panels = savedTagPanels(state);
      const previousId = tagPanelId(state.template);
      const exists = panels.some(panel => tagPanelId(panel) === previousId);
      const catalog = exists ? panels.map(panel => tagPanelId(panel) === previousId ? template : panel) : [...panels, template];
      panelPreference(context, tagPanelId(template));
      store.update(current => ({
        ...current,
        status: "ready",
        template,
        codingPanels: catalog,
        codingSession: {
          ...codingSessionForTagPanel(template, current.codingSession),
          templateDraftBaseId: "",
          templateDirty: false,
        },
        message: "Tag panel saved.",
        error: "",
      }));
      return true;
    } catch (error) {
      store.setState({ status: "error", message: "", error: error.message || "Could not save tag panel." });
      return false;
    } finally {
      saving = false;
    }
  }

  async function changePanel(intent, id = "") {
    const state = store.getState();
    const starting = intent === "new" || intent === "duplicate";
    const closingDraft = intent === "close";
    const currentId = tagPanelId(state.template);
    const baseId = state.codingSession?.templateDraftBaseId || currentId;
    if (changing || blocked(state) || (starting && !state.canEdit) || (intent === "select" && id === currentId)) return false;
    const panels = savedTagPanels(state);
    const base = panels.find(panel => tagPanelId(panel) === baseId);
    const next = starting ? null : panels.find(panel => tagPanelId(panel) === (closingDraft ? baseId : id));
    if (!starting && !next) return false;
    changing = true;
    const context = getContext();
    try {
      if (state.codingSession?.templateDirty && !await confirmPlatformAction({
        eyebrow: "Tag panels",
        title: "Discard unsaved panel changes?",
        message: "Unsaved changes to this tag panel will be lost.",
        confirmLabel: "Discard changes",
        win: context.win || window,
      })) return false;
      const current = store.getState();
      if (current.template !== state.template || blocked(current)) return false;
      const panel = starting ? createTagPanelDraft((context.win || window).crypto.randomUUID(), panels, intent === "duplicate" ? base : null) : next;
      if (!starting && !closingDraft) panelPreference(context, tagPanelId(panel));
      store.update(value => {
        const selection = selectTagPanel(value, panel, starting ? baseId : "");
        return {
          ...selection,
          codingPanels: panels,
          ...(closingDraft ? { codingSession: { ...selection.codingSession, panelMode: "use" } } : {}),
          error: "",
          message: "",
        };
      });
      return true;
    } finally {
      changing = false;
    }
  }

  async function archive() {
    const state = store.getState();
    if (changing || blocked(state) || !canArchiveTagPanel(state)) return false;
    const templateId = tagPanelId(state.template);
    const saved = savedTagPanels(state).find(panel => tagPanelId(panel) === templateId);
    if (!saved) return false;
    changing = true;
    const context = getContext();
    try {
      const confirmed = await confirmPlatformAction({
        eyebrow: "Tag panels",
        title: "Archive tag panel?",
        message: `Remove "${saved.title}" from the team's tag panels? Saved tags and playlists will not change.${state.codingSession?.templateDirty ? " Unsaved panel edits will be discarded." : ""}`,
        confirmLabel: "Archive panel",
        tone: "danger",
        win: context.win || window,
      });
      const current = store.getState();
      if (!confirmed || current.template !== state.template || blocked(current) || !canArchiveTagPanel(current)) return false;
      saving = true;
      store.setState({ status: "archiving-template", message: "", error: "" });
      const { archivedId } = await repository.archive(templateId);
      if (archivedId !== templateId) throw new Error("Could not confirm that the tag panel was archived.");
      const panels = tagPanelCatalog(savedTagPanels(store.getState()).filter(panel => tagPanelId(panel) !== templateId));
      const fallback = panels.find(panel => panel.isDefault) || panels[0];
      panelPreference(context, tagPanelId(fallback));
      store.update(value => ({
        ...selectTagPanel(value, fallback),
        codingPanels: panels,
        status: "ready",
        message: "Tag panel archived.",
        error: "",
      }));
      return true;
    } catch (error) {
      store.setState({ status: "error", error: error.message || "Could not archive tag panel.", message: "" });
      return false;
    } finally {
      saving = false;
      changing = false;
    }
  }

  return { archive, changePanel, load, save };
}
