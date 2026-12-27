import { escapeHtml } from "./idp-view-helpers.mjs";
import { feedbackMediaSource } from "./idp-feedback-media.mjs";

export function clipTime(ms) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
}

export function contextLabel(context) {
  if (context?.kind === "video") {
    const label = `${context.title || "Video"} · ${clipTime(context.offsetMs)}`;
    return context.available ? label : `${label} · Unavailable`;
  }
  if (context?.kind === "goal") return `Goal · ${context.title || "Development goal"}`;
  if (context?.kind === "week") return `Week of ${context.weekStart}`;
  return "";
}

export function renderFeedbackThreadLink(entry) {
  const context = contextLabel(entry.context);
  const count = entry.replies?.length;
  if (!context && !count) return "";
  const replies = count ? `${count} ${count === 1 ? "reply" : "replies"}` : "Reply";
  const play = entry.context?.kind === "video" && entry.context.available;
  return `<button type="button" class="idp-thread-link" data-idp-feedback-entry="${escapeHtml(entry.id)}">
    ${play ? '<span aria-hidden="true">▶</span> ' : ""}${escapeHtml([context, replies].filter(Boolean).join(" · "))}
  </button>`;
}

function stopVideo(video) {
  video.pause();
  video.removeAttribute("src");
  video.load();
  video.remove();
}

function addVideo(card, entry, session) {
  const doc = card.ownerDocument;
  const host = doc.createElement("div");
  host.className = "idp-thread-video";
  const play = doc.createElement("button");
  play.type = "button";
  play.className = "idp-thread-link";
  play.textContent = `▶  ${contextLabel(entry.context)}`;
  const status = doc.createElement("span");
  status.setAttribute("aria-live", "polite");
  host.append(play, status);
  card.append(host);

  play.addEventListener("click", async () => {
    if (!session.current() || play.disabled) return;
    session.stopPlayback();
    const request = new AbortController();
    session.stopPlayback = () => {
      request.abort();
      const video = host.querySelector("video");
      if (video) stopVideo(video);
      play.disabled = false;
      status.textContent = "";
    };
    const current = () => session.current() && !request.signal.aborted;
    const unavailable = () => {
      if (!current()) return;
      session.stopPlayback();
      status.textContent = "Video unavailable. Check your access or try again.";
    };
    status.textContent = "Opening video…";
    play.disabled = true;
    try {
      const result = await session.api.openStaffFeedbackVideo(session.playerId, entry.id, request.signal);
      if (!current()) return;
      if (result.offsetMs !== entry.context.offsetMs || !result.url) return unavailable();
      const source = await feedbackMediaSource(result.url, request.signal);
      if (!current()) return request.abort();
      const video = doc.createElement("video");
      video.setAttribute("aria-label", contextLabel(entry.context));
      video.controls = true;
      video.playsInline = true;
      video.preload = "auto";
      video.addEventListener("error", unavailable, { once: true });
      video.addEventListener("loadedmetadata", () => {
        if (!current()) return;
        video.currentTime = Math.min(result.offsetMs / 1000, video.duration);
        status.textContent = "";
        play.disabled = false;
        video.play().catch(() => {
          if (current()) status.textContent = "Press play to continue from this moment.";
        });
      }, { once: true });
      video.addEventListener("playing", () => { if (current()) status.textContent = ""; });
      host.append(video);
      video.src = source;
    } catch {
      unavailable();
    }
  });
}

export function renderReplies(container, replies = []) {
  const doc = container.ownerDocument;
  container.replaceChildren(...replies.map(reply => {
    const item = doc.createElement("div");
    item.className = "idp-thread-reply";
    const label = doc.createElement("strong");
    label.textContent = reply.author === "coach" ? "Coach" : "Player";
    const time = doc.createElement("time");
    time.dateTime = reply.createdAt;
    time.textContent = new Date(reply.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
    const text = doc.createElement("p");
    text.textContent = reply.message;
    item.append(label, time, text);
    return item;
  }));
}

export function appendFeedbackThread(card, entry, session) {
  const doc = card.ownerDocument;
  const context = contextLabel(entry.context);
  if (entry.context?.kind === "video" && entry.context.available) addVideo(card, entry, session);
  else if (context) {
    const label = doc.createElement("strong");
    label.textContent = context;
    card.append(label);
  }
  appendFeedbackComposer(card, entry, session);
}

export function appendFeedbackComposer(card, entry, session, { inline = false } = {}) {
  const doc = card.ownerDocument;
  const replies = doc.createElement("div");
  replies.className = "idp-thread-replies";
  renderReplies(replies, entry.replies);
  const composer = doc.createElement("details");
  composer.className = "idp-thread-composer";
  composer.innerHTML = `<summary>${inline ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6 4 12l6 6M4 12h10c4 0 6 2 6 6"/></svg>' : ""}Reply</summary>
    <form>
      <textarea rows="2" required maxlength="1200" aria-label="Reply to player" placeholder="Write a reply…"></textarea>
      ${inline ? '<button type="button">Cancel</button>' : ""}
      <button type="submit">Send reply</button>
    </form>`;
  const form = composer.querySelector("form");
  const input = form.querySelector("textarea");
  const submit = form.querySelector("[type=submit]");
  const cancel = form.querySelector("[type=button]");
  const status = doc.createElement("span");
  status.setAttribute("aria-live", "polite");
  let attempt;
  if (inline) {
    composer.addEventListener("toggle", () => {
      if (composer.open && !input.readOnly && composer.isConnected) input.focus({ preventScroll: true });
    });
    cancel.addEventListener("click", () => {
      form.reset();
      status.textContent = "";
      composer.open = false;
      composer.querySelector("summary").focus({ preventScroll: true });
    });
    input.addEventListener("input", () => { status.textContent = ""; });
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const message = input.value.trim();
    if (!session.current() || !form.isConnected || submit.disabled || !message) return;
    if (attempt?.message !== message) attempt = { id: crypto.randomUUID(), message, parentId: entry.id };
    submit.disabled = input.readOnly = true;
    if (cancel) cancel.disabled = true;
    status.textContent = "Sending…";
    try {
      const result = await session.api.replyToPlayerFeedback(session.playerId, attempt, session.signal);
      if (!session.current()) return;
      if (result.entry?.id !== entry.id || !result.entry.replies?.some(reply =>
        reply.id === attempt.id && reply.author === "coach" && reply.message === message)) {
        throw new Error("Unconfirmed reply");
      }
      renderReplies(replies, result.entry.replies);
      session.update(result.entry);
      attempt = undefined;
      form.reset();
      composer.open = false;
      if (!inline || composer.contains(doc.activeElement)) composer.querySelector("summary").focus({ preventScroll: true });
      status.textContent = "Reply sent";
    } catch {
      if (session.current()) status.textContent = "Could not confirm your reply. Try again.";
    } finally {
      submit.disabled = input.readOnly = false;
      if (cancel) cancel.disabled = false;
    }
  });
  card.append(replies, composer, status);
}
