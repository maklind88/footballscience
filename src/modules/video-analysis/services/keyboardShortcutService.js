import { addClipToReviewSection } from "./reviewSessionService.js";
import { trimClipDraft } from "./timelineService.js";
import { findButtonByHotkey, shouldIgnoreShortcutTarget } from "./codingTemplateService.js";
import { codingHotkeyFromEvent, momentHotkeysForTemplate } from "./codingHotkeys.js";

export function handleVideoAnalysisShortcut(event, handlers = {}) {
  const {
    applyCodeButton,
    applyMomentAction,
    getCurrentMs,
    getState,
    root,
    saveDraftClip,
    togglePlayback,
    trimSelectedClipByKeyboard,
    update,
  } = handlers;
  if (!root || (event.target !== root.ownerDocument?.body && !root.contains(event.target))) return false;
  if (event.defaultPrevented || event.isComposing || event.altKey || (event.metaKey && event.ctrlKey)) return false;
  if (shouldIgnoreShortcutTarget(event.target)
    || event.target?.closest?.('dialog[open], [role="dialog"][aria-modal="true"]')) return false;
  const key = String(event.key || "");
  // Let the focused clip button activate natively instead of saving a new tag.
  if (key === "Enter" && event.target?.closest?.(".video-analysis-clip-block[data-video-analysis-seek]")) return false;
  const lowerKey = key.toLowerCase();
  const modified = event.metaKey || event.ctrlKey;
  if (modified && !event.shiftKey && lowerKey === "f") {
    event.preventDefault();
    root.querySelector('[data-video-analysis-filter="search"]')?.focus();
    return true;
  }
  if (modified && !event.shiftKey && lowerKey === "l") {
    event.preventDefault();
    const selectedClipId = getState().selectedClipId;
    if (selectedClipId) {
      update((state) => ({
        ...state,
        reviewSections: addClipToReviewSection(state.reviewSections, state.activeReviewSectionId, selectedClipId),
        message: "Clip added to review.",
      }));
    }
    return true;
  }
  if (modified && (lowerKey === "i" || lowerKey === "o")) {
    event.preventDefault();
    const deltaMs = lowerKey === "i"
      ? (event.shiftKey ? 1000 : -1000)
      : (event.shiftKey ? -1000 : 1000);
    trimSelectedClipByKeyboard?.({
      edge: lowerKey === "i" ? "start" : "end",
      deltaMs,
    });
    return true;
  }
  const hotkey = codingHotkeyFromEvent(event);
  const template = getState().template || {};
  const button = hotkey ? findButtonByHotkey(template, hotkey) : null;
  if (button) {
    event.preventDefault();
    event.stopPropagation?.();
    if (!event.repeat) applyCodeButton(button.id);
    return true;
  }
  const action = hotkey && Object.entries(momentHotkeysForTemplate(template))
    .find(([, binding]) => binding === hotkey)?.[0];
  if (action && applyMomentAction) {
    event.preventDefault();
    event.stopPropagation?.();
    if (!event.repeat) applyMomentAction(action);
    return true;
  }
  if (modified) return false;
  if (key === " ") {
    event.preventDefault();
    togglePlayback();
    return true;
  }
  if (lowerKey === "i" || lowerKey === "o") {
    event.preventDefault();
    const currentMs = getCurrentMs();
    update((state) => ({
      ...state,
      draft: { ...state.draft, [lowerKey === "i" ? "startMs" : "endMs"]: currentMs },
      codingSession: { ...(state.codingSession || {}), manualInMs: lowerKey === "i" ? currentMs : state.codingSession?.manualInMs },
    }));
    return true;
  }
  if (lowerKey === "p") {
    event.preventDefault();
    update((state) => {
      const players = state.players || [];
      if (!players.length) return state;
      const index = players.findIndex((player) => player.id === state.draft.playerId);
      const nextPlayer = players[(index + 1) % players.length];
      return { ...state, draft: { ...state.draft, playerId: nextPlayer.id } };
    });
    return true;
  }
  if (key === "Enter") {
    event.preventDefault();
    saveDraftClip();
    return true;
  }
  if (event.shiftKey && (key === "ArrowLeft" || key === "ArrowRight")) {
    event.preventDefault();
    update((state) => ({
      ...state,
      draft: trimClipDraft(state.draft, key === "ArrowLeft" ? "start" : "end", key === "ArrowLeft" ? -100 : 100),
    }));
    return true;
  }
  return false;
}
