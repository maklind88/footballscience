// Draw one still at the player's comment offset. Never autoplay, record a
// receipt or keep a signed URL for subsequent playback.
async function loadStill(button, entry, session, request) {
  const doc = button.ownerDocument;
  const { offsetMs } = entry.context;
  const current = () => session.current() && !request.signal.aborted && button.isConnected;
  const timeout = setTimeout(() => request.abort(), 12000);
  let video;
  try {
    const source = await session.api.openStaffFeedbackVideo(session.playerId, entry.id, offsetMs, request.signal);
    if (!current()) return;
    video = doc.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    const ready = await new Promise(resolve => {
      request.signal.addEventListener("abort", () => resolve(false), { once: true });
      video.onerror = () => resolve(false);
      video.onloadedmetadata = () => {
        if (!current() || !Number.isFinite(video.duration)) return resolve(false);
        video.currentTime = Math.min(offsetMs / 1000, Math.max(0, video.duration - 0.04));
      };
      video.onseeked = () => resolve(true);
      video.src = source;
    });
    if (!ready || !current() || !video.videoWidth || !video.videoHeight) return;
    const canvas = doc.createElement("canvas");
    canvas.width = 208;
    canvas.height = 117;
    canvas.setAttribute("aria-hidden", "true");
    const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
    const width = video.videoWidth * scale;
    const height = video.videoHeight * scale;
    canvas.getContext("2d").drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    session.posters.set(entry.id, { canvas, context: entry.context });
    button.prepend(canvas);
  } catch {
    // Withdrawing a clip or an unsupported codec leaves the playback button available to retry.
  } finally {
    clearTimeout(timeout);
    request.abort();
    if (video) {
      video.removeAttribute("src");
      video.load();
    }
  }
}

function matchesMoment(frame, context) {
  return context?.kind === "video" && context.available && context.clipId === frame.context.clipId
    && context.sharedAt === frame.context.sharedAt && context.offsetMs === frame.context.offsetMs;
}

// Keep the original frame in the profile when the dialog opens over it.
export function copyReflectionPosters(profileSession, scope, entries) {
  const copies = new Map();
  if (!scope || profileSession?.scope !== scope || !profileSession.current()) return copies;
  for (const [id, frame] of profileSession.posters) {
    const context = entries.get(id)?.context;
    if (!matchesMoment(frame, context)) continue;
    const canvas = frame.canvas.cloneNode(false);
    const paint = canvas.getContext("2d");
    if (!paint) continue;
    paint.drawImage(frame.canvas, 0, 0);
    copies.set(id, { canvas, context });
  }
  return copies;
}

export function observeReflectionPosters(panel, entries, session) {
  for (const [id, frame] of session.posters) {
    const context = entries.get(id)?.context;
    if (!matchesMoment(frame, context)) {
      frame.canvas.remove();
      session.posters.delete(id);
    }
  }
  const win = panel.ownerDocument.defaultView;
  if (!win?.IntersectionObserver) return;
  const pending = new Set();
  const active = new Map();
  let timer;
  let disposed = false;
  function next() {
    if (disposed || panel.ownerDocument.hidden || !session.current()) return;
    for (const button of pending) {
      // Bound video decoders and API calls even when a long list is expanded.
      if (active.size >= 2) return;
      pending.delete(button);
      const entry = entries.get(button.dataset.idpFeedbackEntry);
      if (!button.isConnected || entry?.context?.kind !== "video" || !entry.context.available) continue;
      observer.unobserve(button);
      const request = new AbortController();
      active.set(button, request);
      void loadStill(button, entry, session, request).finally(() => {
        active.delete(button);
        next();
      });
    }
  }
  const observer = new win.IntersectionObserver(changes => {
    for (const { target, isIntersecting } of changes) {
      if (isIntersecting) pending.add(target);
      else pending.delete(target);
    }
    clearTimeout(timer);
    if (pending.size) timer = setTimeout(next, 240);
  });
  panel.ownerDocument.addEventListener("visibilitychange", next);
  for (const button of panel.querySelectorAll(".idp-reflection-poster")) {
    const frame = session.posters.get(button.dataset.idpFeedbackEntry);
    if (frame) button.prepend(frame.canvas);
    else observer.observe(button);
  }
  return () => {
    disposed = true;
    panel.ownerDocument.removeEventListener("visibilitychange", next);
    clearTimeout(timer);
    observer.disconnect();
    for (const request of active.values()) request.abort();
  };
}
