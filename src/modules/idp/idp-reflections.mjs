import { escapeHtml } from "./idp-view-helpers.mjs";
import { formatPlayerReceiptTime, idpShareStatusScope } from "./idp-player-share-status.mjs";
import { canSharePlayerDevelopment } from "./idp-player-sharing.mjs";
import { appendFeedbackComposer, clipTime, contextLabel, renderReplies } from "./idp-feedback-thread.mjs";
import { observeReflectionPosters } from "./idp-reflection-posters.mjs";

export function renderPoster(entry, title, { inDialog = false } = {}) {
  const time = clipTime(entry.context.offsetMs);
  return `<button type="button" class="idp-reflection-poster" data-idp-feedback-entry="${escapeHtml(entry.id)}"
    data-idp-moment="${escapeHtml([entry.context.clipId, entry.context.sharedAt, entry.context.offsetMs].join("/"))}"
    aria-label="${escapeHtml(title)} · ${time}" ${inDialog ? 'aria-expanded="false"' : 'aria-haspopup="dialog"'}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="13" height="12" rx="2"/><path d="m15 10 7-4v12l-7-4"/></svg>
    <span aria-hidden="true">▶ ${time}</span>
  </button>`;
}

export function renderReflectionCard(entry, { focusLabel, clipLabel } = {}) {
  const { id, createdAt, message, context } = entry;
  const video = context?.kind === "video" && context.available === true;
  const contextText = video ? clipLabel?.(entry) || context.title || "Video" : contextLabel(context);
  const focus = focusLabel?.(entry);
  const replies = entry.replies?.length || 0;
  const thread = (!video && contextText) || replies
    ? `<button type="button" data-idp-feedback-entry="${escapeHtml(id)}" aria-haspopup="dialog" class="idp-reflection-context">
        ${escapeHtml([!video && contextText, replies && `${replies} ${replies === 1 ? "reply" : "replies"}`].filter(Boolean).join(" · "))}
      </button>` : "";
  return `<div class="idp-player-reflection">
    ${video ? renderPoster(entry, contextText) : ""}
    <div class="idp-reflection-body">
      <div class="idp-stream-heading">
        <span class="idp-reflection-label">
          <strong>${escapeHtml(focus || "FS Player")}</strong>${video ? `<span class="idp-reflection-context"> · ${escapeHtml(contextText)}</span>` : ""}
        </span>
        <time datetime="${escapeHtml(createdAt)}" title="${formatPlayerReceiptTime(createdAt)}">${formatPlayerReceiptTime(createdAt, { compact: true })}</time>
      </div>
      <p>${escapeHtml(message)}</p>
      ${thread}
      <div data-idp-reply-for="${escapeHtml(id)}"></div>
    </div>
  </div>`;
}

// Keep drafts and retry IDs inside this player's staff session, including when a
// focus filter temporarily removes the corresponding reflection from the DOM.
function createSession(runtime, scope) {
  const controller = new AbortController();
  const session = {
    scope, api: runtime.api, playerId: runtime.store.getState().ui.selectedPlayerId,
    signal: controller.signal, composers: new Map(), posters: new Map(),
    current: () => !controller.signal.aborted && runtime.playerFeedback?.scope === scope
      && idpShareStatusScope(runtime) === scope && canSharePlayerDevelopment(runtime.context)
      && runtime.context.canEdit?.() === true,
    dispose() {
      controller.abort();
      session.stopPosters?.();
      for (const { slot } of session.composers.values()) slot.remove();
      for (const { canvas } of session.posters.values()) canvas.remove();
      session.composers.clear();
      session.posters.clear();
    },
    update(entry) {
      if (!session.current()) return;
      const snapshot = runtime.playerFeedback;
      // A background read started before the confirmed reply can arrive later.
      snapshot.request?.abort();
      runtime.playerFeedback = {
        ...snapshot, request: null,
        entries: snapshot.entries.map(item => item?.id === entry.id ? entry : item),
      };
      runtime.paint(runtime);
    },
  };
  return session;
}

function mountComposer(host, entry, session) {
  let composer = session.composers.get(entry.id);
  if (!composer) {
    const slot = host.ownerDocument.createElement("div");
    slot.className = "idp-reflection-thread";
    appendFeedbackComposer(slot, entry, {
      api: session.api, playerId: session.playerId, signal: session.signal, update: session.update,
      current: () => session.current() && session.composers.get(entry.id) === composer,
    });
    composer = { slot, replies: entry.replies };
    session.composers.set(entry.id, composer);
  }
  if (composer.replies !== entry.replies) {
    renderReplies(composer.slot.querySelector(".idp-thread-replies"), entry.replies);
    composer.replies = entry.replies;
  }
  if (host.firstElementChild !== composer.slot) host.replaceChildren(composer.slot);
}

export function mountReflections(runtime, panel, scope) {
  let session = runtime.idpReflectionSession;
  const ready = panel && scope && runtime.playerFeedback?.scope === scope;
  if (session && (!ready || session.scope !== scope || !session.current())) {
    session.dispose();
    runtime.idpReflectionSession = null;
    session = null;
  }
  if (!ready) return;
  if (!session) {
    session = createSession(runtime, scope);
    if (!session.current()) return;
    runtime.idpReflectionSession = session;
  }
  if (session.panel === panel && session.entries === runtime.playerFeedback.entries) return;
  const entries = new Map(runtime.playerFeedback.entries.filter(item => item?.id).map(item => [item.id, item]));
  for (const id of session.composers.keys()) {
    if (!entries.has(id)) session.composers.delete(id);
  }
  for (const host of panel.querySelectorAll("[data-idp-reply-for]")) {
    const entry = entries.get(host.dataset.idpReplyFor);
    if (entry) mountComposer(host, entry, session);
  }
  if (session.panel !== panel) {
    session.stopPosters?.();
    session.stopPosters = observeReflectionPosters(panel, entries, session);
  }
  session.panel = panel;
  session.entries = runtime.playerFeedback.entries;
}
