import { defaultMiniGamePrincipleId } from "./constants/miniGamePrinciples.js";
import { defaultVideoAnalysisOutcome } from "./constants/outcomes.js";
import { defaultVideoAnalysisPhase } from "./constants/phases.js";
import { defaultVideoAnalysisSubPhase } from "./constants/subPhases.js";
import { createDefaultCodingTemplate } from "./services/codingTemplateService.js";
import { createInitialPresentationWorkspace } from "./services/presentationService.js";
import { createReviewSections } from "./services/reviewSessionService.js";
import { createDefaultTimelineWorkspace } from "./domain/timelineWorkspace.model.js";
import { staffIdentity } from "./timeline/timeline.staff.js";
import { createInitialMediaProductionState } from "./services/mediaProductionService.js";
import { createInitialClipIntelligenceState } from "./services/clipAnalyticsService.js";
import { selectPerformanceSquadPlayers } from "../performance/performance-squad-roster.mjs";

const nonSquadRosterTypes = new Set([
  "academy",
  "external",
  "guest",
  "guestplayer",
  "guest-player",
  "inactive",
  "inactive-guest",
  "loan",
  "temp",
  "temporary",
  "training-guest",
  "trainingguest",
  "trial",
  "trialist",
]);

function normalizeRosterType(value = "") {
  return String(value || "").trim().toLowerCase().replace(/[_\s]+/g, "-");
}

function isFalseLike(value) {
  if (value === false || value === 0) return true;
  const text = String(value ?? "").trim().toLowerCase();
  return text === "false" || text === "0" || text === "no";
}

export function isVideoAnalysisSquadPlayer(player = {}) {
  if (isFalseLike(player.countsInSquad ?? player.counts_in_squad)) return false;
  const rosterType = normalizeRosterType(player.rosterType || player.roster_type || player.playerType || player.player_type || player.squadType || player.squad_type);
  if (rosterType && nonSquadRosterTypes.has(rosterType)) return false;
  return true;
}

function normalizePlayer(player = {}, eligibleForUnit = false) {
  const id = String(player.id || player.playerId || player.player_id || "").trim();
  const name = String(player.name || player.playerName || player.player_label || "").trim();
  if (!id || !name) return null;
  return {
    id,
    name,
    number: String(player.number === 0 ? 0 : player.number || player.shirtNumber || player.shirt_number || ""),
    position: String(player.position || player.primaryRole || player.role || ""),
    roleGroup: String(player.roleGroup || "").toLowerCase(),
    eligibleForUnit,
  };
}

export function normalizeVideoAnalysisPlayers(state = {}) {
  const players = Array.isArray(state.players) ? state.players : [];
  const eligible = new Set(selectPerformanceSquadPlayers(state));
  return players.filter(isVideoAnalysisSquadPlayer).map((player) => normalizePlayer(player, eligible.has(player))).filter(Boolean);
}

export function createInitialVideoAnalysisState(context = {}) {
  const template = createDefaultCodingTemplate();
  const win = context.win || globalThis.window;
  const initialState = {
    status: "idle",
    view: "library",
    activeAnalysisRoomTab: "fs-player",
    canEdit: Boolean(context.canEdit?.()),
    players: normalizeVideoAnalysisPlayers(context.getPlayerProfilesState?.()),
    videoRef: null,
    playbackPreparation: {
      active: false,
      token: "",
    },
    localFileStatus: "none",
    localFileMessage: "No video linked",
    localFileHandleIdentity: null,
    fileSystemAccessSupported: typeof win?.showOpenFilePicker === "function",
    nativePlaybackReady: false,
    bridgeFallbackRecommended: false,
    match: null,
    video: null,
    source: null,
    pendingScheduleLink: null,
    library: {
      status: "idle",
      matches: [],
      scheduleCandidates: [],
      filters: {
        search: "",
        date: "",
        type: "all",
      },
      savingLinkId: "",
      error: "",
    },
    clips: [],
    staff: staffIdentity(context),
    savedSearches: [],
    intelligence: createInitialClipIntelligenceState(),
    selectedClipId: "",
    clipLibrary: {
      groupBy: "",
      selectedClipIds: [],
      previewClipId: "",
      previewQueueIds: [],
      previewActiveIndex: 0,
      outputMode: "",
    },
    template,
    codingSession: {
      mode: template.defaultMode,
      panelMode: "use",
      defaultClipDurationMs: template.defaultClipDurationMs,
      preRollMs: template.preRollMs,
      postRollMs: template.postRollMs,
      activeButtonId: "",
      manualInMs: null,
      openTag: null,
      lastTaggedAtMs: null,
      lastTaggedRangeMs: null,
      templateDirty: false,
      miniGamePrinciplePickerOpen: false,
      miniGamePrincipleDraftIds: [],
      miniGamePrincipleSearch: "",
      miniGamePrincipleCapture: null,
      unitPickerOpen: false,
      unitEditorOpen: false,
      unitEditorDraft: [],
      unitCapture: null,
      lastUnitTag: "",
      lastOutcomeTag: "",
    },
    timeline: {
      zoom: 1,
      viewMode: "overview",
      laneMode: "all",
      playheadMs: 0,
      tagFilterOpen: false,
      selectedClipIds: [],
      editorOpen: false,
      history: [],
      selectedCategory: {
        laneMode: "",
        label: "",
        viewOpen: false,
        menuOpen: false,
        menuX: 0,
        menuY: 0,
      },
    },
    timelineWorkspace: createDefaultTimelineWorkspace(),
    fsPlayer: {
      mode: "standard",
      fullscreen: false,
      pip: null,
      timelinePip: null,
      codeWindowPip: null,
      videoFocus: false,
      focusPanels: null,
    },
    mediaProduction: createInitialMediaProductionState(),
    matrix: {
      mode: "phase-outcome",
      rowAxis: "phase",
      columnAxis: "outcome",
      metric: "count",
      selectedRow: "",
      selectedColumn: "",
    },
    filters: {
      search: "",
      phase: "",
      subPhase: "",
      playerId: "",
      ownerId: "",
      tag: "",
      principleId: "",
      miniGamePrincipleId: "",
      outcome: "",
      unit: "",
      descriptorValue: "",
    },
    draft: {
      startMs: 0,
      endMs: 5000,
      period: "1",
      phase: defaultVideoAnalysisPhase,
      subPhase: defaultVideoAnalysisSubPhase,
      teamPrincipleId: "",
      miniGamePrincipleId: defaultMiniGamePrincipleId,
      miniGamePrincipleIds: [],
      outcome: defaultVideoAnalysisOutcome,
      playerId: "",
      playerRole: "primary",
      unit: "",
      pitchZone: "",
      pressure: "",
      decision: "",
      execution: "",
      tags: "",
      visibility: "team",
      note: "",
    },
    reviewList: [],
    reviewTitle: "Football Science Review",
    presentationMode: "build",
    presentationDrawingTool: "arrow",
    presentation: createInitialPresentationWorkspace(),
    activeReviewSectionId: "team-meeting",
    reviewSections: createReviewSections(),
    message: "",
    error: "",
  };
  const seed = context.videoAnalysisInitialState || context.initialVideoAnalysisState || {};
  return { ...initialState, codingPanels: [seed.template || template], ...seed };
}
