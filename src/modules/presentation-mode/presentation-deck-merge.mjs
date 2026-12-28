import {
  maxTextOverrideLength, infoSlideMergeFields, clonePlain, getPresentationTimestampMs,
} from "./presentation-deck-defaults.mjs";
import {
  normalizeTextOverrides, normalizeTextOverrideUpdatedAt, normalizeInfoSlide, normalizeDeck,
  isPresentationWriter,
  normalizeStore,
} from "./presentation-deck-normalization.mjs";

function parsePresentationStoreValue(value) {
  if (value && typeof value === "object") {
    return value;
  }
  try {
    return JSON.parse(String(value || "{}"));
  } catch {
    return {};
  }
}

function hasTextOverrideField(deck = {}, slideId = "", field = "") {
  const fields = deck.textOverrides?.[slideId];
  return Boolean(fields && Object.prototype.hasOwnProperty.call(fields, field));
}

function hasTextOverrideFieldTimestamp(deck = {}, slideId = "", field = "") {
  const fields = deck.textOverrideUpdatedAt?.[slideId];
  return Boolean(fields && Object.prototype.hasOwnProperty.call(fields, field) && String(fields[field] || "").trim());
}

function getTextOverrideFieldUpdatedAtMs(deck = {}, slideId = "", field = "") {
  const explicitTimestamp = getPresentationTimestampMs(deck.textOverrideUpdatedAt?.[slideId]?.[field]);
  if (explicitTimestamp) {
    return explicitTimestamp;
  }
  return hasTextOverrideField(deck, slideId, field) ? getPresentationTimestampMs(deck.updatedAt) : 0;
}

function getTextOverrideFieldUpdatedAt(deck = {}, slideId = "", field = "") {
  return String(deck.textOverrideUpdatedAt?.[slideId]?.[field] || deck.updatedAt || "").trim();
}

function mergeTextOverrideFieldsPreservingNewest(localDeck = {}, syncedDeck = {}) {
  const textOverrides = {};
  const textOverrideUpdatedAt = {};
  const slideIds = new Set([
    ...Object.keys(localDeck.textOverrides || {}),
    ...Object.keys(syncedDeck.textOverrides || {}),
  ]);

  slideIds.forEach((slideId) => {
    const fieldIds = new Set([
      ...Object.keys(localDeck.textOverrides?.[slideId] || {}),
      ...Object.keys(syncedDeck.textOverrides?.[slideId] || {}),
    ]);

    fieldIds.forEach((field) => {
      const localHasField = hasTextOverrideField(localDeck, slideId, field);
      const syncedHasField = hasTextOverrideField(syncedDeck, slideId, field);
      if (!localHasField && !syncedHasField) {
        return;
      }
      const localHasTimestamp = hasTextOverrideFieldTimestamp(localDeck, slideId, field);
      const syncedHasTimestamp = hasTextOverrideFieldTimestamp(syncedDeck, slideId, field);
      const localUpdatedAt = getTextOverrideFieldUpdatedAtMs(localDeck, slideId, field);
      const syncedUpdatedAt = getTextOverrideFieldUpdatedAtMs(syncedDeck, slideId, field);
      const useLocal =
        localHasField &&
        (!syncedHasField ||
          (localHasTimestamp && !syncedHasTimestamp) ||
          localUpdatedAt >= syncedUpdatedAt);
      const sourceDeck = useLocal ? localDeck : syncedDeck;
      const sourceTimestamp = getTextOverrideFieldUpdatedAt(sourceDeck, slideId, field);

      textOverrides[slideId] = {
        ...(textOverrides[slideId] || {}),
        [field]: String(sourceDeck.textOverrides?.[slideId]?.[field] ?? "").slice(0, maxTextOverrideLength),
      };
      if (sourceTimestamp) {
        textOverrideUpdatedAt[slideId] = {
          ...(textOverrideUpdatedAt[slideId] || {}),
          [field]: sourceTimestamp,
        };
      }
    });
  });

  return {
    textOverrides: normalizeTextOverrides(textOverrides),
    textOverrideUpdatedAt: normalizeTextOverrideUpdatedAt(textOverrideUpdatedAt),
  };
}

function getInfoSlideFieldUpdatedAtMs(slide = {}, deck = {}, field = "") {
  return getPresentationTimestampMs(slide.fieldUpdatedAt?.[field] || deck.updatedAt);
}

function mergeInfoSlideFieldsPreservingNewest(localDeck = {}, syncedDeck = {}, baseDeck = {}, dateValue = "", meetingType = "team") {
  const localById = new Map((localDeck.infoSlides || []).map((slide) => [slide.id, slide]));
  const syncedById = new Map((syncedDeck.infoSlides || []).map((slide) => [slide.id, slide]));

  return (baseDeck.infoSlides || []).map((baseSlide, index) => {
    const localSlide = localById.get(baseSlide.id);
    const syncedSlide = syncedById.get(baseSlide.id);
    if (!localSlide || !syncedSlide) return baseSlide;
    const merged = { ...baseSlide, fieldUpdatedAt: {} };
    infoSlideMergeFields.forEach((field) => {
      const localHasTimestamp = Boolean(getPresentationTimestampMs(localSlide.fieldUpdatedAt?.[field]));
      const syncedHasTimestamp = Boolean(getPresentationTimestampMs(syncedSlide.fieldUpdatedAt?.[field]));
      const localUpdatedAt = getInfoSlideFieldUpdatedAtMs(localSlide, localDeck, field);
      const syncedUpdatedAt = getInfoSlideFieldUpdatedAtMs(syncedSlide, syncedDeck, field);
      const useLocal =
        (localHasTimestamp && !syncedHasTimestamp)
        || (localHasTimestamp === syncedHasTimestamp && localUpdatedAt >= syncedUpdatedAt);
      const source = useLocal ? localSlide : syncedSlide;
      merged[field] = clonePlain(source[field]);
      const timestamp = String(source.fieldUpdatedAt?.[field] || "").trim();
      if (timestamp) merged.fieldUpdatedAt[field] = timestamp;
    });
    return normalizeInfoSlide(merged, index, dateValue, meetingType);
  });
}

function mergePresentationDeckBucket(localDecks = {}, syncedDecks = {}, meetingType = "team") {
  const dateValues = new Set([...Object.keys(localDecks || {}), ...Object.keys(syncedDecks || {})]);
  const decks = {};

  dateValues.forEach((dateValue) => {
    const hasLocalDeck = Object.prototype.hasOwnProperty.call(localDecks || {}, dateValue);
    const hasSyncedDeck = Object.prototype.hasOwnProperty.call(syncedDecks || {}, dateValue);
    if (!hasLocalDeck && !hasSyncedDeck) {
      return;
    }
    if (!hasLocalDeck) {
      decks[dateValue] = normalizeDeck(syncedDecks[dateValue], dateValue, meetingType);
      return;
    }
    if (!hasSyncedDeck) {
      if (localDecks[dateValue]?.access) return;
      decks[dateValue] = normalizeDeck(localDecks[dateValue], dateValue, meetingType);
      return;
    }

    const localDeck = normalizeDeck(localDecks[dateValue], dateValue, meetingType);
    const syncedDeck = normalizeDeck(syncedDecks[dateValue], dateValue, meetingType);
    // Never merge cached text across a lock, a change of viewers or an unlock.
    if ((syncedDeck.access || localDeck.access) && !(isPresentationWriter(syncedDeck.access?.mode)
      && syncedDeck.access.mode === localDeck.access?.mode && syncedDeck.access.userId === localDeck.access.userId
      && syncedDeck.access.version === localDeck.access.version)) {
      decks[dateValue] = syncedDeck;
      return;
    }
    const localUpdatedAt = getPresentationTimestampMs(localDeck.updatedAt);
    const syncedUpdatedAt = getPresentationTimestampMs(syncedDeck.updatedAt);
    const baseDeck = syncedUpdatedAt > localUpdatedAt ? syncedDeck : localDeck;
    const mergedOverrides = mergeTextOverrideFieldsPreservingNewest(localDeck, syncedDeck);
    const mergedInfoSlides = mergeInfoSlideFieldsPreservingNewest(localDeck, syncedDeck, baseDeck, dateValue, meetingType);

    decks[dateValue] = normalizeDeck(
      {
        ...baseDeck,
        ...mergedOverrides,
        infoSlides: mergedInfoSlides,
      },
      dateValue,
      meetingType
    );
  });

  return decks;
}

export function mergeDashboardPresentationStatePreservingLocalEdits(localValue, syncedValue) {
  const localStore = normalizeStore(parsePresentationStoreValue(localValue));
  const syncedStore = normalizeStore(parsePresentationStoreValue(syncedValue));
  const decks = mergePresentationDeckBucket(localStore.decks, syncedStore.decks, "team");
  const technicalDecks = mergePresentationDeckBucket(
    localStore.meetingDecks?.technical,
    syncedStore.meetingDecks?.technical,
    "technical"
  );

  return JSON.stringify(
    normalizeStore({
      decks,
      meetingDecks: {
        technical: technicalDecks,
      },
    })
  );
}
