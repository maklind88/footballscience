import { createPresentationMediaImport } from "./presentation-media-import.mjs";
import { markInfoSlideFieldsUpdatedAt, maxTextBoxesPerSlide } from "./presentation-deck-defaults.mjs";
import {
  normalizeTextOverrides, markTextOverrideUpdatedAt, normalizeTextBoxes, normalizeInfoSlide,
} from "./presentation-deck-normalization.mjs";

function localMediaFields(file, mediaId, mediaName) {
  return {
    mediaId,
    mediaLocal: true,
    mediaMimeType: String(file.type || "").trim(),
    mediaName,
    mediaSize: Math.max(0, Number(file.size) || 0),
  };
}

export function createPresentationLocalMediaActions(editor) {
  const {
    documentRef, win, localMediaStore, state, localMediaAttachments, localMediaFileIds, view,
  } = editor;

  function getLocalMediaFileLabel(file = null, safeKind = "image") {
    return String(file?.name || (safeKind === "video" ? "Local video" : "Local image")).trim();
  }

  function createLocalMediaId(kind = "image", scope = "media", file = null) {
    if (file && localMediaFileIds.has(file)) return localMediaFileIds.get(file);
    const safeKind = kind === "video" ? "video" : "image";
    const uuid = win?.crypto?.randomUUID?.();
    const id = `${safeKind}-${scope}-${uuid || Date.now()}`;
    if (file) localMediaFileIds.set(file, id);
    return id;
  }

  function cacheLocalMediaAttachment(mediaId = "", file = null, safeKind = "image", metadata = {}) {
    const id = String(mediaId || "").trim();
    const urlApi = win?.URL || globalThis.URL;
    if (!id || !file || typeof urlApi?.createObjectURL !== "function") {
      return "";
    }
    const previous = localMediaAttachments.get(id);
    if (previous?.url && typeof urlApi.revokeObjectURL === "function") {
      try {
        urlApi.revokeObjectURL(previous.url);
      } catch {
        // Best-effort cleanup only; local object URLs are browser-owned.
      }
    }
    const url = urlApi.createObjectURL(file);
    localMediaAttachments.set(id, {
      kind: safeKind,
      mimeType: String(metadata.mimeType || file.type || "").trim(),
      name: String(metadata.name || getLocalMediaFileLabel(file, safeKind)).trim(),
      size: Math.max(0, Number(metadata.size ?? file.size) || 0),
      status: "ready",
      url,
    });
    return url;
  }

  async function persistLocalMediaAttachment(mediaId, kind, file, handle, ensureCurrent) {
    try { await localMediaStore.save({ id: mediaId, kind, file, handle }); }
    catch { throw new Error('The file could not be saved on this device. Free up storage and try again.'); }
    ensureCurrent();
    cacheLocalMediaAttachment(mediaId, file, kind);
  }

  async function addLocalMediaTextBox(kind = "image", file = null, handle = null, options = {}, ensureCurrent = () => {}) {
    const safeKind = kind === "video" ? "video" : "image";
    if (!file) {
      return;
    }
    const mediaName = getLocalMediaFileLabel(file, safeKind);
    // A paste owns a fresh attachment. Cancelling a slow save must never
    // remove a shared file from an earlier slide or leave a new blob behind.
    const pasteId = options.pasted && win.crypto?.randomUUID?.();
    const mediaId = pasteId ? `${safeKind}-paste-${pasteId}` : createLocalMediaId(safeKind, "media", file);
    const { dateValue, meetingType } = state;
    let attaching = false;
    try {
      await persistLocalMediaAttachment(mediaId, safeKind, file, handle, ensureCurrent);
      attaching = true;
      insertMediaBox(safeKind, file, mediaId, mediaName, options);
    } catch (error) {
      if (pasteId) {
        const attached = attaching && Object.values(editor.decks.getDeckForDate(dateValue, meetingType).textBoxes)
          .some(boxes => boxes.some(box => box.mediaId === mediaId));
        if (!attached) {
          const attachment = localMediaAttachments.get(mediaId);
          if (attachment?.url) win.URL.revokeObjectURL(attachment.url);
          localMediaAttachments.delete(mediaId);
          try { await localMediaStore.remove?.(mediaId); } catch { /* Keep the original import error. */ }
        }
      }
      throw error;
    }
  }

  function insertMediaBox(safeKind, file, mediaId, mediaName, options) {
    const slideRect = view.root?.querySelector('.presentation-slide')?.getBoundingClientRect();
    const ratio = options.dimensions?.width / options.dimensions?.height || 16 / 9;
    const canvasRatio = slideRect?.width / slideRect?.height || 16 / 9;
    const width = Math.min(safeKind === 'video' ? 54 : 40, 60 * ratio / canvasRatio);
    const height = width * canvasRatio / ratio;
    editor.boxes.addTextBox({
      kind: safeKind,
      text: mediaName,
      width,
      height,
      fontSize: "24",
      textColor: "#f8fafc",
      x: (100 - width) / 2 + (options.offset || 0),
      y: (100 - height) / 2 + (options.offset || 0),
      pasted: options.pasted,
      ...localMediaFields(file, mediaId, mediaName),
    });
  }

  async function attachLocalMediaToInfoSlide(slideId = "", kind = "image", file = null, handle = null, ensureCurrent = () => {}) {
    const safeSlideId = String(slideId || "").trim();
    const safeKind = kind === "video" ? "video" : "image";
    if (!safeSlideId || !file) {
      return;
    }
    const mediaName = getLocalMediaFileLabel(file, safeKind);
    const mediaId = createLocalMediaId(safeKind, "slide-media", file);
    const updatedAt = new Date().toISOString();
    await persistLocalMediaAttachment(mediaId, safeKind, file, handle, ensureCurrent);
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      infoSlides: deck.infoSlides.map((slide) =>
        slide.id === safeSlideId
          ? normalizeInfoSlide(
              markInfoSlideFieldsUpdatedAt({
                ...slide,
                layout: slide.layout === "video" || slide.layout === "split" || slide.layout === "media" ? slide.layout : safeKind === "video" ? "video" : "media",
                mediaKind: safeKind,
                ...localMediaFields(file, mediaId, mediaName),
              }, ["layout", "mediaKind", "mediaId", "mediaLocal", "mediaMimeType", "mediaName", "mediaSize"], updatedAt),
              0,
              state.dateValue,
              state.meetingType
            )
          : slide
      ),
    }));
    editor.stage.render();
  }

  async function attachLocalMediaToTextBox(slideId = "", boxId = "", kind = "image", file = null, handle = null, ensureCurrent = () => {}) {
    const safeSlideId = String(slideId || "").trim();
    const safeBoxId = String(boxId || "").trim();
    const safeKind = kind === "video" ? "video" : "image";
    const currentBox = editor.decks.getDeckForDate().textBoxes?.[safeSlideId]?.find((box) => box.id === safeBoxId);
    if (!safeSlideId || !safeBoxId || !currentBox || !file) {
      return;
    }
    const mediaName = getLocalMediaFileLabel(file, safeKind);
    const mediaId = createLocalMediaId(safeKind, "media", file);
    const field = editor.selection.getTextBoxField(safeBoxId);
    const updatedAt = new Date().toISOString();
    await persistLocalMediaAttachment(mediaId, safeKind, file, handle, ensureCurrent);
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      textBoxes: normalizeTextBoxes({
        ...deck.textBoxes,
        [safeSlideId]: (deck.textBoxes?.[safeSlideId] || []).map((box) =>
          box.id === safeBoxId
            ? {
                ...box,
                kind: safeKind,
                text: mediaName,
                ...localMediaFields(file, mediaId, mediaName),
              }
            : box
        ),
      }),
      textOverrides: normalizeTextOverrides({
        ...deck.textOverrides,
        [safeSlideId]: {
          ...(deck.textOverrides?.[safeSlideId] || {}),
          [field]: mediaName,
        },
      }),
      textOverrideUpdatedAt: markTextOverrideUpdatedAt(deck, safeSlideId, field, updatedAt),
    }));
    editor.stage.render();
  }

  async function usePickedLocalMedia(safeKind = "image", selection = {}, options = {}, ensureCurrent = () => {}) {
    const file = selection?.file || null;
    if (!file) return;
    if (options?.infoSlideId) {
      return attachLocalMediaToInfoSlide(options.infoSlideId, safeKind, file, selection.handle || null, ensureCurrent);
    }
    if (options?.slideId && options?.textBoxId) {
      return attachLocalMediaToTextBox(options.slideId, options.textBoxId, safeKind, file, selection.handle || null, ensureCurrent);
    }
    return addLocalMediaTextBox(safeKind, file, selection.handle || null, options, ensureCurrent);
  }

  function editableSlide() {
    if (!state.isOpen || state.presenting || editor.access?.viewing() || editor.access?.canRender() === false) return null;
    const slide = editor.model.buildModel().slides[state.slideIndex];
    return slide && !slide.readOnly ? slide : null;
  }

  const mediaImport = createPresentationMediaImport({
    win, documentRef,
    getContext: options => {
      const slide = editableSlide();
      return slide ? { date: state.dateValue, meeting: state.meetingType, slideId: slide.id, session: view.meetingSession, ...options } : null;
    },
    isCurrent: context => {
      const slide = editableSlide();
      if (!slide || context.session !== view.meetingSession || context.date !== state.dateValue ||
          context.meeting !== state.meetingType || slide.id !== context.slideId) return false;
      if (!context.infoSlideId && !context.textBoxId && slide.textBoxes.length >= maxTextBoxesPerSlide) {
        throw new Error(`This slide already has ${maxTextBoxesPerSlide} objects. Remove one or use another slide.`);
      }
      return (
        !context.textBoxId || editor.decks.getDeckForDate().textBoxes?.[context.slideId]?.some(box => box.id === context.textBoxId)
      );
    },
    apply: usePickedLocalMedia,
    onDone: editor.selection.focusActiveTextElement,
  });

  function openLocalMediaPicker(kind = "image", options = {}) {
    return mediaImport.open(kind === 'video' ? 'video' : 'image', options);
  }

  return { cacheLocalMediaAttachment, openLocalMediaPicker, pasteFiles: mediaImport.paste };
}
