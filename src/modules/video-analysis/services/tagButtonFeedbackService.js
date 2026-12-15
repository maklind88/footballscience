import { playerHeaderIcon } from "../components/playerHeaderIcons.js";
import { includeTagAuthor } from "../timeline/timeline.staff.js";

export const TAG_BUTTON_FEEDBACK_MS = 1400;

const now = () => performance.now();
const mediaKey = (state) => `${state.match?.id || ""}:${state.video?.id || ""}`;
const buttonFeedback = (state) => state.codingSession?.tagButtonFeedback || {};

function withButtonFeedback(state, tagButtonFeedback) {
  return { ...state, codingSession: { ...state.codingSession, tagButtonFeedback } };
}

export async function runTagButtonAction(store, key, action, clock = now) {
  const initial = store.getState();
  const scope = mediaKey(initial);
  const prior = buttonFeedback(initial)[key];
  if (prior?.pending && prior.scope === scope) return false;
  const pending = { pending: true, scope };
  store.update((state) => withButtonFeedback(key.startsWith("outcome:") ? state : includeTagAuthor(state),
    { ...buttonFeedback(state), [key]: pending }));

  let result;
  try {
    result = await action();
    return result;
  } finally {
    const state = store.getState();
    const feedback = buttonFeedback(state);
    // A response from a previous video must not clear a newer action.
    if (feedback[key] === pending) {
      const currentScope = mediaKey(state);
      const at = clock();
      const next = Object.fromEntries(Object.entries(feedback)
        .filter(([id, entry]) => id !== key && entry.scope === currentScope
          && (entry.pending || at - entry.at < TAG_BUTTON_FEEDBACK_MS)));
      const completed = result && !state.error && state.status === "ready" && currentScope === scope
        && key !== `code:${state.codingSession?.openTag?.buttonId}`;
      if (completed) next[key] = { at, scope };
      store.update((current) => withButtonFeedback(current, next));
    }
  }
}

export function renderTagButtonFeedback(state, key, at = now()) {
  const feedback = buttonFeedback(state)[key];
  if (!feedback || feedback.scope !== mediaKey(state)) return "";
  if (feedback.pending) return `<span class="video-analysis-tag-feedback" data-feedback-state="pending" aria-hidden="true">${playerHeaderIcon("clock")}</span>`;
  const elapsed = at - feedback.at;
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TAG_BUTTON_FEEDBACK_MS) return "";
  // A repaint resumes the original pulse instead of restarting it.
  return `<span class="video-analysis-tag-feedback" data-feedback-state="confirmed" aria-hidden="true" style="animation-duration:${TAG_BUTTON_FEEDBACK_MS}ms;animation-delay:-${Math.floor(elapsed)}ms">${playerHeaderIcon("check")}</span>`;
}
