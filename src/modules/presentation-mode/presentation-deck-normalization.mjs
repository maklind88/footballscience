import {
  normalizeFontSize, normalizeHexColor, normalizeInfoMediaOffset, normalizeInfoMediaSize,
  normalizeOpacity,
} from "./presentation-style-values.mjs";
import { getLineupBoardFormation } from "./presentation-lineup-formations.mjs";
import { getSlideTemplateDefaults } from "./presentation-slide-templates.mjs";
import { normalizeLineupBoard } from "./presentation-lineup-board.mjs";
import { normalizeBuildUp } from "./presentation-build-up.mjs";
import { normalizeMotion } from "./presentation-motion.mjs";
import { imageBounds } from "./presentation-image-bounds.mjs";
import { normalizePresentationSlideStyle } from "./presentation-mode-themes.mjs";
import {
  normalizePresentationLineupAssignments, normalizePresentationLineupFormation,
  normalizePresentationMatchSquadPlayerIds,
} from "./presentation-lineup-contract.mjs";
import {
  normalizeShapeSize, normalizeShapeType, normalizeTextFieldHeight, normalizeTextFieldOffset,
  normalizeTextFieldWidth,
} from "./presentation-canvas-geometry.mjs";
import {
  presentationSchema, maxTextOverrideLength, maxTextBoxesPerSlide, maxShapesPerSlide,
  textBoxKinds, slideTemplateTypes, localMediaKinds, normalizeInfoSlideFieldUpdatedAt,
  createDefaultInfoSlide, createDefaultInfoSlides,
} from "./presentation-deck-defaults.mjs";

function normalizeSlideTemplate(value = "") {
  const template = String(value || "").trim();
  return slideTemplateTypes.has(template) ? template : "bullets";
}

export function normalizeSlideOrder(slideOrder = []) {
  return [...new Set((Array.isArray(slideOrder) ? slideOrder : []).map((id) => String(id || "").trim()).filter(Boolean))];
}

function normalizeSlideStyles(slideStyles = {}) {
  const styles = slideStyles && typeof slideStyles === "object" && !Array.isArray(slideStyles) ? slideStyles : {};
  return Object.fromEntries(
    Object.entries(styles)
      .map(([slideId, style]) => [String(slideId || "").trim(), normalizePresentationSlideStyle(style)])
      .filter(([slideId]) => slideId)
  );
}

export function normalizeTextOverrides(textOverrides = {}) {
  const overrides = textOverrides && typeof textOverrides === "object" && !Array.isArray(textOverrides) ? textOverrides : {};
  return Object.fromEntries(
    Object.entries(overrides)
      .map(([slideId, fields]) => {
        const slideFields = fields && typeof fields === "object" && !Array.isArray(fields) ? fields : {};
        return [
          String(slideId || "").trim(),
          Object.fromEntries(
            Object.entries(slideFields)
              .map(([field, value]) => [
                String(field || "").trim(),
                String(value ?? "").slice(0, maxTextOverrideLength),
              ])
              .filter(([field]) => field)
          ),
        ];
      })
      .filter(([slideId, fields]) => slideId && Object.keys(fields).length)
  );
}

export function normalizeTextOverrideUpdatedAt(textOverrideUpdatedAt = {}) {
  const updatedAt =
    textOverrideUpdatedAt && typeof textOverrideUpdatedAt === "object" && !Array.isArray(textOverrideUpdatedAt)
      ? textOverrideUpdatedAt
      : {};
  return Object.fromEntries(
    Object.entries(updatedAt)
      .map(([slideId, fields]) => {
        const slideFields = fields && typeof fields === "object" && !Array.isArray(fields) ? fields : {};
        return [
          String(slideId || "").trim(),
          Object.fromEntries(
            Object.entries(slideFields)
              .map(([field, value]) => [String(field || "").trim(), String(value || "").trim()])
              .filter(([field, value]) => field && value)
          ),
        ];
      })
      .filter(([slideId, fields]) => slideId && Object.keys(fields).length)
  );
}

export function markTextOverrideUpdatedAt(deck = {}, slideId = "", field = "", updatedAt = new Date().toISOString()) {
  const safeSlideId = String(slideId || "").trim();
  const safeField = String(field || "").trim();
  if (!safeSlideId || !safeField) {
    return normalizeTextOverrideUpdatedAt(deck.textOverrideUpdatedAt);
  }
  return normalizeTextOverrideUpdatedAt({
    ...deck.textOverrideUpdatedAt,
    [safeSlideId]: {
      ...(deck.textOverrideUpdatedAt?.[safeSlideId] || {}),
      [safeField]: updatedAt,
    },
  });
}

export function normalizeTextFieldStyles(textFieldStyles = {}) {
  const styles = textFieldStyles && typeof textFieldStyles === "object" && !Array.isArray(textFieldStyles) ? textFieldStyles : {};
  return Object.fromEntries(
    Object.entries(styles)
      .map(([slideId, fields]) => {
        const slideFields = fields && typeof fields === "object" && !Array.isArray(fields) ? fields : {};
        return [
          String(slideId || "").trim(),
          Object.fromEntries(
            Object.entries(slideFields)
              .map(([field, style]) => {
                const textStyle = style && typeof style === "object" && !Array.isArray(style) ? style : {};
                const normalized = {
                  motion: normalizeMotion(textStyle.motion),
                  fontSize: textStyle.fontSize ? normalizeFontSize(textStyle.fontSize) : "",
                  fontWeight: ["400", "700"].includes(textStyle.fontWeight) ? textStyle.fontWeight : "",
                  textAlign: ["left", "center", "right"].includes(textStyle.textAlign) ? textStyle.textAlign : "",
                  textColor: textStyle.textColor ? normalizeHexColor(textStyle.textColor, "") : "",
                  textColorExplicit: textStyle.textColorExplicit === true ? true : "",
                  offsetX: normalizeTextFieldOffset(textStyle.offsetX),
                  offsetY: normalizeTextFieldOffset(textStyle.offsetY),
                  width: normalizeTextFieldWidth(textStyle.width),
                  height: normalizeTextFieldHeight(textStyle.height),
                };
                return [String(field || "").trim(), Object.fromEntries(Object.entries(normalized).filter(([, value]) => value !== "" && value !== 0 && (!Array.isArray(value) || value.length)))];
              })
              .filter(([field, style]) => field && Object.keys(style).length)
          ),
        ];
      })
      .filter(([slideId, fields]) => slideId && Object.keys(fields).length)
  );
}

export function normalizeTextBoxes(textBoxes = {}) {
  const boxes = textBoxes && typeof textBoxes === "object" && !Array.isArray(textBoxes) ? textBoxes : {};
  return Object.fromEntries(
    Object.entries(boxes)
      .map(([slideId, slideBoxes]) => [
        String(slideId || "").trim(),
        (Array.isArray(slideBoxes) ? slideBoxes : [])
          .slice(0, maxTextBoxesPerSlide)
          .map((box, index) => {
            const safeBox = box && typeof box === "object" && !Array.isArray(box) ? box : {};
            const id = String(safeBox.id || `textbox-${index + 1}`).trim();
            const kind = textBoxKinds.has(String(safeBox.kind || "").trim()) ? String(safeBox.kind).trim() : "text";
            const width = Math.min(70, Math.max(14, Number(safeBox.width) || 28));
            const fallbackHeight =
              kind === "symbol" ? Math.max(8, Math.min(28, width)) : kind === "image" || kind === "video" ? 24 : 12;
            const height = Math.min(84, Math.max(5, Number(safeBox.height) || fallbackHeight));
            const mediaFields =
              localMediaKinds.has(kind)
                ? {
                    mediaId: String(safeBox.mediaId || "").trim().slice(0, 120),
                    mediaLocal: Boolean(safeBox.mediaLocal),
                    mediaMimeType: String(safeBox.mediaMimeType || "").trim().slice(0, 140),
                    mediaName: String(safeBox.mediaName || "").trim().slice(0, 180),
                    mediaSize: Math.max(0, Number(safeBox.mediaSize) || 0),
                  }
                : {};
            return {
              id,
              kind,
              ...(kind === "lineup" ? { formation: getLineupBoardFormation(safeBox.formation).id, lineup: normalizeLineupBoard(safeBox.lineup, safeBox.formation) } : {}),
              x: Math.min(96 - width, Math.max(2, Number(safeBox.x) || 12)),
              y: Math.min(96 - height, Math.max(2, Number(safeBox.y) || 22)),
              width,
              height,
              ...(kind === "image" ? imageBounds(safeBox) : {}),
              ...(kind === "image" && safeBox.playerId ? { playerId: String(safeBox.playerId).slice(0, 160) } : {}),
              text: String(safeBox.text ?? "Text box").slice(0, maxTextOverrideLength),
              fontSize: normalizeFontSize(safeBox.fontSize || "36"),
              textColor: normalizeHexColor(safeBox.textColor, "#f8fafc"),
              ...Object.fromEntries(Object.entries(mediaFields).filter(([, value]) => value !== "" && value !== 0 && value !== false)),
            };
          })
          .filter((box) => box.id),
      ])
      .filter(([slideId, slideBoxes]) => slideId && slideBoxes.length)
  );
}

export function normalizeShapes(shapes = {}) {
  const slideShapes = shapes && typeof shapes === "object" && !Array.isArray(shapes) ? shapes : {};
  return Object.fromEntries(
    Object.entries(slideShapes)
      .map(([slideId, items]) => [
        String(slideId || "").trim(),
        (Array.isArray(items) ? items : [])
          .slice(0, maxShapesPerSlide)
          .map((shape, index) => {
            const safeShape = shape && typeof shape === "object" && !Array.isArray(shape) ? shape : {};
            const type = normalizeShapeType(safeShape.type);
            const size = normalizeShapeSize(type, safeShape.width, safeShape.height);
            return {
              id: String(safeShape.id || `shape-${index + 1}`).trim(),
              type,
              x: Math.min(98 - size.width, Math.max(1, Number(safeShape.x) || 18)),
              y: Math.min(96 - size.height, Math.max(2, Number(safeShape.y) || 24)),
              ...size,
              fillColor: normalizeHexColor(safeShape.fillColor, "#38bdf8"),
              opacity: normalizeOpacity(safeShape.opacity, 90),
              strokeColor: normalizeHexColor(safeShape.strokeColor, "#f8fafc"),
            };
          })
          .filter((shape) => shape.id),
      ])
      .filter(([slideId, items]) => slideId && items.length)
  );
}

export function normalizeInfoSlide(slide = {}, index = 0, dateValue = "", meetingType = "team") {
  const defaultInfoSlide = createDefaultInfoSlides(dateValue, meetingType)[0] || createDefaultInfoSlide(dateValue);
  const layout = normalizeSlideTemplate(slide.layout || defaultInfoSlide.layout);
  const templateFallback = getSlideTemplateDefaults(layout);
  const fallback = layout === defaultInfoSlide.layout ? defaultInfoSlide : { ...templateFallback, id: defaultInfoSlide.id };
  const fallbackMediaKind =
    layout === "video" ? "video" : layout === "media" || layout === "split" ? "image" : fallback.mediaKind || "";
  const mediaKind = localMediaKinds.has(String(slide.mediaKind || fallbackMediaKind || "").trim())
    ? String(slide.mediaKind || fallbackMediaKind).trim()
    : "";
  return {
    id: String(slide.id || (index ? `info-${dateValue}-${index + 1}` : fallback.id)).trim(),
    layout,
    canvasOnly: layout === "blank" && slide.canvasOnly === true,
    title: String(slide.title ?? fallback.title).trim().slice(0, 90),
    body: String(slide.body ?? fallback.body).slice(0, 5000),
    fontSize: normalizeFontSize(slide.fontSize ?? fallback.fontSize),
    accentColor: normalizeHexColor(slide.accentColor, fallback.accentColor),
    textColor: normalizeHexColor(slide.textColor, fallback.textColor),
    matchSquadPlayerIds:
      layout === "match-squad"
        ? normalizePresentationMatchSquadPlayerIds(slide.matchSquadPlayerIds || slide.squadPlayerIds || slide.squad || slide.players)
        : [],
    formation: layout === "starting-xi" ? normalizePresentationLineupFormation(slide.formation) : "",
    lineup: layout === "starting-xi" ? normalizePresentationLineupAssignments(slide.lineup) : {},
    ...(layout === "build-up" ? { buildUp: normalizeBuildUp(slide.buildUp) } : {}),
    setPiecePlayId: layout === "set-piece" ? String(slide.setPiecePlayId || slide.playId || "").trim().slice(0, 120) : "",
    setPieceVariantId: layout === "set-piece" ? String(slide.setPieceVariantId || slide.variantId || "").trim().slice(0, 120) : "",
    mediaKind,
    mediaId: mediaKind ? String(slide.mediaId || "").trim().slice(0, 120) : "",
    mediaLocal: mediaKind ? Boolean(slide.mediaLocal) : false,
    mediaMimeType: mediaKind ? String(slide.mediaMimeType || "").trim().slice(0, 120) : "",
    mediaName: mediaKind ? String(slide.mediaName || "").trim().slice(0, 180) : "",
    mediaSize: mediaKind ? Math.max(0, Number(slide.mediaSize) || 0) : 0,
    mediaWidth: mediaKind === "image" ? normalizeInfoMediaSize(slide.mediaWidth, 100) : 100,
    mediaHeight: mediaKind === "image" ? normalizeInfoMediaSize(slide.mediaHeight, 100) : 100,
    mediaOffsetX: mediaKind === "image" ? normalizeInfoMediaOffset(slide.mediaOffsetX, 0) : 0,
    mediaOffsetY: mediaKind === "image" ? normalizeInfoMediaOffset(slide.mediaOffsetY, 0) : 0,
    fieldUpdatedAt: normalizeInfoSlideFieldUpdatedAt(slide.fieldUpdatedAt),
  };
}

export function normalizeDeck(deck = {}, dateValue = "", meetingType = "team") {
  const hasSavedInfoSlides = Array.isArray(deck?.infoSlides);
  const infoSlides = hasSavedInfoSlides
    ? deck.infoSlides.map((slide, index) => normalizeInfoSlide(slide, index, dateValue, meetingType)).filter((slide) => slide.id)
    : [];
  return {
    updatedAt: String(deck.updatedAt || "").trim(),
    infoSlides: hasSavedInfoSlides ? infoSlides : createDefaultInfoSlides(dateValue, meetingType),
    slideOrder: normalizeSlideOrder(deck.slideOrder),
    shapes: normalizeShapes(deck.shapes),
    slideStyles: normalizeSlideStyles(deck.slideStyles),
    textBoxes: normalizeTextBoxes(deck.textBoxes),
    textFieldStyles: normalizeTextFieldStyles(deck.textFieldStyles),
    textOverrides: normalizeTextOverrides(deck.textOverrides),
    textOverrideUpdatedAt: normalizeTextOverrideUpdatedAt(deck.textOverrideUpdatedAt),
  };
}

export function normalizeStore(store = {}) {
  const decks = store?.decks && typeof store.decks === "object" && !Array.isArray(store.decks) ? store.decks : {};
  const meetingDecks =
    store?.meetingDecks && typeof store.meetingDecks === "object" && !Array.isArray(store.meetingDecks) ? store.meetingDecks : {};
  const technicalDecks =
    meetingDecks.technical && typeof meetingDecks.technical === "object" && !Array.isArray(meetingDecks.technical)
      ? meetingDecks.technical
      : {};
  return {
    schema: presentationSchema,
    version: 1,
    decks: Object.fromEntries(
      Object.entries(decks)
        .filter(([dateValue]) => /^\d{4}-\d{2}-\d{2}$/.test(dateValue))
        .map(([dateValue, deck]) => [dateValue, normalizeDeck(deck, dateValue, "team")])
    ),
    meetingDecks: {
      technical: Object.fromEntries(
        Object.entries(technicalDecks)
          .filter(([dateValue]) => /^\d{4}-\d{2}-\d{2}$/.test(dateValue))
          .map(([dateValue, deck]) => [dateValue, normalizeDeck(deck, dateValue, "technical")])
      ),
    },
  };
}
