import {
  normalizeFontSize, normalizeHexColor, normalizeInfoMediaOffset, normalizeInfoMediaSize,
} from "./presentation-style-values.mjs";
import {
  getPresentationThemePreset, normalizePresentationSlideStyle,
} from "./presentation-mode-themes.mjs";
import { getSetPiecePresentationCatalog } from "../set-pieces-room/presentation-adapter.mjs";
import {
  normalizePresentationLineupAssignments, normalizePresentationLineupFormation,
  normalizePresentationMatchSquadPlayerIds,
} from "./presentation-lineup-contract.mjs";
import { maxTextOverrideLength, markInfoSlideFieldsUpdatedAt } from "./presentation-deck-defaults.mjs";
import {
  normalizeTextOverrides, markTextOverrideUpdatedAt, normalizeTextFieldStyles,
  normalizeInfoSlide,
} from "./presentation-deck-normalization.mjs";
import { shiftTextMotion } from "./presentation-text-motion-edits.mjs";
import { shiftTextRuns } from "./presentation-text-runs.mjs";

function withEditedRanges(deck, { slideId, field, runs, baseValue, edits }, value) {
  const styles = deck.textFieldStyles?.[slideId];
  const style = styles?.[field];
  let motion = typeof baseValue === "string" ? shiftTextMotion(style?.motion, baseValue, value, edits) : style?.motion;
  if (!Array.isArray(runs) && motion === style?.motion) return deck;
  // Title normalization removes leading spaces, unlike body and box text.
  if (field === "info.title" && value !== value.trimStart()) {
    motion = shiftTextMotion(motion, value, value.trimStart());
    runs = shiftTextRuns(runs ?? style?.runs, value, value.trimStart());
  }
  return { ...deck, textFieldStyles: normalizeTextFieldStyles({
    ...deck.textFieldStyles, [slideId]: { ...styles, [field]: { ...style, motion, runs: runs ?? style?.runs } },
  }) };
}

export function createPresentationFieldUpdates(editor) {
  const { getSetPiecesState, getPlayerProfilesState, state } = editor;

  function updateInfoSlideField(slideId, field, value, options = {}) {
    const allowedFields = new Set(["title", "body", "fontSize", "accentColor", "textColor"]);
    if (!allowedFields.has(field) || !slideId) {
      return;
    }
    const updatedAt = new Date().toISOString();
    editor.decks.writeDeckForDate(options.dateValue || state.dateValue, (deck) => ({
      ...withEditedRanges(deck, options, value),
      infoSlides: deck.infoSlides.map((slide) =>
        slide.id === slideId
          ? normalizeInfoSlide(
              markInfoSlideFieldsUpdatedAt({
                ...slide,
                [field]:
                  field === "fontSize"
                    ? normalizeFontSize(value)
                    : field === "accentColor" || field === "textColor"
                      ? normalizeHexColor(value, slide[field])
                      : String(value ?? ""),
              }, [field], updatedAt),
              0,
              options.dateValue || state.dateValue,
              options.meetingType || state.meetingType
            )
          : slide
      ),
      slideStyles:
        field === "accentColor" || field === "textColor"
          ? {
              ...deck.slideStyles,
              [slideId]: normalizePresentationSlideStyle(
                {
                  ...(deck.slideStyles?.[slideId] || {}),
                  theme: "custom",
                  [field]: normalizeHexColor(value, deck.slideStyles?.[slideId]?.[field]),
                },
                deck.slideStyles?.[slideId]
              ),
            }
          : deck.slideStyles,
    }), options);
    if (options.render) {
      editor.stage.render();
    }
  }

  function updateInfoMediaLayout(slideId = "", layout = {}) {
    const safeSlideId = String(slideId || "").trim();
    if (!safeSlideId) {
      return;
    }
    const updatedAt = new Date().toISOString();
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      infoSlides: deck.infoSlides.map((slide) =>
        slide.id === safeSlideId && slide.mediaKind === "image"
          ? normalizeInfoSlide(
              markInfoSlideFieldsUpdatedAt({
                ...slide,
                mediaWidth: normalizeInfoMediaSize(layout.mediaWidth, slide.mediaWidth),
                mediaHeight: normalizeInfoMediaSize(layout.mediaHeight, slide.mediaHeight),
                mediaOffsetX: normalizeInfoMediaOffset(layout.mediaOffsetX, slide.mediaOffsetX),
                mediaOffsetY: normalizeInfoMediaOffset(layout.mediaOffsetY, slide.mediaOffsetY),
              }, ["mediaWidth", "mediaHeight", "mediaOffsetX", "mediaOffsetY"], updatedAt),
              0,
              state.dateValue,
              state.meetingType
            )
          : slide
      ),
    }));
    editor.stage.render();
  }

  function updateMatchSquadPlayer(slideId = "", playerId = "", selected = false) {
    const safeSlideId = String(slideId || "").trim();
    const safePlayerId = String(playerId || "").trim();
    if (!safeSlideId || !safePlayerId) {
      return;
    }
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      infoSlides: deck.infoSlides.map((slide) => {
        if (slide.id !== safeSlideId || slide.layout !== "match-squad") {
          return slide;
        }
        const currentIds = normalizePresentationMatchSquadPlayerIds(slide.matchSquadPlayerIds);
        const nextIds = selected
          ? [...currentIds.filter((id) => id !== safePlayerId), safePlayerId]
          : currentIds.filter((id) => id !== safePlayerId);
        return normalizeInfoSlide(
          {
            ...slide,
            matchSquadPlayerIds: nextIds,
          },
          0,
          state.dateValue
        );
      }),
    }));
    editor.stage.render();
  }

  function updateLineupFormation(slideId = "", formation = "") {
    const safeSlideId = String(slideId || "").trim();
    if (!safeSlideId) {
      return;
    }
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      infoSlides: deck.infoSlides.map((slide) =>
        slide.id === safeSlideId && slide.layout === "starting-xi"
          ? normalizeInfoSlide(
              {
                ...slide,
                formation: normalizePresentationLineupFormation(formation),
              },
              0,
              state.dateValue
            )
          : slide
      ),
    }));
    editor.stage.render();
  }

  function updateLineupSlotPlayer(slideId = "", slotId = "", playerId = "") {
    const safeSlideId = String(slideId || "").trim();
    const safeSlotId = String(slotId || "").trim();
    if (!safeSlideId || !safeSlotId) {
      return;
    }
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      infoSlides: deck.infoSlides.map((slide) => {
        if (slide.id !== safeSlideId || slide.layout !== "starting-xi") {
          return slide;
        }
        const nextLineup = normalizePresentationLineupAssignments({
          ...slide.lineup,
          [safeSlotId]: String(playerId || "").trim(),
        });
        if (!String(playerId || "").trim()) {
          delete nextLineup[safeSlotId];
        }
        return normalizeInfoSlide(
          {
            ...slide,
            lineup: nextLineup,
          },
          0,
          state.dateValue
        );
      }),
    }));
    editor.stage.render();
  }

  function updateSetPieceSource(slideId = "", selection = {}) {
    const safeSlideId = String(slideId || "").trim();
    if (!safeSlideId) return;
    const catalog = getSetPiecePresentationCatalog(getSetPiecesState(), getPlayerProfilesState());
    const currentSlide = editor.decks.getDeckForDate().infoSlides.find((slide) => slide.id === safeSlideId && slide.layout === "set-piece");
    if (!currentSlide) return;
    const playId = String(selection.playId || currentSlide.setPiecePlayId || "").trim();
    const play = catalog.find((item) => item.id === playId) || catalog[0] || null;
    const requestedVariantId = selection.playId ? "" : String(selection.variantId || currentSlide.setPieceVariantId || "").trim();
    const variant = play?.variants.find((item) => item.id === requestedVariantId) || play?.variants[0] || null;
    editor.setPieces.setPiecePlayback.stop({ resetFrame: false });
    delete state.setPiecePhaseBySlide[safeSlideId];
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      infoSlides: deck.infoSlides.map((slide) => (
        slide.id === safeSlideId && slide.layout === "set-piece"
          ? normalizeInfoSlide({
              ...slide,
              title: play && variant ? `${play.title} · ${variant.title}` : "Set Piece",
              setPiecePlayId: play?.id || "",
              setPieceVariantId: variant?.id || "",
            }, 0, state.dateValue, state.meetingType)
          : slide
      )),
    }));
    editor.stage.render();
  }

  function updateCurrentSlideStyle(field, value) {
    const allowedFields = new Set(["theme", "palette", "accentColor", "backgroundColor", "glowColor", "textColor"]);
    if (!allowedFields.has(field)) {
      return;
    }
    const currentSlide = editor.model.buildModel().slides[state.slideIndex];
    if (!currentSlide?.id || currentSlide.readOnly) {
      return;
    }
    editor.decks.writeDeckForDate(state.dateValue, (deck) => {
      const currentStyle = normalizePresentationSlideStyle(deck.slideStyles?.[currentSlide.id], currentSlide.style);
      let nextStyle;
      if (field === "palette") {
        nextStyle = normalizePresentationSlideStyle(value, currentStyle);
      } else if (field === "theme") {
        const themeValue = String(value || "").trim();
        if (themeValue === "custom") {
          nextStyle = normalizePresentationSlideStyle({ ...currentStyle, theme: "custom" }, currentSlide.style);
        } else {
          const preset = getPresentationThemePreset(themeValue);
          nextStyle = normalizePresentationSlideStyle(
            {
              theme: preset.value,
              accentColor: preset.accentColor,
              backgroundColor: preset.backgroundColor,
              glowColor: preset.glowColor,
              textColor: preset.textColor,
            },
            currentSlide.style
          );
        }
      } else {
        nextStyle = normalizePresentationSlideStyle(
          {
            ...currentStyle,
            theme: "custom",
            [field]: normalizeHexColor(value, currentStyle[field]),
          },
          currentSlide.style
        );
      }
      return {
        ...deck,
        slideStyles: {
          ...deck.slideStyles,
          [currentSlide.id]: nextStyle,
        },
      };
    });
    editor.stage.render();
  }

  function updateTextOverride(slideId = "", field = "", value = "", options = {}) {
    const safeSlideId = String(slideId || "").trim();
    const safeField = String(field || "").trim();
    if (!safeSlideId || !safeField) {
      return;
    }
    const nextValue = String(value ?? "").slice(0, maxTextOverrideLength);
    editor.decks.writeDeckForDate(options.dateValue || state.dateValue, (deck) => {
      const currentFields = deck.textOverrides?.[safeSlideId] || {};
      if (Object.prototype.hasOwnProperty.call(currentFields, safeField) && String(currentFields[safeField] ?? "") === nextValue) {
        return deck;
      }
      const updatedAt = new Date().toISOString();
      return {
        ...withEditedRanges(deck, options, nextValue),
        textOverrides: normalizeTextOverrides({
          ...deck.textOverrides,
          [safeSlideId]: {
            ...currentFields,
            [safeField]: nextValue,
          },
        }),
        textOverrideUpdatedAt: markTextOverrideUpdatedAt(deck, safeSlideId, safeField, updatedAt),
      };
    }, options);
  }

  function updateTextFieldLayout(slideId = "", field = "", layout = {}) {
    const safeSlideId = String(slideId || "").trim();
    const safeField = String(field || "").trim();
    if (!safeSlideId || !safeField) {
      return;
    }
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      textFieldStyles: normalizeTextFieldStyles({
        ...deck.textFieldStyles,
        [safeSlideId]: {
          ...(deck.textFieldStyles?.[safeSlideId] || {}),
          [safeField]: {
            ...(deck.textFieldStyles?.[safeSlideId]?.[safeField] || {}),
            ...layout,
          },
        },
      }),
    }));
    state.activeShapeTarget = null;
    state.activeTextTarget = { field: safeField, infoId: state.activeTextTarget?.infoId || "", slideId: safeSlideId, textBoxId: "" };
    editor.stage.render();
    editor.selection.focusActiveTextElement();
  }

  return {
    updateInfoSlideField, updateInfoMediaLayout, updateMatchSquadPlayer, updateLineupFormation,
    updateLineupSlotPlayer, updateSetPieceSource, updateCurrentSlideStyle, updateTextOverride,
    updateTextFieldLayout,
  };
}
