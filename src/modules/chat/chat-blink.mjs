import { createDashboardChatBlinkComposer } from "./chat-blink-composer.mjs";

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
    <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" stroke-dasharray="39 3 3 3 3 6"/><path d="m10 10 2-2v8"/></svg>
    <span>${label}<small>${kind}${available ? " · View once" : ""}</small></span>
  </button>`;
}

export function createChatBlinkRuntime({ getContext, isCurrent, getThreadId, getToken, restoreFocus, onSent, markViewed, notify }) {
  let view;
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
    const { dialog, media, url, abort } = view;
    view = null;
    abort.abort();
    if (media) {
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
    dialog.innerHTML = `<header><strong>Blink</strong><button type="button" aria-label="Close Blink">×</button></header>
      <p role="status">Opening Blink…</p><button type="button" hidden>Play video</button>`;
    const status = dialog.querySelector("p");
    const play = dialog.lastElementChild;
    const session = { context, dialog, abort: new AbortController() };
    view = session;
    dialog.querySelector("header button").onclick = dismiss;
    dialog.onclose = () => { if (view === session) dismiss(); };
    document.body.append(dialog);
    dialog.showModal();
    try {
      const response = await request(context, {
        action: "openBlink", threadId: button.dataset.blinkThread || context.databaseId, messageId: button.dataset.dashboardChatOpenBlink,
      }, session.abort.signal);
      if (view !== session || !current(context)) return;
      if (response.status === 410 || response.ok) {
        button.disabled = true;
        markViewed(button.dataset.dashboardChatOpenBlink, response.ok ? "opened" : "gone");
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
        status.hidden = false;
        play.hidden = true;
        status.textContent = "This device couldn’t display the Blink.";
      };
      status.hidden = true;
      media.src = session.url;
      dialog.append(media);
      if (video) {
        media.playsInline = true;
        media.onended = () => { if (view === session) dismiss(); };
        media.onplaying = () => { play.hidden = true; };
        play.onclick = () => media.play().catch(media.onerror);
        await media.play().catch(() => { if (view === session && !media.error) play.hidden = false; });
      } else {
        media.alt = "Blink photo";
      }
    } catch {
      if (view === session) status.textContent = "Couldn’t open this Blink.";
    }
  }

  window.addEventListener("pagehide", dismiss);
  return {
    handleClick(target) {
      const trigger = target.closest("[data-dashboard-chat-blink], [data-dashboard-chat-open-blink]");
      if (!trigger) return false;
      const context = getContext();
      context.databaseId = getThreadId(context.threadId);
      if (!current(context) || !context.databaseId) notify("Wait for this chat to connect before using Blink.");
      else if (trigger.hasAttribute("data-dashboard-chat-blink")) composer.open(context);
      else void open(context, trigger);
      return true;
    },
    sync() {
      composer.sync();
      if (view && !current(view.context)) dismiss();
    },
    close() { composer.close(); dismiss(); },
  };
}
