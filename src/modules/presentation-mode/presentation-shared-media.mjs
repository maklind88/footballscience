const maxBytes = 50 * 1024 * 1024;
const supported = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif",
  "video/mp4", "video/webm", "video/quicktime"]);
const validId = id => /^shared-v1-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);
export const isSharedMedia = id => String(id || "").startsWith("shared-v1-");

const requestOptions = { credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" };
const changed = "The meeting or your access changed. Reopen the presentation.";
const unavailable = "The file could not be shared. Check your connection and try again.";

// Signed links are only used to transfer bytes, never included in the deck,
// browser storage, thumbnails or the second display. Cache scope is one open meeting.
export function createPresentationSharedMedia(editor) {
  const { win, state, view, dependencies: { accessServices: services }, localMediaAttachments: attachments } = editor;
  if (!services?.mediaOrigin) return null;
  let session = new AbortController();
  const owner = () => JSON.stringify([services.getUser()?.id, services.getUser()?.teamId,
    services.bridge()?.getReadScope?.(), state.dateValue, state.meetingType]);

  function context(ensureCurrent = () => {}, cancel) {
    const scope = owner(), signal = cancel ? AbortSignal.any([session.signal, cancel]) : session.signal;
    function check() {
      if (signal.aborted || !state.isOpen || scope !== owner() || !editor.access?.canRender()) throw new Error(changed);
      ensureCurrent();
    }
    return { check, signal };
  }

  async function request(operation, ctx, payload) {
    ctx.check();
    const params = new URLSearchParams({ presentationMedia: operation, date: state.dateValue, meetingType: state.meetingType });
    const read = operation === "read";
    if (read) params.set("mediaId", payload.mediaId);
    const token = await services.getToken();
    ctx.check();
    if (!token) throw new Error(changed);
    const response = await win.fetch("/api/app-state?" + params, {
      ...requestOptions, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(25000)]),
      method: read ? "GET" : "POST",
      headers: { Authorization: "Bearer " + token, ...(!read && { "Content-Type": "application/json" }) },
      body: read ? undefined : JSON.stringify(payload),
    });
    if (response.status === 401 || response.status === 403) throw new Error(changed);
    if (!response.ok) throw new Error(unavailable);
    const result = await response.json();
    ctx.check();
    if (result?.ok !== true) throw new Error(unavailable);
    return result;
  }

  async function transfer(ctx, signedUrl, mediaId, file) {
    const path = "/storage/v1/object/" + (file ? "upload/sign/" : "sign/") + "footballscience-presentation-media/";
    const url = new URL(signedUrl);
    let origin = typeof services.mediaOrigin === "function" ? services.mediaOrigin() : services.mediaOrigin;
    if (!origin) {
      const config = await win.fetch("/api/client-config", { ...requestOptions, signal: ctx.signal });
      if (config.ok) origin = (await config.json())?.url;
    }
    if (url.protocol !== "https:" || url.origin !== new URL(origin).origin || url.username || url.password ||
        !url.pathname.startsWith(path) || !url.pathname.endsWith("/" + mediaId) || !url.searchParams.get("token")) {
      throw new Error(unavailable);
    }
    ctx.check();
    const response = await win.fetch(url.href, {
      ...requestOptions, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(180000)]),
      ...(file && { method: "PUT", body: file, headers: { "Content-Type": file.type, "x-upsert": "false" } }),
    });
    if (!response.ok) throw new Error(unavailable);
    ctx.check();
    return response;
  }

  async function upload(file, kind, ensureCurrent, cancel) {
    if (!file.size || file.size > maxBytes) throw new Error("Choose a file up to 50 MB.");
    if (!supported.has(file.type) || !file.type.startsWith(kind + "/")) {
      throw new Error(kind === "video" ? "Choose an MP4, MOV or WebM video." : "Choose a PNG, JPEG, GIF, AVIF or WebP image.");
    }
    const ctx = context(ensureCurrent, cancel);
    const meta = { kind, mime: file.type, size: file.size };
    const { mediaId, url } = await request("upload", ctx, meta);
    if (!validId(mediaId)) throw new Error(unavailable);
    await transfer(ctx, url, mediaId, file);
    await request("verify", ctx, { ...meta, mediaId });
    return mediaId;
  }

  async function copy(mediaId, targetDate, ensureCurrent) {
    const result = await request("copy", context(ensureCurrent), { mediaId, targetDate });
    if (!validId(result.mediaId) || mediaId === result.mediaId) throw new Error(unavailable);
    return result.mediaId;
  }

  function remember(id, file, kind) {
    if (!validId(id)) throw new Error(unavailable);
    editor.media.cacheLocalMediaAttachment(id, file, kind);
  }

  async function download({ id, kind, size, mime, name }, ctx) {
    if (!validId(id) || !supported.has(mime) || !(size > 0 && size <= maxBytes)) throw new Error(unavailable);
    const grant = await request("read", ctx, { mediaId: id });
    if (grant.kind !== kind) throw new Error(unavailable);
    const response = await transfer(ctx, grant.url, id);
    if (Number(response.headers.get("Content-Length")) > maxBytes) {
      await response.body?.cancel();
      throw new Error(unavailable);
    }
    const data = await response.blob();
    ctx.check();
    if (data.size !== size || data.type.split(";")[0] !== mime) throw new Error(unavailable);
    remember(id, new win.File([data], name || kind, { type: mime }), kind);
  }

  // Bound concurrent requests on large decks. Retry transient failures once
  // without ever falling back to an unrelated file on this computer.
  let pending = [], running = 0;
  async function load(ref, ctx) {
    try {
      await download(ref, ctx);
    } catch {
      if (ctx.signal.aborted) return;
      await new Promise(resolve => win.setTimeout(resolve, 1000));
      await download(ref, ctx);
    }
  }

  function drain() {
    while (pending.length && running < 3) {
      const ref = pending.shift(), ctx = context();
      running++;
      load(ref, ctx).catch(() => {
        if (!ctx.signal.aborted) attachments.set(ref.id, { status: "unavailable" });
      }).finally(() => {
        if (ctx.signal.aborted) return;
        running--;
        drain();
        if (!state.isOpen) return;
        const current = view.renderedModel?.slides[state.slideIndex];
        const visible = current?.infoSlide?.mediaId === ref.id || current?.textBoxes?.some(box => box.mediaId === ref.id);
        // Finishing an off-screen download must not restart an audience video.
        if (visible || (!running && !state.presenting)) editor.stage.render();
      });
    }
  }

  function hydrate(ref) {
    if (!state.isOpen || attachments.has(ref.id)) return;
    attachments.set(ref.id, { status: "loading" });
    pending.push(ref);
    drain();
  }

  function reset() {
    session.abort();
    session = new AbortController();
    pending = [];
    running = 0;
    for (const [id, entry] of attachments) {
      if (!isSharedMedia(id)) continue;
      if (entry.url) win.URL.revokeObjectURL(entry.url);
      attachments.delete(id);
    }
  }
  return { upload, copy, hydrate, remember, reset };
}
