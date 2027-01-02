import { createArchivedPlayerVisibility } from "../squad/archived-player-visibility.mjs";
import { isScheduleTrainingEvent } from "../schedule/events.mjs";
import { isTrainingDay } from "../periodization/periodization-reuse.mjs";
import { getSlideTemplateDefaults } from "./presentation-slide-templates.mjs";
import { presentationPlayers } from "./presentation-object-tools.mjs";
import { normalizePresentationSlideStyle } from "./presentation-mode-themes.mjs";
import { normalizeTransition } from "./presentation-transition-settings.mjs";
import {
  getSetPiecePresentationCatalog, resolveSetPiecePresentationVariant,
} from "../set-pieces-room/presentation-adapter.mjs";
import { createPresentationBirthdaySlide } from "./presentation-birthday-slide.mjs";
import { buildLineupModel, buildMatchSquadModel } from "./presentation-player-models.mjs";
import {
  localMediaKinds, normalizeDateValue, addDaysToDateValue, getScheduleEventTitle,
  getMatchOpponentLabel, isMatchScheduleEvent, getSlideLabel, getSessionPitchLabel,
  getPresentationMeetingConfig,
} from "./presentation-deck-defaults.mjs";
import { normalizeSlideOrder } from "./presentation-deck-normalization.mjs";
import { isSharedMedia } from "./presentation-shared-media.mjs";

export function createPresentationSlideModel(editor) {
  const {
    getTodayValue, getPasses, getSessionForDate, getScheduleEventsForDate, getScheduleMainEvent,
    getScheduledSessionTitle, getPeriodizationDay, getTeam, getTeamName, getTeamLogoUrl,
    getSetPiecesState, getPlayerProfilesState, getBirthdayCalendar, formatDateLabel,
    getLineupPlayerOptions, getMedicalRecommendationsForDate, getPlayerSummaryForBlock,
    localMediaStore, state, localMediaAttachments, localMediaHydrationIds,
  } = editor;

  function getNextMatchContext(dateValue = state.dateValue) {
    const startDate = normalizeDateValue(dateValue, getTodayValue());
    if (!startDate) {
      return null;
    }
    for (let dayOffset = 0; dayOffset <= 14; dayOffset += 1) {
      const candidateDate = addDaysToDateValue(startDate, dayOffset);
      if (!candidateDate) {
        continue;
      }
      const rawEvents = getScheduleEventsForDate(candidateDate);
      const events = Array.isArray(rawEvents) ? rawEvents : [];
      const matchEvent = events.find(isMatchScheduleEvent);
      if (!matchEvent) {
        continue;
      }
      const matchDateValue = normalizeDateValue(matchEvent.date || matchEvent.dateValue || matchEvent.startDate, candidateDate);
      return {
        dateLabel: formatDateLabel(matchDateValue),
        dateValue: matchDateValue,
        event: matchEvent,
        eventTitle: getScheduleEventTitle(matchEvent),
        opponentLabel: getMatchOpponentLabel(matchEvent),
      };
    }
    return null;
  }

  function getResolvedPasses(dateValue, session) {
    const rawPasses = getPasses(dateValue);
    const passes = Array.isArray(rawPasses) ? rawPasses : [];
    if (passes.some((pass) => pass.dateValue === dateValue)) {
      return passes;
    }
    return [
      {
        dateValue,
        dateLabel: formatDateLabel(dateValue),
        title: getScheduledSessionTitle(dateValue) || session?.title || "Selected session",
        blockCount: Array.isArray(session?.blocks) ? session.blocks.length : 0,
        totalMinutes: getSessionTotalMinutes(session),
      },
      ...passes,
    ];
  }

  function getSessionTotalMinutes(session = {}) {
    return (Array.isArray(session?.blocks) ? session.blocks : []).reduce(
      (total, block) => total + (Number(block?.minutes) || 0),
      0
    );
  }

  function buildSetPieceModel(infoSlide = {}, slideId = "") {
    const setPiecesState = getSetPiecesState();
    const playerProfilesState = getPlayerProfilesState();
    const catalog = getSetPiecePresentationCatalog(setPiecesState, playerProfilesState);
    const requestedPlayId = String(infoSlide.setPiecePlayId || "").trim();
    const requestedVariantId = String(infoSlide.setPieceVariantId || "").trim();
    const selectedPlay = requestedPlayId
      ? catalog.find((play) => play.id === requestedPlayId) || null
      : catalog[0] || null;
    const selectedVariant = requestedVariantId
      ? selectedPlay?.variants.find((variant) => variant.id === requestedVariantId) || null
      : selectedPlay?.variants[0] || null;
    const phaseId = state.setPiecePhaseBySlide[slideId] || "";
    const resolved = selectedPlay && selectedVariant
      ? resolveSetPiecePresentationVariant(setPiecesState, playerProfilesState, {
          playId: selectedPlay.id,
          variantId: selectedVariant.id,
          phaseId,
        })
      : null;
    return {
      available: Boolean(resolved),
      catalog,
      playId: selectedPlay?.id || "",
      variantId: selectedVariant?.id || "",
      playback: { ...state.setPiecePlayback },
      ...(resolved || {}),
    };
  }

  function getBrandModel() {
    const team = getTeam() || {};
    const teamName = getTeamName(team) || team.name || "Football Science";
    return {
      teamName,
      logoUrl: getTeamLogoUrl(team),
      primaryColor: team.primaryColor || team.primary_color,
      secondaryColor: team.secondaryColor || team.secondary_color,
      fallbackLogoUrl: "assets/football-science-logo.png",
    };
  }

  function getDeckLocalMediaReferences(deck = {}) {
    const references = [];
    (deck.infoSlides || []).forEach((slide) => {
      if (localMediaKinds.has(slide.mediaKind) && slide.mediaId) {
        references.push({ id: slide.mediaId, kind: slide.mediaKind, size: slide.mediaSize, mime: slide.mediaMimeType, name: slide.mediaName });
      }
    });
    Object.values(deck.textBoxes || {}).forEach((boxes) => {
      (boxes || []).forEach((box) => {
        if (localMediaKinds.has(box.kind) && box.mediaId && !box.playerId) {
          references.push({ id: box.mediaId, kind: box.kind, size: box.mediaSize, mime: box.mediaMimeType, name: box.mediaName });
        }
      });
    });
    return references;
  }

  function scheduleMediaHydration(references) {
    references.forEach(ref => {
      const { id, kind } = ref;
      if (isSharedMedia(id)) return editor.sharedMedia?.hydrate(ref);
      if (localMediaAttachments.has(id) || localMediaHydrationIds.has(id)) return;
      localMediaHydrationIds.add(id);
      Promise.resolve(localMediaStore.resolve(id))
        .then((record) => {
          if (record?.status === "ready" && record.file) {
            editor.media.cacheLocalMediaAttachment(id, record.file, kind, record);
            return;
          }
          localMediaAttachments.set(id, {
            kind,
            name: String(record?.name || "").trim(),
            status: String(record?.status || "missing"),
            url: "",
          });
        })
        .catch(() => {
          localMediaAttachments.set(id, { kind, status: "unavailable", url: "" });
        })
        .finally(() => {
          localMediaHydrationIds.delete(id);
          if (state.isOpen) editor.stage.render();
        });
    });
  }

  function hydrateTextBoxesForRender(textBoxes = []) {
    return (Array.isArray(textBoxes) ? textBoxes : []).map((box) => {
      if (!localMediaKinds.has(String(box.kind || "").trim())) {
        return box;
      }
      if (box.playerId) {
        const profiles = getPlayerProfilesState();
        // Keep the object count intact for capacity checks, without projecting the saved name.
        if (createArchivedPlayerVisibility(profiles)(box.playerId)) return { id: box.id, hiddenByArchive: true };
        const player = presentationPlayers(profiles).find(p => p.id === box.playerId);
        return { ...box, mediaSrc: player?.photoUrl || "", mediaName: player?.name || box.text, mediaStatus: player?.photoUrl ? "ready" : "missing" };
      }
      const attachment = localMediaAttachments.get(String(box.mediaId || "").trim());
      if (!attachment?.url) {
        return {
          ...box,
          mediaStatus: localMediaHydrationIds.has(String(box.mediaId || "").trim())
            ? "loading"
            : attachment?.status || "missing",
        };
      }
      return {
        ...box,
        mediaSrc: attachment.url,
        mediaName: box.mediaName || attachment.name,
        mediaMimeType: box.mediaMimeType || attachment.mimeType,
        mediaStatus: "ready",
      };
    });
  }

  function hydrateInfoSlideForRender(infoSlide = {}) {
    if (!localMediaKinds.has(String(infoSlide.mediaKind || "").trim())) {
      return infoSlide;
    }
    const attachment = localMediaAttachments.get(String(infoSlide.mediaId || "").trim());
    if (!attachment?.url) {
      return {
        ...infoSlide,
        mediaStatus: localMediaHydrationIds.has(String(infoSlide.mediaId || "").trim())
          ? "loading"
          : attachment?.status || "missing",
      };
    }
    return {
      ...infoSlide,
      mediaSrc: attachment.url,
      mediaName: infoSlide.mediaName || attachment.name,
      mediaMimeType: infoSlide.mediaMimeType || attachment.mimeType,
      mediaStatus: "ready",
    };
  }

  function applySlideStyle(deck, slide, fallbackStyle = {}) {
    const readOnly = slide.readOnly === true;
    const style = normalizePresentationSlideStyle(readOnly ? slide.style : deck.slideStyles?.[slide.id], fallbackStyle);
    return {
      ...slide,
      accentColor: style.accentColor,
      style,
      transition: normalizeTransition(readOnly ? undefined : deck.slideTransitions?.[slide.id]),
      shapes: readOnly ? [] : deck.shapes?.[slide.id] || [],
      textBoxes: readOnly ? [] : hydrateTextBoxesForRender(deck.textBoxes?.[slide.id] || []),
      textFieldStyles: readOnly ? {} : deck.textFieldStyles?.[slide.id] || {},
      textOverrides: readOnly ? {} : deck.textOverrides?.[slide.id] || {},
      infoSlide: slide.infoSlide ? hydrateInfoSlideForRender(slide.infoSlide) : slide.infoSlide,
    };
  }

  // Even an empty date has a generated Session Planner object. A meeting can
  // also share its date with a training event that is not the main event.
  function hasTraining(dateValue, session = getSessionForDate(dateValue),
    events = getScheduleEventsForDate(dateValue), periodization = getPeriodizationDay(dateValue)) {
    return Boolean(session?.blocks?.length || events?.some(event => event && isScheduleTrainingEvent(event))
      || isTrainingDay(periodization));
  }

  function buildSlides(deck, session, dateValue, matchContext = null, birthdayCalendar = {}, training = hasTraining(dateValue, session)) {
    const blocks = Array.isArray(session?.blocks) ? session.blocks : [];
    const lineupPlayerOptions = getLineupPlayerOptions(dateValue);
    const isArchived = createArchivedPlayerVisibility(getPlayerProfilesState());
    const leaderboardSnapshot = deck.infoSlides.some((infoSlide) => infoSlide.layout === "leaderboard")
      ? editor.leaderboard.readLeaderboardSnapshot()
      : null;
    const birthdaySlideDefinition = createPresentationBirthdaySlide({
      birthdayCalendar,
      dateValue,
      meetingType: state.meetingType,
    });
    const birthdaySlide = birthdaySlideDefinition
      ? applySlideStyle(deck, birthdaySlideDefinition, birthdaySlideDefinition.style)
      : null;
    const naturalSlides = [
      applySlideStyle(deck, { id: "cover", type: "cover", label: "Cover" }, { accentColor: "#22c55e" }),
      ...deck.infoSlides.map((infoSlide, index) => {
        const isLineupSlide = infoSlide.layout === "starting-xi";
        const isMatchSquadSlide = infoSlide.layout === "match-squad";
        const isSetPieceSlide = infoSlide.layout === "set-piece";
        const isLeaderboardSlide = infoSlide.layout === "leaderboard";
        const slideType = isLineupSlide
          ? "lineup"
          : isMatchSquadSlide
            ? "match-squad"
            : isSetPieceSlide
              ? "set-piece"
              : isLeaderboardSlide
                ? "leaderboard"
                : "info";
        const fallbackLabel = isLineupSlide
          ? "Starting XI"
          : isMatchSquadSlide
            ? "Match Squad"
            : isSetPieceSlide
              ? "Set Piece"
              : isLeaderboardSlide
                ? "Leaderboard"
                : "Info";
        const baseSlide = applySlideStyle(
          deck,
          {
            id: infoSlide.id,
            type: slideType,
            label: infoSlide.layout === "build-up" && infoSlide.title === getSlideTemplateDefaults("build-up").title
              ? "Build-up" : getSlideLabel(infoSlide.title, index ? `Slide ${index + 1}` : fallbackLabel),
            infoSlide,
          },
          { accentColor: infoSlide.accentColor, textColor: infoSlide.textColor }
        );
        if (isLineupSlide) {
          return {
            ...baseSlide,
            lineup: buildLineupModel(infoSlide, lineupPlayerOptions, deck, matchContext, isArchived),
          };
        }
        if (isMatchSquadSlide) {
          return {
            ...baseSlide,
            matchSquad: buildMatchSquadModel(infoSlide, lineupPlayerOptions, matchContext, isArchived),
          };
        }
        if (isSetPieceSlide) {
          return {
            ...baseSlide,
            setPiece: buildSetPieceModel(infoSlide, baseSlide.id),
          };
        }
        if (isLeaderboardSlide) {
          return {
            ...baseSlide,
            leaderboard: leaderboardSnapshot,
          };
        }
        return baseSlide;
      }),
      ...(training || !deck.overviewHidden ? [applySlideStyle(deck, {
        id: "overview", type: "overview", label: "Overview", removableOverview: !training,
      }, { accentColor: "#22c55e" })] : []),
      ...blocks.map((block, index) =>
        applySlideStyle(
          deck,
          {
            id: block.id || `block-${index + 1}`,
            type: "block",
            label: block.label || `Block ${index + 1}`,
            block,
            playerSummary: getPlayerSummaryForBlock(dateValue, block, index),
          },
          { accentColor: "#f59e0b", glowColor: "#b45309" }
        )
      ),
    ];
    const slideById = new Map(naturalSlides.map((slide) => [slide.id, slide]));
    const orderedSlides = normalizeSlideOrder(deck.slideOrder)
      .map((slideId) => slideById.get(slideId))
      .filter(Boolean);
    const orderedIds = new Set(orderedSlides.map((slide) => slide.id));
    naturalSlides.forEach((slide) => {
      if (!orderedIds.has(slide.id)) {
        orderedSlides.push(slide);
      }
    });
    const resolvedSlides = birthdaySlide
      ? orderedSlides.filter((slide) => slide.id !== birthdaySlide.id)
      : orderedSlides;
    if (birthdaySlide) {
      const coverIndex = resolvedSlides.findIndex((slide) => slide.id === "cover");
      resolvedSlides.splice(Math.max(0, coverIndex + 1), 0, birthdaySlide);
    }
    return resolvedSlides.map((slide, index) => ({ ...slide, index }));
  }

  function buildModel() {
    const dateValue = normalizeDateValue(state.dateValue, getTodayValue());
    const meetingConfig = getPresentationMeetingConfig(state.meetingType);
    const session = getSessionForDate(dateValue) || { blocks: [] };
    const deck = editor.decks.getDeckForDate(dateValue);
    const media = getDeckLocalMediaReferences(deck);
    scheduleMediaHydration(media);
    const events = getScheduleEventsForDate(dateValue);
    const event = getScheduleMainEvent(events) || null;
    const periodization = getPeriodizationDay(dateValue) || {};
    const blocks = Array.isArray(session.blocks) ? session.blocks : [];
    const matchContext = getNextMatchContext(dateValue);
    const birthdayCalendar = meetingConfig.id === "team" ? getBirthdayCalendar(dateValue) || {} : {};
    const training = hasTraining(dateValue, session, events, periodization);
    const slides = buildSlides(deck, session, dateValue, matchContext, birthdayCalendar, training);
    state.slideIndex = Math.min(Math.max(0, state.slideIndex), Math.max(0, slides.length - 1));
    const trainingTitle = String(session.title || getScheduledSessionTitle(dateValue) || event?.title || "Training Session").trim();
    const title = meetingConfig.coverTitle || trainingTitle;
    const passTypeLabel =
      meetingConfig.id === "technical"
        ? meetingConfig.passTypeLabel
        : event?.title || periodization.sessionType || "Training briefing";
    const brand = getBrandModel();
    return {
      accentColor: "#22c55e",
      blockCount: blocks.length,
      blocks,
      brand,
      presentationPlayers: presentationPlayers(getPlayerProfilesState()),
      canViewLeaderboard: editor.leaderboard.mayViewLeaderboard(),
      dateLabel: formatDateLabel(dateValue),
      dateValue,
      editorOpen: state.editorOpen,
      canUndo: state.undoStack.length > 0,
      canRedo: state.redoStack.length > 0,
      event,
      activeShapeTarget: state.activeShapeTarget ? { ...state.activeShapeTarget } : null,
      activeTextTarget: state.activeTextTarget ? { ...state.activeTextTarget } : null,
      contextMenu: state.contextMenu ? { ...state.contextMenu } : null,
      infoSlideCount: slides.filter((slide) => Boolean(slide.infoSlide)).length,
      loadLabel: periodization.physicalLoad || event?.type || "Not set",
      medicalRecommendations: getMedicalRecommendationsForDate(dateValue),
      matchContext,
      meetingLabel: meetingConfig.label,
      viewOnly: Boolean(editor.access?.viewing()),
      sharedMediaEnabled: Boolean(editor.sharedMedia),
      localMediaCount: new Set(media.filter(ref => !isSharedMedia(ref.id)).map(ref => ref.id)).size,
      canManageAccess: Boolean(editor.access?.canManage()) && !state.presenting,
      restrictedAccess: Boolean(deck.access),
      meetingType: meetingConfig.id,
      overviewHidden: !training && Boolean(deck.overviewHidden),
      passTypeLabel,
      passes: getResolvedPasses(dateValue, session),
      periodization,
      pitchLabel: periodization.pitchSize || getSessionPitchLabel(blocks),
      presenting: state.presenting,
      sessionTheme: session.theme || periodization.mainFocus || "",
      sessionTitle: title,
      trainingTitle,
      sendDateValue: addDaysToDateValue(dateValue, 1),
      shapeDrawTool: state.shapeDrawTool,
      slideIndex: state.slideIndex,
      slides,
      teamName: brand.teamName,
      textToolbarOpen: !state.presenting,
      totalMinutes: getSessionTotalMinutes(session),
    };
  }

  return { getNextMatchContext, applySlideStyle, hasTraining, buildSlides, buildModel };
}
