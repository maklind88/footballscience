import { appendFeedbackThread } from "./idp-feedback-thread.mjs";
import { mountReflections } from "./idp-reflections.mjs";
import { canSharePlayerDevelopment } from "./idp-player-sharing.mjs";
import { idpShareStatusScope } from "./idp-player-share-status.mjs";

const formatDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "America/New_York" });
const triggerSelector = "[data-idp-staff-player-feedback]";

export function renderStaffPlayerFeedbackButton() {
  return `<button type="button" class="idp-feedback-icon-button" data-idp-staff-player-feedback aria-label="Player feedback">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M5.5 17.5c1.5-1.7 2-3.1 2-5.5V9a4.5 4.5 0 0 1 9 0v3c0 2.4.5 3.8 2 5.5ZM10.3 20a2.2 2.2 0 0 0 3.4 0"></path>
    </svg>
    <span class="idp-feedback-tooltip" aria-hidden="true">Player feedback</span>
  </button>`;
}

function feedbackButton(runtime) {
  return runtime.context.ui.idpWorkspace?.querySelector?.(triggerSelector);
}

function updateUnreadBadge(button, unread) {
  if (!button) return;
  const state = unread === true ? "true" : "false";
  if (button.dataset.idpFeedbackUnread === state) return;
  button.dataset.idpFeedbackUnread = state;
  if (unread) button.setAttribute("aria-description", "Unread player feedback.");
  else button.removeAttribute("aria-description");
  button.querySelector(".idp-feedback-tooltip").textContent = unread ? "Unread player feedback" : "Player feedback";
}

export async function syncStaffPlayerFeedbackStatus(runtime, { refresh = false } = {}) {
  const button = feedbackButton(runtime);
  const scope = idpShareStatusScope(runtime);
  mountReflections(runtime, button?.closest?.(".idp-player-reflections"), scope);
  let state = runtime.staffFeedbackStatus;
  if (!button || !scope) {
    state?.request?.abort();
    runtime.staffFeedbackStatus = null;
    return;
  }
  if (state?.scope !== scope) {
    state?.request?.abort();
    state = { scope, unread: null, checked: false, request: null, acknowledgement: null };
    runtime.staffFeedbackStatus = state;
  }
  updateUnreadBadge(button, state.unread);
  if ((!refresh && state.checked) || state.request || state.acknowledgement) return;
  state.checked = true;
  const request = new AbortController();
  state.request = request;
  try {
    const result = await runtime.api.loadStaffPlayerFeedbackStatus(selectedProfile(runtime).playerId, request.signal);
    if (state === runtime.staffFeedbackStatus && state.request === request
      && scope === idpShareStatusScope(runtime) && typeof result.hasUnread === "boolean") {
      state.unread = result.hasUnread;
      updateUnreadBadge(feedbackButton(runtime), state.unread);
    }
  } catch {
    // Leave the last confirmed badge visible until the next status check.
  } finally {
    if (state.request === request) state.request = null;
  }
}

async function acknowledgeFeedback(runtime, scope, playerId, ids) {
  const state = runtime.staffFeedbackStatus;
  if (!ids.length || state?.scope !== scope) return false;
  const current = () => state === runtime.staffFeedbackStatus && scope === idpShareStatusScope(runtime);
  state.request?.abort();
  state.request = null;
  const acknowledgement = Promise.resolve(state.acknowledgement).catch(() => {}).then(() => {
    if (current()) return runtime.api.markStaffPlayerFeedbackRead(playerId, ids);
  });
  state.acknowledgement = acknowledgement;
  try {
    const result = await acknowledgement;
    if (current() && state.acknowledgement === acknowledgement && typeof result?.hasUnread === "boolean") {
      state.unread = result.hasUnread;
      updateUnreadBadge(feedbackButton(runtime), state.unread);
      if (!state.unread) {
        const { win, currentUser, team } = runtime.context;
        win.dispatchEvent(new CustomEvent("idp:player-feedback-read", {
          detail: { playerId, userId: currentUser?.id || currentUser?.userId, teamId: team?.id || currentUser?.teamId },
        }));
      }
    }
    return typeof result?.hasUnread === "boolean";
  } catch {
    // The badge stays unread when its receipt could not be saved.
    return false;
  } finally {
    if (state.acknowledgement === acknowledgement) state.acknowledgement = null;
  }
}

function selectedProfile(runtime) {
  const { ui, playerDetail } = runtime.store.getState();
  return playerDetail?.profile?.playerId === ui.selectedPlayerId ? playerDetail.profile : null;
}

function feedbackCard(doc, entry, session) {
  const card = doc.createElement("li");
  card.className = "idp-share-preview";
  const date = doc.createElement("time");
  date.dateTime = entry.createdAt;
  date.textContent = formatDate.format(new Date(entry.createdAt));
  const message = doc.createElement("p");
  message.textContent = entry.message;
  card.append(date, message);
  appendFeedbackThread(card, entry, session);
  return card;
}

export function handleIdpStaffPlayerFeedbackClick(event, runtime) {
  const trigger = event?.target?.closest?.(`${triggerSelector}, [data-idp-feedback-entry]`);
  if (!trigger) return false;
  const profile = selectedProfile(runtime);
  if (!profile) return true;
  event.preventDefault();

  const doc = trigger.ownerDocument;
  const dialog = doc.createElement("dialog");
  dialog.className = "idp-action-dialog idp-share-dialog idp-staff-feedback-dialog";
  dialog.setAttribute("aria-labelledby", "idp-staff-feedback-title");
  dialog.innerHTML = `
    <header>
      <div>
        <h2 id="idp-staff-feedback-title">Player feedback</h2>
        <span data-player-feedback-name></span>
      </div>
      <button type="button" class="idp-dialog-close" aria-label="Close" autofocus>×</button>
    </header>
    <p class="idp-share-feedback" role="status"></p>
    <ul class="idp-staff-feedback-list" aria-label="Submitted feedback" hidden></ul>
    <button type="button" class="idp-share-record-button" data-player-feedback-retry hidden>Try again</button>
  `;
  dialog.querySelector("[data-player-feedback-name]").textContent = profile.playerName || "Selected player";
  const status = dialog.querySelector("[role=status]");
  const list = dialog.querySelector("ul");
  const retry = dialog.querySelector("[data-player-feedback-retry]");
  const scope = idpShareStatusScope(runtime);
  const matchesContext = () => idpShareStatusScope(runtime) === scope
    && canSharePlayerDevelopment(runtime.context);
  const controller = new AbortController();
  const selectedId = trigger.dataset.idpFeedbackEntry;
  const session = {
    api: runtime.api, playerId: profile.playerId, signal: controller.signal,
    current: () => dialog.open && !controller.signal.aborted && matchesContext(),
    stopPlayback() {},
    update(entry) {
      if (runtime.playerFeedback?.scope !== scope) return;
      runtime.playerFeedback.entries = runtime.playerFeedback.entries.map(item => item.id === entry.id ? entry : item);
      runtime.paint(runtime);
    },
  };
  const cards = new Map();
  const acknowledged = new Set();
  let retryAcknowledgement;
  const canObserve = () => dialog.open && doc.visibilityState === "visible" && matchesContext();
  const Observer = doc.defaultView?.IntersectionObserver;
  const observer = Observer ? new Observer(async (entries) => {
    if (!canObserve()) return;
    // A long reflection may never fit half its height in the dialog. Require half
    // of the card or half a dialog of actual content, whichever fits first.
    const visible = entries.filter(({ target, isIntersecting, intersectionRatio, intersectionRect }) =>
      isIntersecting && (intersectionRatio >= .5 || intersectionRect.height >= dialog.clientHeight / 2)
      && cards.has(target) && !acknowledged.has(cards.get(target)));
    if (!visible.length) return;
    const ids = visible.map(({ target }) => cards.get(target));
    ids.forEach((id) => acknowledged.add(id));
    if (await acknowledgeFeedback(runtime, scope, profile.playerId, ids)) {
      visible.forEach(({ target }) => observer.unobserve(target));
    } else {
      ids.forEach((id) => acknowledged.delete(id));
      if (canObserve() && retryAcknowledgement === undefined) {
        retryAcknowledgement = setTimeout(() => {
          retryAcknowledgement = undefined;
          observeCards();
        }, 15000);
      }
    }
  }, { threshold: [0, .01, .02, .04, .08, .16, .25, .375, .5] }) : null;

  function observeCards() {
    observer?.disconnect();
    if (!observer || !canObserve()) return;
    for (const [card, id] of cards) {
      if (!acknowledged.has(id)) observer.observe(card);
    }
  }

  async function load() {
    status.textContent = "Loading player feedback…";
    retry.hidden = true;
    try {
      const result = await runtime.api.loadStaffPlayerFeedback(profile.playerId, controller.signal);
      if (!dialog.open || !matchesContext()) return;
      cards.clear();
      const entries = selectedId ? result.feedback.filter(entry => entry.id === selectedId) : result.feedback;
      for (const entry of entries) cards.set(feedbackCard(doc, entry, session), entry.id);
      list.replaceChildren(...cards.keys());
      list.hidden = !entries.length;
      status.textContent = entries.length ? "" : selectedId ? "This reflection is unavailable." : "The player hasn’t submitted feedback yet.";
      if (selectedId) {
        list.querySelector(".idp-thread-video button")?.click();
        const composer = list.querySelector(".idp-thread-composer");
        if (composer) composer.open = true;
      }
      observeCards();
    } catch {
      if (!dialog.open || !matchesContext()) return;
      status.textContent = "Could not load player feedback.";
      retry.hidden = false;
    }
  }

  const unsubscribe = runtime.store.subscribe(() => {
    if (matchesContext()) return;
    list.replaceChildren();
    dialog.close();
  });
  dialog.addEventListener("close", () => {
    session.stopPlayback();
    controller.abort();
    clearTimeout(retryAcknowledgement);
    observer?.disconnect();
    doc.removeEventListener("visibilitychange", observeCards);
    unsubscribe();
    dialog.remove();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  }, { once: true });
  dialog.querySelector("[aria-label=Close]").addEventListener("click", () => dialog.close());
  retry.addEventListener("click", () => void load());
  doc.addEventListener("visibilitychange", observeCards);
  doc.body.append(dialog);
  dialog.showModal();
  void load();
  return true;
}
