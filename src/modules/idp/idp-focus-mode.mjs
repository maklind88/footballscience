import { activeProfileFocuses } from "./domain/idp-focus-selection.mjs";
import { linkedFocusItems } from "./idp-focus-overview.mjs";
import { clipTitle, formatClipTime } from "./idp-clip-bank-renderer.mjs";

// One set of links drives the shortcuts, weekly rows and both streams. The
// editor's selectedFocusId can change without silently changing this filter.
export function developmentView(detail, ui) {
  const focuses = activeProfileFocuses(detail);
  const selected = focuses.find(focus => focus.id === ui.focusModeId);
  const links = new Map(focuses.map(focus => [focus.id, linkedFocusItems(detail, focus.id)]));
  const visible = selected ? [selected] : focuses;
  const goals = visible.flatMap(focus => links.get(focus.id).goal);
  const observations = selected ? { ...detail, evidence: links.get(selected.id).observation } : detail;
  return { focuses, selected, links, goals, observations };
}

export function reflectionView(view, feedback) {
  const byClip = new Map();
  const byGoal = new Map();
  const labelFor = new Map();
  for (const focus of view.focuses) {
    const { goal, clip } = view.links.get(focus.id);
    for (const item of goal) byGoal.set(item.id, [focus]);
    for (const item of clip) {
      if (!item.clipInstanceId) continue;
      const matches = byClip.get(item.clipInstanceId) || [];
      if (!matches.includes(focus)) matches.push(focus);
      byClip.set(item.clipInstanceId, matches);
      labelFor.set(item.clipInstanceId, item);
    }
  }
  // A weekly reflection has no focus. A public clipId is an asset ID, never a
  // clipInstanceId. Only the authorized staff response can connect the two.
  function matches({ context }) {
    if (context?.available !== true) return [];
    if (context.kind === "goal") return byGoal.get(context.goalId) || [];
    if (context.kind === "video") return byClip.get(context.clipInstanceId) || [];
    return [];
  }
  const scoped = Boolean(view.selected);
  return {
    feedback: scoped ? { ...feedback, entries: (feedback.entries || []).filter(entry => entry && matches(entry).includes(view.selected)) } : feedback,
    options: {
      scoped,
      focusLabel: entry => scoped ? view.selected.title : matches(entry).map(focus => focus.title).join(" · "),
      clipLabel(entry) {
        const clip = labelFor.get(entry.context?.clipInstanceId);
        return clip ? `${clipTitle(clip)} · ${formatClipTime(clip.startMs)}` : "";
      },
    },
  };
}

export function renderModeSwitch(view) {
  if (!view?.focuses.length) return "";
  return `<div class="idp-focus-mode" role="group" aria-label="IDP view">
    <button type="button" data-idp-mode="overview" aria-pressed="${!view.selected}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/></svg>Overview
    </button>
    <button type="button" data-idp-mode="focus" aria-pressed="${!!view.selected}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/><circle cx="12" cy="12" r="3"/></svg>Focus mode
    </button>
  </div>`;
}

export function handleFocusMode(event, runtime) {
  const button = event?.target?.closest?.("[data-idp-mode]");
  if (!button || !runtime) return false;
  event.preventDefault();
  const { ui, playerDetail } = runtime.store.getState();
  const root = runtime.context.ui.idpWorkspace;
  if (!root.contains(button) || !playerDetail || ui.selectedPlayerId !== playerDetail.profile?.playerId
    || ui.actionMode || ui.profileView !== "development" || ui.clipPreviewOpen) return true;
  const { idpMode, focusId } = button.dataset;
  const active = activeProfileFocuses(playerDetail);
  const target = active.find(item => item.id === (focusId || ui.focusModeId || ui.selectedFocusId)) || active[0];
  if (!target || (focusId && focusId !== target.id)) return true;
  const reset = idpMode === "overview" || (focusId && ui.focusModeId === focusId);
  runtime.store.setState({ ui: {
    focusModeId: reset ? "" : target.id, selectedFocusId: target.id,
    observationType: "", expandedFocusId: "", error: "", message: "",
  } });
  const controls = root.querySelectorAll("[data-idp-mode]");
  [...controls].find(item => item.dataset.idpMode === idpMode && item.dataset.focusId === focusId)?.focus({ preventScroll: true });
  return true;
}
