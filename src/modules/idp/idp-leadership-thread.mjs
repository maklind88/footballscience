import { needsAnswer, renderConversation } from "./idp-leadership-panel.mjs";

function observeReflection(session, entry, target) {
  const doc = target?.ownerDocument;
  const Observer = doc?.defaultView?.IntersectionObserver;
  const lastPlayerMessage = entry.replies?.findLast(item => item.author === "player")?.id || entry.id;
  if (!Observer || entry.staffSeenAt || session.board.seen.has(lastPlayerMessage)) return;
  const observer = new Observer(entries => {
    if (doc.hidden || !session.current() || !target.isConnected) return;
    const visible = entries.some(item => item.isIntersecting && (item.intersectionRatio >= .5
      || item.intersectionRect.height >= doc.defaultView.innerHeight / 2));
    if (!visible) return;
    observer.disconnect();
    session.board.seen.add(lastPlayerMessage);
    session.api.markStaffPlayerFeedbackRead(session.profile.playerId, [entry.id]).catch(() => {
      session.board.seen.delete(lastPlayerMessage);
    });
  }, { threshold: [0, .02, .05, .1, .2, .3, .4, .5] });
  function observe() {
    observer.disconnect();
    if (!doc.hidden && session.current() && !session.board.seen.has(lastPlayerMessage)) observer.observe(target);
  }
  doc.addEventListener("visibilitychange", observe, { signal: session.signal });
  session.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  observe();
}

function bindComposer(session, entry, key) {
  const { board, profile, goal, panel, api } = session;
  const form = panel.querySelector(".idp-leader-composer");
  const input = form.querySelector("textarea");
  const send = form.querySelector("button");
  input.addEventListener("input", () => {
    send.disabled = !input.value.trim();
    if (input.value) board.drafts.set(key, { text: input.value });
    else board.drafts.delete(key);
    session.error("");
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const message = input.value.trim();
    if (!session.current() || send.disabled || !message || goal.completed) return;
    const previous = board.drafts.get(key)?.attempt;
    const attempt = previous?.message === message ? previous : { id: crypto.randomUUID(), parentId: entry.id, message };
    board.drafts.set(key, { text: input.value, attempt });
    await session.submit(async () => {
      const result = await api.replyToPlayerFeedback(profile.playerId, attempt, session.signal);
      if (result.entry?.id !== entry.id || !result.entry.replies?.some(reply =>
        reply.id === attempt.id && reply.author === "coach" && reply.message === message)) {
        throw new Error("Unconfirmed reply");
      }
      board.drafts.delete(key);
      board.threads.delete(session.key);
      return { message: "Reply sent.", id: goal.id };
    }, true);
  });
}

function showConversation(session, host, entries, entry, focus = false) {
  const { goal, board, profile } = session;
  const key = JSON.stringify([profile.playerId, goal.id, entry.id]);
  const draft = board.drafts.get(key);
  // A dropped response can still have reached the player. Never offer to send that reply again.
  if (draft?.attempt && entry.replies?.some(reply => reply.author === "coach" && reply.id === draft.attempt.id)) {
    board.drafts.delete(key);
  }
  host.innerHTML = renderConversation(session, entries, entry, board.drafts.get(key));
  const chooser = host.querySelector("[data-leader-thread]");
  const controller = new AbortController();
  chooser?.addEventListener("change", () => {
    const next = entries.find(item => item.id === chooser.value);
    if (!session.current() || board.saving || !next) return;
    controller.abort();
    board.threads.set(session.key, chooser.value);
    session.error("");
    showConversation(session, host, entries, next, true);
  });
  if (focus) chooser?.focus({ preventScroll: true });
  const messages = host.querySelectorAll(".idp-leader-message:not(.is-coach)");
  const chat = host.querySelector(".idp-leader-chat");
  chat.scrollTop = chat.scrollHeight;
  const signal = AbortSignal.any([session.signal, controller.signal]);
  observeReflection({ ...session, signal }, entry, messages[messages.length - 1]);
  if (!goal.completed) bindComposer(session, entry, key);
}

export async function mountConversation(session) {
  const { panel, profile, goal, api, board } = session;
  const host = panel.querySelector(".idp-leader-thread");
  if (!host) return;
  if (!goal.latestReflection?.id && !goal.nextReflection?.id) {
    host.textContent = goal.completed ? "No reflections." : "Waiting for the player’s first reflection.";
    return;
  }
  host.innerHTML = '<span role="status">Loading reflections…</span>';
  try {
    const data = await api.loadStaffPlayerFeedback(profile.playerId, session.signal, goal.id);
    if (!session.current()) return;
    const entries = data.feedback.filter(item => item.id && item.leadership === true
      && item.context?.kind === "goal" && item.context.goalId === goal.id);
    const choose = id => entries.find(entry => entry.id === id);
    const entry = choose(board.threads.get(session.key)) || choose(goal.nextReflection?.id)
      || entries.find(needsAnswer) || choose(goal.latestReflection?.id) || entries[0];
    if (!entry) throw new Error("Reflection unavailable");
    showConversation(session, host, entries, entry);
  } catch (error) {
    if (!session.current() || session.denied(error)) return;
    host.innerHTML = '<span role="alert">Could not load reflections.</span> <button type="button">Retry</button>';
    host.querySelector("button").addEventListener("click", () => {
      if (session.current()) void mountConversation(session);
    });
  }
}
