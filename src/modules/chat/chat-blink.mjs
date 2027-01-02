import { createDashboardChatBlinkComposer } from "./chat-blink-composer.mjs";

const photoSeconds = 5;
const cameraIcon = '<path d="M3 8a2 2 0 0 1 2-2h3l2-3h4l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="3.7"/>';
const videoIcon = '<rect x="2" y="5" width="14" height="14" rx="3"/><path d="m16 10 6-4v12l-6-4"/>';

export function renderBlink(message, isOwn, escapeHtml) {
  const blink = message.metadata?.blink;
  if (!blink || !["photo", "video"].includes(blink.kind) || message.status === "deleted") return "";
  const expired = Date.parse(blink.expiresAt) <= Date.now();
  const state = expired ? "expired" : isOwn ? "sent" : blink.state || "unknown";
  const label = {
    ready: "Open Blink", sent: "Blink sent", expired: "Blink expired",
    opened: "Blink opened", gone: "Blink unavailable", unknown: "Blink unavailable",
  }[state] || "Blink unavailable";
  const available = state === "ready";
  const kind = blink.kind === "video" ? "Video" : "Photo";
  return `<button type="button" class="dashboard-chat-blink-card" data-blink-thread="${escapeHtml(blink.threadId || "")}" data-dashboard-chat-open-blink="${escapeHtml(message.id)}"
    ${available ? 'aria-haspopup="dialog"' : "disabled"} aria-label="${label}, ${kind}${available ? ", view once" : ""}">
    <svg aria-hidden="true" class="dashboard-chat-blink-icon" viewBox="0 0 24 24">${blink.kind === "video" ? videoIcon : cameraIcon}</svg>
    <span>${label}<small>${kind}${available ? " · View once" : ""}</small></span>
    ${available ? '<svg aria-hidden="true" viewBox="0 0 20 20"><path d="m8 5 5 5-5 5"/></svg>' : ""}
  </button>`;
}

function senderLabel(button) {
  let article = button.closest(".dashboard-chat-message");
  while (article?.classList.contains("is-grouped-with-previous")) article = article.previousElementSibling;
  return article?.querySelector(".dashboard-chat-author strong")?.textContent.trim() || "Blink";
}

function startPhotoTimer(session, onEnd) {
  const timer = session.dialog.querySelector('[role="timer"]');
  const seconds = timer.querySelector("span");
  const start = performance.now();
  seconds.textContent = photoSeconds;
  timer.style.setProperty("--blink-duration", `${photoSeconds}s`);
  timer.hidden = false;
  session.ticker = setInterval(() => {
    const remaining = Math.ceil(photoSeconds - (performance.now() - start) / 1000);
    if (remaining > 0 && remaining !== Number(seconds.textContent)) seconds.textContent = remaining;
  }, 150);
  session.timeout = setTimeout(onEnd, photoSeconds * 1000);
}

// A history GET can finish after the view-once claim. Keep only recent
// terminal decisions in this tab, scoped to the recipient and conversation.
export function createBlinkViewReceipts(getContext, getThreadId) {
  const receipts = new Map();
  const key = (context, databaseId, id) => JSON.stringify([
    context.userId, context.organizationId, context.teamId, context.threadId, databaseId, id,
  ]);
  return {
    remember(context, databaseId, id, state) {
      if (!context.userId || !databaseId || !id || !["opened", "gone"].includes(state)) return;
      receipts.set(key(context, databaseId, id), state);
      if (receipts.size > 128) receipts.delete(receipts.keys().next().value);
    },
    reconcile(message) {
      const blink = message?.metadata?.blink;
      if (blink?.state !== "ready" || !receipts.size || message.status === "deleted") return message;
      const context = getContext(message.threadId);
      const state = receipts.get(key(context, blink.threadId || getThreadId(message.threadId), message.id));
      if (!state) return message;
      return { ...message, metadata: { ...message.metadata, blink: { ...blink, state } } };
    },
  };
}

export function createChatBlinkRuntime({ getContext, isCurrent, getThreadId, getToken, restoreFocus, onSent, markViewed, notify }) {
  let view;
  const receipts = createBlinkViewReceipts(getContext, getThreadId);
  const attemptIds = new WeakMap();
  function current(context) {
    return isCurrent(context) && context.databaseId === getThreadId(context.threadId);
  }
  async function request(context, body, signal) {
    const token = await getToken();
    if (!token || !current(context)) throw Error("Conversation changed");
    return fetch("/api/chat", {
      method: "POST", cache: "no-store", signal,
      headers: { Authorization: `Bearer ${token}`, ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }) },
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  }
  const composer = createDashboardChatBlinkComposer({
    isCurrent: current, restoreFocus,
    async send(context, file) {
      if (!attemptIds.has(file)) attemptIds.set(file, crypto.randomUUID());
      const data = new FormData();
      data.append("action", "sendBlink");
      data.append("clientMessageId", attemptIds.get(file));
      data.append("threadId", context.databaseId);
      data.append("file", file);
      const response = await request(context, data, AbortSignal.timeout(45000));
      const payload = await response.json();
      if (!response.ok || !payload.ok || !payload.message) throw Error("Blink unavailable");
      if (current(context)) onSent(context.threadId, payload.message);
    },
  });

  function dismiss() {
    if (!view) return;
    const { dialog, media, url, abort, ticker, timeout } = view;
    view = null;
    clearInterval(ticker);
    clearTimeout(timeout);
    abort.abort();
    if (media) {
      media.onload = media.onended = media.onplaying = media.onerror = null;
      media.pause?.();
      media.removeAttribute("src");
      media.load?.();
    }
    if (url) URL.revokeObjectURL(url);
    dialog.close();
    dialog.remove();
  }

  async function open(context, button) {
    if (view || button.disabled) return;
    const dialog = document.createElement("dialog");
    dialog.className = "dashboard-chat-blink-viewer";
    dialog.setAttribute("aria-label", "Blink");
    dialog.innerHTML = `<header>
        <strong></strong>
        <div role="timer" aria-label="Seconds remaining" hidden>
          <svg viewBox="0 0 44 44" aria-hidden="true">
            <circle cx="22" cy="22" r="19" opacity=".25"/>
            <circle cx="22" cy="22" r="19" pathLength="100" stroke-dasharray="100" transform="rotate(-90 22 22)"/>
          </svg><span></span>
        </div>
        <button type="button" aria-label="Close Blink"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 5l14 14M19 5 5 19"/></svg></button>
      </header>
      <p role="status">Opening Blink…</p><button type="button" hidden>Play video</button>`;
    dialog.querySelector("strong").textContent = senderLabel(button);
    const status = dialog.querySelector("p");
    const play = dialog.lastElementChild;
    const session = { context, dialog, abort: new AbortController() };
    view = session;
    dialog.querySelector("header button").onclick = dismiss;
    dialog.onclose = () => { if (view === session) dismiss(); };
    document.body.append(dialog);
    dialog.showModal();
    try {
      const threadId = button.dataset.blinkThread || context.databaseId;
      const messageId = button.dataset.dashboardChatOpenBlink;
      const response = await request(context, { action: "openBlink", threadId, messageId }, session.abort.signal);
      if (view !== session || !current(context)) return;
      if (response.status === 410 || response.ok) {
        const state = response.ok ? "opened" : "gone";
        receipts.remember(context, threadId, messageId, state);
        button.disabled = true;
        markViewed(messageId, state);
      }
      if (response.status === 410) {
        status.textContent = "This Blink is no longer available.";
        return;
      }
      if (!response.ok) throw Error();
      const file = await response.blob();
      if (view !== session || !current(context)) return;
      const video = file.type.startsWith("video/");
      session.url = URL.createObjectURL(file);
      const media = session.media = document.createElement(video ? "video" : "img");
      media.oncontextmenu = event => event.preventDefault();
      media.onerror = () => {
        if (view !== session) return;
        media.hidden = true;
        status.hidden = false;
        play.hidden = true;
        status.textContent = "This device couldn’t display the Blink.";
      };
      dialog.append(media);
      if (video) {
        status.hidden = true;
        media.playsInline = true;
        media.onended = () => { if (view === session) dismiss(); };
        media.onplaying = () => { play.hidden = true; };
        play.onclick = () => media.play().catch(media.onerror);
        media.src = session.url;
        await media.play().catch(() => { if (view === session && !media.error) play.hidden = false; });
      } else {
        media.alt = "Blink photo";
        media.hidden = true;
        media.onload = () => {
          if (view !== session) return;
          if (!current(context)) return dismiss();
          status.hidden = true;
          media.hidden = false;
          startPhotoTimer(session, () => { if (view === session) dismiss(); });
        };
        media.src = session.url;
      }
    } catch {
      if (view === session) status.textContent = "Couldn’t open this Blink.";
    }
  }

  window.addEventListener("pagehide", dismiss);
  return {
    reconcile: receipts.reconcile,
    handleClick(target) {
      const trigger = target.closest("[data-dashboard-chat-blink], [data-dashboard-chat-open-blink]");
      if (!trigger) return false;
      const context = getContext();
      context.databaseId = getThreadId(context.threadId);
      if (!current(context) || !context.databaseId) notify("Wait for this chat to connect before using Blink.");
      else if (trigger.hasAttribute("data-dashboard-chat-blink")) {
        const title = trigger.closest(".dashboard-chat-widget")?.querySelector(".dashboard-chat-header-desktop-label > span");
        context.recipientName = title?.textContent.trim() || "";
        composer.open(context);
      } else void open(context, trigger);
      return true;
    },
    sync() {
      composer.sync();
      if (view && !current(view.context)) dismiss();
    },
    close() { composer.close(); dismiss(); },
  };
}
