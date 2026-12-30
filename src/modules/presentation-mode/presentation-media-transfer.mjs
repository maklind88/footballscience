import { localMediaKinds, markInfoSlideFieldsUpdatedAt } from "./presentation-deck-defaults.mjs";
import { isSharedMedia } from "./presentation-shared-media.mjs";
import { inspectPresentationMedia } from "./presentation-media-import.mjs";

function sameSource(left, right) {
  return right && ["kind", "mediaName", "mediaSize", "mediaMimeType", "mediaLocal"].every(key => left[key] === right[key]);
}

function references(deck, onlySlide, visible) {
  const files = new Map();
  function collect(item, kind, slideId) {
    if (!item.mediaId || item.playerId || !localMediaKinds.has(kind) || (onlySlide && slideId !== onlySlide)) return;
    const ref = { ...item, kind };
    const previous = files.get(item.mediaId);
    if (visible && (!visible.has(slideId) || previous?.skip || (previous && !sameSource(previous, ref)))) ref.skip = true;
    files.set(item.mediaId, ref);
  }
  for (const slide of deck.infoSlides) collect(slide, slide.mediaKind, slide.id);
  for (const [id, boxes] of Object.entries(deck.textBoxes)) {
    for (const box of boxes) collect(box, box.kind, id);
  }
  return files;
}

// Keep the original objects intact for undo and for other meetings that
// still refer to the same local file.
export function remapSlideMedia(deck, onlySlide, changes) {
  const infoSlides = deck.infoSlides.map(slide => {
    if (onlySlide && slide.id !== onlySlide) return slide;
    const next = changes.get(slide.mediaId);
    return next && localMediaKinds.has(slide.mediaKind)
      ? markInfoSlideFieldsUpdatedAt({ ...slide, ...next }, Object.keys(next)) : slide;
  });
  const textBoxes = { ...deck.textBoxes };
  for (const [id, boxes] of Object.entries(deck.textBoxes)) {
    if (onlySlide && id !== onlySlide) continue;
    textBoxes[id] = boxes.map(box => {
      const next = changes.get(box.mediaId);
      return next && !box.playerId && localMediaKinds.has(box.kind) ? { ...box, ...next } : box;
    });
  }
  return { ...deck, infoSlides, textBoxes };
}

async function synced(editor) {
  const services = editor.dependencies.accessServices;
  try {
    await services.flush();
    return !services.pending();
  } catch { return false; }
}

function transferDialog(editor, title) {
  const { documentRef: doc, state, view } = editor;
  const session = view.meetingSession;
  view.cancelMediaTransfer?.();
  const dialog = doc.createElement("dialog");
  dialog.className = "presentation-access-dialog";
  dialog.setAttribute("aria-label", title);
  dialog.innerHTML = `<header><div><h2></h2><p></p></div></header>
    <section class="presentation-access-body"><p data-note></p><div class="presentation-access-people"></div>
      <p role="alert"></p></section>
    <footer><p role="status"></p><button type="button" data-cancel>Cancel</button></footer>`;
  const find = selector => dialog.querySelector(selector);
  find("h2").textContent = title;
  find("header p").textContent = view.renderedModel.meetingLabel + " · " + view.renderedModel.dateLabel;
  const controller = new AbortController();
  const close = () => { controller.abort(); dialog.close(); };
  view.cancelMediaTransfer = close;
  const cancel = find("[data-cancel]");
  cancel.onclick = close;
  dialog.addEventListener("keydown", event => event.stopPropagation());
  dialog.addEventListener("close", () => {
    controller.abort();
    dialog.remove();
    if (view.cancelMediaTransfer !== close) return;
    view.cancelMediaTransfer = null;
    if (session === view.meetingSession) view.root?.querySelector("[data-presentation-slide-actions-menu] > summary")?.focus();
  }, { once: true });
  doc.body.append(dialog);
  dialog.showModal();
  function ensureCurrent() {
    if (!dialog.open || !state.isOpen || state.presenting || view.meetingSession !== session
        || editor.access?.viewing() || editor.access?.canRender() === false) throw new Error("Meeting changed.");
  }
  return { dialog, ensureCurrent, close, cancel, signal: controller.signal, list: find(".presentation-access-people"),
    note: find("[data-note]"), status: find("[role=status]"), alert: find("[role=alert]") };
}

export function copySlideMedia(editor, slideId, targetDate, saveCopy, open) {
  const { decks, state } = editor;
  const source = references(decks.getDeckForDate(), slideId);
  if (!source.size) return saveCopy();
  if (!decks.canWrite(decks.getDeckForDate(targetDate))) return { error: "You cannot edit that meeting." };
  if ([...source.keys()].some(id => !isSharedMedia(id))) {
    return { error: "Use Share local files in this menu before copying this slide to another meeting." };
  }
  const ui = transferDialog(editor, "Copy slide");
  ui.note.textContent = `Copying files to the meeting on ${targetDate}. The destination meeting controls access.`;
  const meetingType = state.meetingType;
  const ensureCurrent = () => {
    ui.ensureCurrent();
    const model = editor.view.renderedModel;
    if (model.slides[model.slideIndex]?.id !== slideId) throw new Error("Slide changed.");
  };
  async function copy() {
    const changes = new Map();
    if (!await synced(editor)) throw new Error("Source not synced.");
    for (const id of source.keys()) {
      ensureCurrent();
      ui.status.textContent = `File ${changes.size + 1} of ${source.size}`;
      const mediaId = await editor.sharedMedia.copy(id, targetDate, ensureCurrent);
      changes.set(id, { mediaId, mediaLocal: false });
    }
    ensureCurrent();
    const current = references(decks.getDeckForDate(), slideId);
    if (current.size !== source.size || [...current.keys()].some(id => !source.has(id))) throw new Error("Slide changed.");
    const result = saveCopy(changes);
    if (!result.ok || !decks.getDeckForDate(targetDate).infoSlides.some(slide => slide.id === result.copiedSlideId)) {
      throw new Error("Copy not saved.");
    }
    ui.status.textContent = "Syncing…";
    ui.cancel.textContent = "Close";
    if (!await synced(editor)) {
      ui.alert.textContent = "The slide was copied locally. Check sync before opening the destination meeting.";
      ui.status.textContent = "";
      return result;
    }
    ensureCurrent();
    ui.close();
    open(targetDate, meetingType, { slideId: result.copiedSlideId });
    return result;
  }
  return copy().catch(() => {
    ui.status.textContent = "";
    ui.alert.textContent = "Could not copy the slide. Check the connection and meeting access, then try again.";
    ui.cancel.textContent = "Close";
    return { ok: false };
  });
}

async function prepareFile(editor, item, row) {
  let record;
  try { record = await editor.localMediaStore.resolve(item.mediaId); } catch { /* Offer relink below. */ }
  const file = record?.file;
  const input = row.querySelector("input");
  const name = file?.name || record?.name;
  const label = name || item.mediaName || item.kind;
  row.querySelector("strong").textContent = label;
  input.setAttribute("aria-label", label);
  const detail = row.querySelector("small");
  if (!file || record.status !== "ready") {
    detail.textContent = "Not on this device · Open the original computer or relink";
    return null;
  }
  if (!name || (item.mediaName && name.slice(0, 180) !== item.mediaName)
      || !file.type.startsWith(item.kind + "/") || (item.mediaMimeType && item.mediaMimeType !== file.type)
      || (item.mediaSize && item.mediaSize !== file.size)) {
    detail.textContent = "File changed · Relink before sharing";
    return null;
  }
  detail.textContent = `${item.kind} · ${Math.ceil(file.size / 1024).toLocaleString()} KB`;
  input.disabled = false;
  return { input, detail, item, file };
}

async function shareFile(editor, { item, file }, { ensureCurrent, signal, visible }) {
  const { decks, state, sharedMedia } = editor;
  const check = () => {
    ensureCurrent();
    const deck = decks.getDeckForDate();
    if (!decks.canWrite(deck)) throw new Error("Meeting changed.");
    const current = references(deck, null, visible).get(item.mediaId);
    if (!sameSource(item, current) || current.skip) throw new Error("File changed.");
  };
  check();
  const mediaId = await sharedMedia.upload(file, item.kind, check, signal);
  check();
  sharedMedia.remember(mediaId, file, item.kind);
  const changes = new Map([[item.mediaId, { mediaId, mediaLocal: false, mediaMimeType: file.type, mediaSize: file.size }]]);
  decks.writeDeckForDate(state.dateValue, deck => remapSlideMedia(deck, null, changes), { recordHistory: !visible });
  if (!references(decks.getDeckForDate()).has(mediaId)) throw new Error("File not saved.");
  // An edit may have started during the upload. Undoing it should never
  // silently switch the file back to a device-only reference.
  if (visible) for (const snapshot of [...state.undoStack, ...state.redoStack]) {
    if (snapshot.dateValue !== state.dateValue || snapshot.meetingType !== state.meetingType) continue;
    const previous = references(snapshot.deck).get(item.mediaId);
    if (sameSource(item, previous)) snapshot.deck = remapSlideMedia(snapshot.deck, null, changes);
  }
}

// Only look up the actual references in the open deck. Never scan IndexedDB,
// ask for permission or upload a linked video that was modified after import.
async function originalFile(editor, item) {
  if (item.skip || !item.mediaLocal || !item.mediaName || !item.mediaSize || !item.mediaMimeType) return;
  if (!item.mediaId.startsWith(item.kind + "-") ||
      !/^(?:image|video)-(?:media|slide-media|paste)-(?:[\da-f-]{36}|\d{13})$/.test(item.mediaId)) return;
  const record = await editor.localMediaStore.resolve(item.mediaId);
  const file = record?.file;
  if (record?.status !== "ready" || !file || record.id !== item.mediaId || record.kind !== item.kind ||
      record.size !== item.mediaSize || record.mimeType !== item.mediaMimeType ||
      record.name?.slice(0, 180).trim() !== item.mediaName || file.name?.trim() !== record.name ||
      file.type !== record.mimeType || file.size !== record.size ||
      (record.handle && !(file.lastModified <= Date.parse(record.updatedAt)))) return;
  return file;
}

function notice({ documentRef, state, view, win }, message) {
  if (!state.isOpen || state.presenting || !view.root) return;
  view.root.querySelector("[data-presentation-media-status]")?.remove();
  const node = documentRef.createElement("div");
  node.dataset.presentationMediaStatus = "";
  node.setAttribute("role", "status");
  node.textContent = message;
  view.root.append(node);
  win.setTimeout(() => node.remove(), 6000);
}

export function shareOnOpen(editor) {
  const { access, decks, state, view } = editor;
  if (!editor.sharedMedia || !view.renderedModel?.localMediaCount || !state.isOpen ||
      state.presenting || access?.viewing() || !access?.canRender()) return;
  const visible = new Set(view.renderedModel.slides.map(slide => slide.id));
  const files = [...references(decks.getDeckForDate(), null, visible).values()].filter(item => !isSharedMedia(item.mediaId));
  if (!files.length) return;
  const session = view.meetingSession;
  const job = new AbortController();
  const { signal } = job;
  view.automaticMedia = job;
  const progress = editor.win.setTimeout(() => {
    if (!signal.aborted && session === view.meetingSession) notice(editor, "Saving local files to this presentation…");
  }, 800);
  const current = () => !signal.aborted && state.isOpen && view.meetingSession === session && !access.viewing() && access.canRender();
  const ensureCurrent = () => {
    if (!current()) throw new Error("Meeting changed.");
  };
  async function save() {
    let added = 0;
    for (const item of files) {
      if (!current()) return;
      try {
        const file = await originalFile(editor, item);
        if (!file || !current()) continue;
        await inspectPresentationMedia(file, item.kind, editor.win, editor.documentRef);
        await shareFile(editor, { item, file }, { ensureCurrent, signal, visible });
        added++;
      } catch { /* Leave the local reference in place for manual retry. */ }
    }
    if (!current()) return;
    const confirmed = !added || await synced(editor);
    if (!current()) return;
    const remaining = [...references(decks.getDeckForDate()).keys()].filter(id => !isSharedMedia(id)).length;
    // The same file is already rendered. Do not replace the canvas, text
    // selection or video player just to refresh the More menu.
    const button = view.root.querySelector("[data-presentation-share-media]");
    if (!remaining) button?.remove();
    else if (button) button.querySelector("small").textContent = `${remaining} local ${remaining === 1 ? "file" : "files"} in this meeting`;
    if (!confirmed) notice(editor, "Files added. Waiting for the presentation to sync.");
    else if (remaining) notice(editor, "Some files are still local. Check More → Share local files on the original device.");
    else if (added) notice(editor, added === 1 ? "Local file saved to this presentation." : `${added} local files saved to this presentation.`);
  }
  save().catch(() => {
    if (view.meetingSession === session) notice(editor, "Check More → Share local files to retry.");
  }).finally(() => {
    editor.win.clearTimeout(progress);
    if (view.automaticMedia === job) view.automaticMedia = null;
  });
}

export function openMediaSharing(editor) {
  const { documentRef: doc, decks, state } = editor;
  if (!editor.sharedMedia || !state.isOpen || state.presenting || editor.access?.viewing()) return;
  if (editor.view.automaticMedia) return notice(editor, "Saving local files to this presentation…");
  editor.view.root?.querySelector("[data-presentation-media-status]")?.remove();
  const files = [...references(decks.getDeckForDate()).values()].filter(item => !isSharedMedia(item.mediaId));
  if (!files.length) return;
  const ui = transferDialog(editor, "Share local files");
  ui.note.textContent = "Choose files to add to this presentation. Everyone with access to this meeting can view them.";
  const share = doc.createElement("button");
  share.type = "button";
  share.dataset.save = share.dataset.shareSelected = "";
  share.textContent = "Share selected";
  share.disabled = true;
  ui.cancel.after(share);
  ui.status.textContent = "Checking files…";
  const loading = files.map(item => {
    const row = doc.createElement("div");
    row.className = "presentation-access-person";
    row.innerHTML = '<label><input type="checkbox" disabled><span aria-hidden="true"></span><strong></strong><small></small></label>';
    row.querySelector("span").textContent = item.kind === "image" ? "IMG" : "▶";
    ui.list.append(row);
    return prepareFile(editor, item, row);
  });
  Promise.all(loading).then(results => {
    const rows = results.filter(Boolean);
    const selected = () => rows.filter(row => !row.done && row.input.checked);
    ui.status.textContent = `${rows.length} of ${files.length} available`;
    share.disabled = !selected().length;
    ui.list.onchange = () => { share.disabled = !selected().length; };
    share.onclick = async () => {
      const batch = selected();
      share.disabled = true;
      rows.forEach(row => { row.input.disabled = true; });
      ui.alert.textContent = "";
      let failed = 0;
      for (const row of batch) {
        if (!ui.dialog.open) return;
        ui.status.textContent = "Uploading…";
        row.detail.textContent = "Uploading…";
        try {
          await shareFile(editor, row, ui);
          row.done = true;
          row.input.checked = false;
          row.detail.textContent = "Added";
          editor.stage.render();
        } catch (error) {
          failed++;
          row.detail.textContent = error?.message?.startsWith("Choose a")
            ? error.message : "Upload failed · Try again";
        }
      }
      if (!ui.dialog.open) return;
      ui.status.textContent = "Syncing…";
      const confirmed = await synced(editor);
      ui.status.textContent = `${rows.filter(row => row.done).length} of ${files.length} added`;
      if (failed) ui.alert.textContent = "Some files could not be added. Retry the selected files.";
      if (!confirmed) ui.alert.textContent += " Waiting for sync. Recheck this meeting before presenting.";
      ui.cancel.textContent = "Done";
      rows.forEach(row => { row.input.disabled = Boolean(row.done); });
      share.hidden = rows.every(row => row.done);
      share.disabled = !selected().length;
    };
  });
}
