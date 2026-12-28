import { readSessionPlannerSource } from "./helpers/session-planner-source.mjs";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import {
  createSessionPlannerAutosaveBoundary,
  createSessionPlannerPlayerBoardRenderer,
  createSessionPlannerPrintRenderer,
  createSessionPlannerRenderer,
  createSessionPlannerVisualRenderer,
  isSessionPlannerAutosaveKey,
  sessionPlannerAutosaveActiveWindowMs,
  sessionPlannerModuleId,
  sessionPlannerStorageKey,
  shouldShowSessionPlannerAutosaveStatus,
} from "../src/modules/session-planner/index.mjs";
import {
  createPlatformAutosaveStatusController,
  moduleMigrationStatuses,
  moduleStandardRegistry,
} from "../src/core/index.mjs";
import { platformModuleImplementationStages } from "../src/core/platform-readiness-contracts.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

function readProjectFile(path) {
  return readFileSync(resolve(root, path), "utf8");
}

test("Session Planner extraction owns autosave and renderer module boundaries", () => {
  [
    "src/modules/session-planner/index.mjs",
    "src/modules/session-planner/session-planner-autosave.mjs",
    "src/modules/session-planner/session-planner-renderer.mjs",
    "src/modules/session-planner/session-planner-workspace-controller.mjs",
    "src/modules/session-planner/session-planner-visual-renderer.mjs",
    "src/modules/session-planner/session-planner-tactical-controller.mjs",
    "src/modules/session-planner/session-planner-tactical-interaction-controller.mjs",
    "src/modules/session-planner/session-planner-tactical-arrange-clipboard-controller.mjs",
    "src/modules/session-planner/session-planner-tactical-selection-helpers.mjs",
    "src/modules/session-planner/session-planner-tactical-transform-helpers.mjs",
    "src/modules/session-planner/session-planner-tactical-placement-helpers.mjs",
    "src/modules/session-planner/session-planner-tactical-line-interaction-helpers.mjs",
    "src/modules/session-planner/session-planner-tacticalboard.css",
    "src/modules/session-planner/session-planner-player-board-renderer.mjs",
    "src/modules/session-planner/session-planner-print-renderer.mjs",
  ].forEach((path) => {
    expect(existsSync(resolve(root, path)), `${path} should exist`).toBe(true);
  });

  expect(sessionPlannerModuleId).toBe("session-planner");
  expect(sessionPlannerStorageKey).toBe("football-session-planner-v3");
  expect(sessionPlannerAutosaveActiveWindowMs).toBeGreaterThanOrEqual(10000);
});

test("Session Planner print renderer owns coach sheet controls, document, sections, visuals, and mini player board markup", () => {
  const block = {
    id: "block-1",
    label: "B1",
    title: "Pressing Wave",
    minutes: 18,
    phase: ["Pressing"],
    subPhase: ["High press"],
    focus: "Win it high",
    objective: "Force wide",
    why: "Create transition",
    organization: "Three zones",
    material: "Balls and cones",
    principles: "Compact distances",
    playerBoardColors: { p1: "#1d8bff" },
  };
  const session = {
    title: "Morning training",
    blocks: [block],
  };
  const boardPlayers = [
    {
      player: {
        id: "p1",
        name: "Mak Lind",
      },
      record: {},
      participation: 75,
    },
  ];
  const renderer = createSessionPlannerPrintRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    getState: () => ({
      printOverlayOpen: true,
      printPaper: "letter",
      printSections: {
        overview: true,
        blocks: true,
        details: true,
        visuals: true,
        players: true,
        medical: true,
      },
      selectedDate: "2026-05-19",
    }),
    getPaperOptions: () => ({
      letter: {
        label: "US Letter",
        detail: "11 x 8.5 in landscape",
        pageSize: "letter landscape",
        width: "11in",
        height: "8.5in",
      },
    }),
    getSectionOptions: () => [
      { key: "overview", label: "Overview" },
      { key: "blocks", label: "Block flow" },
      { key: "details", label: "Objectives & coaching points" },
      { key: "visuals", label: "Tactical visuals" },
      { key: "players", label: "Player boards" },
      { key: "medical", label: "Medical availability" },
    ],
    normalizeMultiValue: (value) => (Array.isArray(value) ? value : String(value || "").split(",").map((item) => item.trim()).filter(Boolean)),
    getPeriodizationDay: () => ({
      matchPhases: ["Pressing"],
      subPhases: ["High press"],
      teamPrinciples: ["Compact"],
      mainFocus: "Pressing",
      matchDay: -1,
      sessionType: "Training",
    }),
    getMedicalAvailability: () => ({
      all: [{ record: {}, participation: 75 }],
      available: [boardPlayers[0]],
      limited: [],
      unconfirmed: [],
    }),
    getPlayerBoardCustomColor: (_block, playerId) => (playerId === "p1" ? "#1d8bff" : ""),
    getPlayerBoardTone: () => "modified",
    getPlayerBoardSummary: () => ({
      boardPlayers,
      rule: { valueLabel: "75%+" },
    }),
    getInitialLabelMap: () => new Map([["p1", "ML"]]),
    getReadablePlayerBoardPositions: () => new Map([["p1", { x: 42, y: 50 }]]),
    getReadableSpacing: () => ({ minX: 8, minY: 7 }),
    getPlayerBoardPosition: () => ({ x: 42, y: 50 }),
    getPlayerBoardTextColor: () => "#ffffff",
    getPlayerInitials: () => "ML",
    renderExerciseVisual: () => '<div data-session-exercise-visual>Visual</div>',
    getSessionDateLabel: (_dateValue, options = {}) => (options.weekday ? "Tuesday" : "19 May 2026"),
    getMatchDayLabel: () => "Match Day -1",
    getDayScheduleLabel: () => "Training",
    getScheduledSessionTitle: () => "Scheduled session",
    getTeamIdentity: () => ({ name: "QA Club", initials: "QA", logoUrl: "/club.svg" }),
  });

  const overlayMarkup = renderer.renderOverlay(session);
  const documentMarkup = renderer.renderDocument(session);

  expect(overlayMarkup).toContain("data-session-print-overlay");
  expect(overlayMarkup).toContain("data-session-print-paper");
  expect(overlayMarkup).toContain("data-session-print-section");
  expect(overlayMarkup).toContain("data-session-print-now");
  expect(documentMarkup).toContain("data-session-print-document");
  expect(documentMarkup).toContain("session-print-page-front");
  expect(documentMarkup).not.toContain("session-print-page-back");
  expect(documentMarkup).toContain("session-print-flow");
  expect(documentMarkup).toContain("data-session-exercise-visual");
  expect(documentMarkup).toContain("session-print-player-board-mini");
  expect(documentMarkup).toContain("session-print-player-token");
  expect(documentMarkup.match(/class="session-print-page /g)).toHaveLength(1);

  const fullSession = {
    ...session,
    blocks: [
      { id: "warm-up", title: "Activation", minutes: 12 },
      ...Array.from({ length: 4 }, (_, index) => ({
        id: `exercise-${index}`,
        title: `Drill ${index + 1}`,
        minutes: 15,
      })),
    ],
  };
  const fullSheet = renderer.renderOverlay(fullSession);
  const featuredLabels = [...fullSheet.matchAll(/class="session-print-feature-title">\s*<span>([^<]+)<\/span>/g)]
    .map(([, label]) => label);
  expect(fullSheet).toContain("1 sheet · 2 sides");
  expect(fullSheet).toContain("session-print-page-back");
  expect(fullSheet.match(/class="session-print-page /g)).toHaveLength(2);
  expect(featuredLabels).toEqual(["01", "02", "03", "04"]);
  expect(fullSheet).not.toContain("Activation");
  expect(fullSheet.match(/60 min/g)).toHaveLength(2);
  expect(fullSheet.match(/<h1>QA Club<\/h1>/g)).toHaveLength(2);
  expect(fullSheet.match(/src="\/club.svg"/g)).toHaveLength(2);
  expect(fullSheet).not.toContain("Football Science");
  const short = renderer.renderOverlay({ ...session, blocks: fullSession.blocks.slice(0, 3) });
  expect(short).toContain("1 page · Landscape");
  expect(short).not.toContain("Activation");
  const warmOnly = renderer.renderDocument({ blocks: fullSession.blocks.slice(0, 1) });
  expect(warmOnly).not.toContain("Activation");
  expect(warmOnly).not.toContain("session-print-feature-block");
});

test("Coach sheet labels separate clear lineups and leaves manual arrangements intact", () => {
  const team = (lines, offset) => [1, ...lines].flatMap((count, row) =>
    Array.from({ length: count }, (_, i) => ({
      player: { id: offset + "-" + row + "-" + i, role: row === 0 ? "GK" : "CB" },
      x: offset + 25 + (i - (count - 1) / 2) * 10, y: 85 - row * 23,
    })));
  const boardPlayers = [...team([4, 3, 2], 0), ...team([2, 3, 1], 50)];
  const renderer = createSessionPlannerPrintRenderer({
    getPlayerBoardSummary: () => ({ boardPlayers }),
    getBridgeRoleLabel: player => player.role,
    getPlayerBoardPosition: (_, {x, y}) => ({ x, y }),
    getPlayerBoardCustomColor: (_, id) => id.startsWith("0-") ? "#1d8bff" : "#ff4f4f",
  });
  const before = renderer.renderPlayerBoardMini({});
  expect(before).toContain("4-3-2");
  expect(before).toContain("2-3-1");
  boardPlayers[1].y = 63;
  const after = renderer.renderPlayerBoardMini({});
  expect(after).not.toContain("4-3-2");
  expect(after).toContain("top: 63%");
  expect(after).toContain("2-3-1");
});

test("Session Planner visual renderer owns tactical board pitch, objects, preview, and toolbox markup", () => {
  const rendererState = {
    visualPreviewOpen: true,
    tacticalboardOpen: true,
    tool: "blue-player",
    color: "#111827",
    lineWidth: 1.1,
    lineStyle: "solid",
    pendingPoint: { x: 33, y: 44 },
    selectedElementId: "el-1",
    draftLineState: null,
    freehandState: null,
  };
  const visualRenderer = createSessionPlannerVisualRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    clamp: (value, min, max) => Math.min(max, Math.max(min, Number(value))),
    getState: () => rendererState,
    getPitchModeOptions: () => [{ key: "full", label: "Full pitch", dimensions: { x: 65, y: 105 }, landscape: false }],
    normalizeTacticalPitchMode: (value) => String(value || "full").trim() || "full",
    getTacticalPitchModeOption: () => ({ key: "full", label: "Full pitch", dimensions: { x: 65, y: 105 }, landscape: false }),
    isTacticalElementSelected: (id) => id === "el-1",
    normalizeTacticalColor: (value, fallback = "#111827") => value || fallback,
    getDefaultTacticalColor: () => "#111827",
    getTacticalRenderStrokeWidth: () => 0.6,
    getTacticalStrokeDasharray: () => "",
    getDefaultTacticalLineStyle: () => "solid",
    getTacticalCurveControlPoint: () => ({ x: 40, y: 40 }),
    getTacticalDefaultCurveControlPoint: () => ({ x: 40, y: 40 }),
    isTacticalGoalType: (type) => type === "mini-goal" || type === "big-goal",
    isTacticalPlayerType: (type) => ["blue-player", "red-player", "neutral-player"].includes(type),
    normalizeTacticalRotation: (value) => Number(value) || 0,
    normalizeTacticalPlayerBadge: (value) => String(value || "").slice(0, 2),
    isTacticalEndpointElement: (element) => ["arrow", "line", "zone", "ellipse", "curve", "run", "dashed-line", "dashed-zone"].includes(element?.type),
    getTacticalPitchDimensionsForBlock: () => ({ x: 65, y: 105 }),
    cloneTacticalElement: (element) => ({ ...element }),
    createLineElement: (type, from, to) => ({ type, x: from.x, y: from.y, x2: to.x, y2: to.y }),
    renderSelectionBox: () => '<rect class="session-tactical-selection-box"></rect>',
    ensureTacticalFrames: (block) => block.tacticalFrames || [{ id: "frame-1", label: "Frame 1", elements: block.tacticalElements || [] }],
    getTacticalActiveFrameId: () => "frame-1",
    getTacticalSelectedElementIds: () => ["el-1"],
    getTacticalNumberPickerElementId: () => "el-2",
  });
  const block = {
    id: "block-1",
    title: "Tactical",
    diagram: "build-up",
    tacticalPitchMode: "full",
    tacticalElements: [
      { id: "el-1", type: "arrow", x: 10, y: 20, x2: 40, y2: 50, color: "#111827" },
      { id: "el-2", type: "blue-player", x: 35, y: 42, playerNumber: "9" },
    ],
    tacticalFrames: [{ id: "frame-1", label: "Frame 1", elements: [] }],
  };

  const pitchMarkup = visualRenderer.renderPitchDiagram("build-up");
  const boardMarkup = visualRenderer.renderExerciseVisual(block, { large: true, editor: true });
  rendererState.draftLineState = {
    type: "arrow",
    startPoint: { x: 12, y: 18 },
    currentPoint: { x: 44, y: 52 },
  };
  rendererState.freehandState = {
    points: [
      { x: 8, y: 8 },
      { x: 12, y: 14 },
      { x: 18, y: 19 },
    ],
  };
  const livePreviewMarkup = visualRenderer.renderExerciseVisual(block, { large: true, editor: true });
  const previewMarkup = visualRenderer.renderVisualPreviewOverlay(block);
  const tacticalboardMarkup = visualRenderer.renderTacticalboardOverlay(block);
  const rotationHandleMarkup = visualRenderer.renderTacticalRotationHandle({
    id: "goal-1",
    type: "big-goal",
    x: 50,
    y: 50,
  });

  expect(pitchMarkup).toContain("session-pitch-diagram-build-up");
  expect(boardMarkup).toContain("data-session-tactical-canvas");
  expect(boardMarkup).toContain('data-session-tactical-element-id="el-1"');
  expect(boardMarkup).toContain("session-tactical-selection-box");
  expect(boardMarkup).toContain("session-tactical-player-badge");
  expect(boardMarkup).toContain("session-tactical-number-picker");
  expect(boardMarkup).toContain('role="group" aria-label="Tactical board canvas"');
  expect(boardMarkup).toContain('role="button"');
  expect(boardMarkup).toContain('aria-label="Arrow"');
  expect(boardMarkup).toContain('aria-pressed="true"');
  expect(boardMarkup).toContain('aria-label="Blue player 9"');
  expect(boardMarkup).toContain('data-session-tactical-handle="start"');
  expect(boardMarkup).toContain('aria-label="Move Arrow start point"');
  expect(rotationHandleMarkup).toContain('type="button"');
  expect(rotationHandleMarkup).toContain('aria-label="Rotate 11v11 goal"');
  expect(livePreviewMarkup).toContain('data-session-tactical-element-id="session-tactical-draft-line"');
  expect(livePreviewMarkup).toContain("session-tactical-arrow is-preview");
  expect(livePreviewMarkup).toContain("session-tactical-freehand-preview");
  expect(previewMarkup).toContain("data-session-visual-preview-overlay");
  expect(tacticalboardMarkup).toContain("data-session-tacticalboard-overlay");
  expect(tacticalboardMarkup).toContain('data-session-tactical-tool="blue-player"');
  expect(tacticalboardMarkup).toContain('data-session-tactical-frame="frame-1"');
  expect(tacticalboardMarkup).toContain("data-session-tactical-color");
  expect(tacticalboardMarkup).toContain("session-tacticalboard-status-strip");
  expect(tacticalboardMarkup).toContain("data-session-tactical-selected-label");
  expect(tacticalboardMarkup).toContain('data-session-tactical-selected-label aria-live="polite"');
  expect(tacticalboardMarkup).toContain("data-session-tactical-hint-state");
  expect(tacticalboardMarkup).toContain("data-session-tactical-color-choice");
  expect(tacticalboardMarkup).toContain('aria-pressed="true"');
  expect(readProjectFile("index.html")).toContain("src/modules/session-planner/session-planner-tacticalboard.css");
  expect(readProjectFile("src/modules/session-planner/session-planner-tacticalboard.css")).toContain("cursor: grab");
  expect(readProjectFile("src/modules/session-planner/session-planner-tacticalboard.css")).toContain("cursor: default");
  expect(readProjectFile("src/modules/session-planner/session-planner-tacticalboard.css")).toContain("@media (pointer: coarse)");
});

test("Session Planner player board renderer owns player board, Squad Bridge, Assistant, and team tool markup", () => {
  const block = {
    id: "block-1",
    label: "Block 1",
    title: "Pressing Wave",
    playerBoardColors: { p1: "#1d8bff" },
    playerBoardPositions: { p1: { x: 30, y: 40 } },
    playerBoardCustomPeople: [{ id: "person-1", name: "Coach Pat", role: "Coach", kind: "staff" }],
  };
  const boardPlayers = [
    {
      player: {
        id: "p1",
        name: "Mak Lind",
        number: "9",
        position: "ST",
        profileId: "profile-1",
        primaryRole: "ST",
        secondaryRoles: ["8"],
        roleFit: { ST: 88, 8: 62 },
      },
      record: { actualParticipation: 75, rtpPhase: "return-to-training", comment: "Ready with limits" },
      status: { label: "Available" },
      participation: 75,
    },
    {
      player: {
        id: "person-1",
        name: "Coach Pat",
        position: "Coach",
        playerBoardCustom: true,
        playerBoardRoleLabel: "Coach",
      },
      record: null,
      planningOnly: true,
      status: { label: "Staff added" },
      participation: 100,
    },
  ];
  const warnings = {
    rule: { label: "Training gate", valueLabel: "75%+" },
    available: boardPlayers,
    belowLimit: [],
    unavailable: [],
    unconfirmed: [],
    hasWarnings: false,
  };
  const renderer = createSessionPlannerPlayerBoardRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    getState: () => ({
      playerBoardOpen: true,
      selectedPlayerIds: ["p1"],
      formationInput: "3-3-1",
      teamCount: 2,
      autoMode: "balanced",
      assistantOpen: true,
      customPersonEditor: { personId: "person-1" },
      selectedDate: "2026-05-19",
    }),
    playerProfileRoleOptions: () => ["GK", "CB", "8", "10", "ST"],
    positionGroups: () => [
      { x: 18, shortLabel: "GK", label: "Goalkeeper" },
      { x: 42, shortLabel: "MID", label: "Midfield" },
      { x: 76, shortLabel: "ATT", label: "Attack" },
    ],
    colorOptions: () => [
      { label: "Blue", value: "#1d8bff" },
      { label: "Red", value: "#ff4f4f" },
    ],
    autoModeOptions: () => [{ key: "balanced", label: "Balanced" }],
    maxTeamCount: () => 2,
    getBridgeSummary: () => ({
      linkedCount: 1,
      totalCount: 2,
      temporaryCount: 0,
      roleDnaCount: 1,
      roleSummary: "ST 1",
      linkedItems: [boardPlayers[0]],
    }),
    getBridgeBestMatches: () => [{ role: "ST", score: 88 }],
    getBridgeContract: () => ({
      primaryRole: "ST",
      secondaryRoles: ["8"],
      preferredSide: "center",
      roleFit: { ST: 88, 8: 62 },
      idp: { primaryFocus: "Press to finish" },
    }),
    getBridgeRoleLabel: () => "ST",
    buildSelectionAssistant: () => ({
      profile: { label: "Balanced exercise", detail: "Builds a balanced group.", roles: ["ST", "8"] },
      suggestions: [{ item: boardPlayers[0], score: 91, reason: "Role DNA ST 88%" }],
      selectedRoleCoverage: [
        { role: "ST", covered: true, score: 88 },
        { role: "8", covered: false, score: 0 },
      ],
      missingRoles: [{ role: "8" }],
    }),
    getPlayerBoardWarnings: () => warnings,
    formatPlayerWarningNames: () => "No players",
    getSelectedColorIds: () => ["p1"],
    normalizeTeamCount: (value) => Number(value) || 2,
    normalizeAutoMode: (value) => value || "balanced",
    getPlayerBoardTextColor: () => "#ffffff",
    getPlayerBoardSummary: () => ({
      boardPlayers,
      rule: warnings.rule,
      temporaryBoardCount: 0,
      belowLimitCount: 0,
      hiddenZeroCount: 0,
      unconfirmedCount: 0,
    }),
    getInitialLabelMap: () => new Map([["p1", "ML"], ["person-1", "CP"]]),
    getReadablePlayerBoardPositions: () => new Map([["p1", { x: 30, y: 40 }], ["person-1", { x: 60, y: 50 }]]),
    getReadableSpacing: () => ({ minX: 8.8, minY: 7.4 }),
    getPlayerBoardPosition: (_block, _item, index) => (index ? { x: 60, y: 50 } : { x: 30, y: 40 }),
    getPlayerBoardTone: () => "full",
    getPlayerBoardCustomColor: (_block, playerId) => (playerId === "p1" ? "#1d8bff" : ""),
    getPlayerBoardColorStyle: (color) => (color ? `--session-player-board-color: ${color};` : ""),
    isTemporaryPlayer: () => false,
    getRosterLabel: () => "Squad player",
    getPlayerInitials: (player) => player.name.split(" ").map((part) => part[0]).join("").slice(0, 2),
    getPlayerBoardCustomPerson: () => ({ id: "person-1", name: "Coach Pat", role: "Coach", kind: "staff" }),
    getSourceBlocks: () => [{ block: { id: "source-1", title: "Warmup", playerBoardColors: { p1: "#1d8bff" }, playerBoardPositions: { p1: { x: 20, y: 20 } } }, index: 0 }],
    getSourceLabel: () => "Block 1: Warmup",
    getDataObject: (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {},
    syncSelection: () => boardPlayers[0],
    normalizeActualParticipation: (value) => value,
    medicalActualParticipationFallback: "not-logged",
    getRtpPhaseOption: () => ({ label: "Return to training" }),
    getCoachComment: () => "Ready with limits",
    formatDateLabel: () => "19 May 2026",
    renderPlayerAvatar: () => '<span class="session-player-board-profile-avatar">ML</span>',
  });

  const previewMarkup = renderer.renderPlayerBoard(block);
  const overlayMarkup = renderer.renderPlayerBoardOverlay(block);
  const bridgeMarkup = renderer.renderSquadBridgePanel(boardPlayers);

  expect(previewMarkup).toContain("data-session-open-player-board");
  expect(previewMarkup).toContain("session-player-board-preview-token");
  expect(overlayMarkup).toContain("data-session-player-board-overlay");
  expect(overlayMarkup).toContain('data-session-player-board-token="p1"');
  expect(overlayMarkup).toContain("data-session-player-board-copy-form");
  expect(overlayMarkup).toContain("data-session-player-board-tidy-selected");
  expect(overlayMarkup).toContain("Smart Align");
  expect(overlayMarkup).toContain("data-session-selection-assistant-overlay");
  expect(overlayMarkup).toContain("data-session-player-board-profile-overlay");
  expect(overlayMarkup).toContain("data-session-player-board-person-form");
  const boardHeader = overlayMarkup.match(/<header class="session-library-modal-head">([\s\S]*?)<\/header>/)?.[1];
  expect(boardHeader).not.toContain('aria-label="Teams"');
  const boardToolbar = overlayMarkup.match(/<div class="session-player-board-boardbar">([\s\S]*?)<div class="session-player-board" data-session-player-board>/)?.[1];
  expect(boardToolbar).toContain('aria-label="Teams"');
  expect(boardToolbar).toContain("data-session-player-board-auto-form");
  expect(boardToolbar).toContain("data-session-player-board-team-count");
  expect(boardToolbar).toContain("data-session-player-board-auto-mode");
  expect(boardToolbar).toContain("data-session-selection-assistant-open");
  const boardFooter = overlayMarkup.match(/<footer class="session-player-board-footer-controls">([\s\S]*?)<\/footer>/)?.[1];
  expect(boardFooter).toContain('aria-label="Player board colours"');
  expect(boardFooter).toContain("data-session-player-board-color=");
  expect(boardFooter).toContain("data-session-player-board-clear-colors");
  expect(boardFooter).toContain("data-session-player-board-formation-form");
  expect(boardFooter).toContain("data-session-player-board-formation-input");
  expect(boardFooter).toContain("data-session-player-board-apply-formation");
  expect(boardFooter).toContain("data-session-player-board-prioritize");
  expect(overlayMarkup).not.toContain("session-player-board-warnings");
  expect(bridgeMarkup).toContain('data-session-squad-bridge-player="p1"');
});

test("Session Planner renderer owns block form fields, multiselects, notes, and block list markup", () => {
  const renderer = createSessionPlannerRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
    canEdit: () => true,
    normalizeMultiValue: (value) => (Array.isArray(value) ? value : String(value || "").split(",").map((item) => item.trim()).filter(Boolean)),
    getMultiSelectOpenField: () => "phase",
    multiSelectFields: new Set(["phase", "subPhase"]),
    getReviewNotesForBlock: () => [
      {
        sessionDate: "2026-05-19",
        blockTitle: "QA Exercise",
        notes: "Good transfer",
      },
    ],
    formatLibraryDate: (value) => `Date ${value}`,
    getScheduleSessionEventForDate: () => ({ title: "Team training" }),
  });
  const block = {
    id: "block-1",
    label: "Block 1",
    title: "Pressing Game",
    phase: "Pressing",
    postSessionNotes: "",
    minutes: 18,
  };
  const fieldMarkup = renderer.renderEditableField(block, "phase", "Phase", {
    long: false,
    listOptions: ["Pressing", "Build Up"],
  });
  const headerMarkup = renderer.renderHeaderField(block, "title", "New Exercise", {
    tag: "textarea",
    className: "session-builder-title-input",
  });
  const notesMarkup = renderer.renderPostSessionNotesCard(block);
  const blockListMarkup = renderer.renderBlockList({
    date: "2026-05-19",
    selectedBlockId: "block-1",
    blocks: [block],
  });
  const emptyBlockMarkup = renderer.renderBlockList({
    date: "2026-05-20",
    selectedBlockId: "",
    blocks: [],
  });

  expect(fieldMarkup).toContain('data-session-multiselect="phase"');
  expect(fieldMarkup).toContain('data-session-multiselect-option="phase"');
  expect(fieldMarkup).toContain('aria-expanded="true"');
  expect(headerMarkup).toContain('data-session-field="title"');
  expect(notesMarkup).toContain("Post Session Notes");
  expect(notesMarkup).toContain("What worked");
  expect(notesMarkup).toContain('placeholder="Capture the session..."');
  expect(notesMarkup).toContain("Previous Review Notes");
  expect(notesMarkup).toContain("Good transfer");
  expect(blockListMarkup).toContain('data-session-block-id="block-1"');
  expect(blockListMarkup).toContain('data-session-move-block="block-1"');
  expect(blockListMarkup).toContain('data-session-delete-block="block-1"');
  expect(emptyBlockMarkup).toContain("Scheduled &middot; No exercises planned");
});

test("Session Planner autosave status never becomes a global platform autosave", () => {
  expect(isSessionPlannerAutosaveKey("football-session-planner-v3")).toBe(true);
  expect(isSessionPlannerAutosaveKey("football-schedule-v1")).toBe(false);
  expect(isSessionPlannerAutosaveKey("football-medical-team-v1")).toBe(false);
  expect(shouldShowSessionPlannerAutosaveStatus("session-planner")).toBe(true);
  expect(shouldShowSessionPlannerAutosaveStatus("schedule")).toBe(false);
  expect(shouldShowSessionPlannerAutosaveStatus("medical-team")).toBe(false);
});

test("Session Planner saved feedback only appears around a real save lifecycle", () => {
  let statusElement = null;
  let scheduledTimer = null;
  const documentRef = {
    body: {
      appendChild(element) {
        statusElement = element;
      },
    },
    createElement() {
      const element = {
        className: "",
        dataset: {},
        hidden: false,
        innerHTML: "",
        setAttribute() {},
      };
      element.classList = {
        add(...tokens) {
          const classes = new Set(element.className.split(/\s+/).filter(Boolean));
          tokens.forEach((token) => classes.add(token));
          element.className = [...classes].join(" ");
        },
        contains(token) {
          return element.className.split(/\s+/).includes(token);
        },
      };
      return element;
    },
    querySelector() {
      return statusElement;
    },
  };
  const windowRef = {
    clearTimeout() {
      scheduledTimer = null;
    },
    setTimeout(callback, delay) {
      scheduledTimer = { callback, delay };
      return 1;
    },
  };
  const controller = createPlatformAutosaveStatusController({
    documentRef,
    windowRef,
  });

  controller.setVisible(true);
  expect(statusElement.classList.contains("is-idle")).toBe(true);

  controller.set("saving", "Saving");
  expect(statusElement.classList.contains("is-idle")).toBe(false);
  expect(statusElement.innerHTML).toContain("Saving");

  controller.set("saved", "Saved");
  expect(statusElement.classList.contains("is-idle")).toBe(false);
  expect(scheduledTimer?.delay).toBe(2200);

  scheduledTimer.callback();
  expect(statusElement.classList.contains("is-idle")).toBe(true);
  controller.render();
  expect(statusElement.classList.contains("is-idle")).toBe(true);

  controller.set("issue", "Sync needs attention");
  expect(statusElement.classList.contains("is-idle")).toBe(false);
  expect(statusElement.innerHTML).toContain("Sync needs attention");

  controller.set("checkpoint-pending", "Offline recovery copy could not be updated.");
  expect(statusElement.classList.contains("is-checkpoint-pending")).toBe(true);
  expect(statusElement.innerHTML).toContain("<strong>Saved centrally</strong>");
  expect(statusElement.innerHTML).toContain("<small>Offline recovery copy could not be updated.</small>");
});

test("Session Planner autosave boundary only surfaces active session writes and sync issues", () => {
  let clock = 1000;
  const statuses = [];
  let workspaceId = "session-planner";
  let visible = null;
  const boundary = createSessionPlannerAutosaveBoundary({
    now: () => clock,
    getActiveWorkspaceId: () => workspaceId,
    setStatus: (...args) => statuses.push(args),
    setVisible: (nextVisible) => {
      visible = nextVisible;
    },
    activeWindowMs: 5000,
  });

  expect(boundary.syncVisibility()).toBe(true);
  expect(visible).toBe(true);
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "saving", "Saving")).toBe(false);
  expect(statuses).toEqual([]);

  boundary.markSessionPlannerWrite();
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "saving", "Saving")).toBe(true);
  expect(statuses).toEqual([["saving", "Saving"]]);

  clock += 6000;
  // A "saved" resolving a write we already surfaced as "Saving" must still
  // get through even once the active window has elapsed, so a slow save
  // never leaves the indicator stuck on "Saving" forever.
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "saved", "Saved")).toBe(true);
  expect(statuses.at(-1)).toEqual(["saved", "Saved"]);

  // Once resolved, a further "saved" with no new pending write is stale and
  // must NOT resurface (the original anti-spam intent of the window).
  clock += 6000;
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "saved", "Saved")).toBe(false);
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "issue", "Sync needs attention")).toBe(true);
  expect(statuses.at(-1)).toEqual(["issue", "Sync needs attention"]);

  workspaceId = "schedule";
  expect(boundary.syncVisibility()).toBe(false);
  expect(visible).toBe(false);
  boundary.markSessionPlannerWrite();
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "saving", "Saving")).toBe(false);
  expect(boundary.setStatusForKey("football-schedule-v1", "issue", "Schedule issue")).toBe(false);
});

test("Session Planner autosave boundary always resolves a slow save even after the active window elapses", () => {
  let clock = 0;
  const statuses = [];
  const boundary = createSessionPlannerAutosaveBoundary({
    now: () => clock,
    getActiveWorkspaceId: () => "session-planner",
    setStatus: (...args) => statuses.push(args),
    activeWindowMs: 15000,
  });

  // A write starts and "Saving" is surfaced immediately.
  boundary.markSessionPlannerWrite();
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "saving", "Saving")).toBe(true);

  // The underlying save is slow (quota fallback + central sync) and takes
  // far longer than the active window before it resolves.
  clock += 5 * 60 * 1000; // 5 minutes
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "saved", "Saved")).toBe(true);
  expect(statuses).toEqual([
    ["saving", "Saving"],
    ["saved", "Saved"],
  ]);
});

test("Session Planner autosave boundary resolves a slow save as an issue when it ultimately fails", () => {
  let clock = 0;
  const statuses = [];
  const boundary = createSessionPlannerAutosaveBoundary({
    now: () => clock,
    getActiveWorkspaceId: () => "session-planner",
    setStatus: (...args) => statuses.push(args),
    activeWindowMs: 15000,
  });

  boundary.markSessionPlannerWrite();
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "saving", "Saving")).toBe(true);

  clock += 60000;
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "issue", "Save failed")).toBe(true);
  expect(statuses).toEqual([
    ["saving", "Saving"],
    ["issue", "Save failed"],
  ]);
});

test("Session Planner autosave resolves a restored issue without a new edit, once only and only in its workspace", () => {
  let workspaceId = "session-planner";
  const statuses = [];
  const boundary = createSessionPlannerAutosaveBoundary({
    now: () => 60000,
    getActiveWorkspaceId: () => workspaceId,
    setStatus: (...args) => statuses.push(args),
  });
  // After reload there is no local write timestamp, but replay reports failure.
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "issue", "Sync failed")).toBe(true);
  expect(boundary.setStatusForKey("football-schedule-v1", "saved", "Saved")).toBe(false);
  workspaceId = "schedule";
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "saved", "Saved")).toBe(false);
  workspaceId = "session-planner";
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "saved", "Saved")).toBe(true);
  expect(boundary.setStatusForKey(sessionPlannerStorageKey, "saved", "Saved")).toBe(false);
  expect(statuses).toEqual([["issue", "Sync failed"], ["saved", "Saved"]]);
});

test("Session Planner app integration delegates autosave policy and block rendering to the module", () => {
  const app = readProjectFile("app-runtime.js");
  const appRuntimeComposer = readProjectFile("src/modules/session-planner/session-planner-app-runtime-composer.mjs");
  const workspaceRuntimeComposer = readProjectFile("src/core/workspace-runtime-composer.mjs");
  const workspaceController = readSessionPlannerSource("workspace-controller");
  const runtimeRenderers = readProjectFile("src/modules/session-planner/session-planner-runtime-renderers.mjs");
  const runtimeService = readProjectFile("src/modules/session-planner/session-planner-runtime-service.mjs");
  const runtimeServiceComposer = readProjectFile("src/modules/session-planner/session-planner-runtime-service-composer.mjs");
  const runtimeStateService = readProjectFile("src/modules/session-planner/session-planner-runtime-state-service.mjs");
  const printRenderer = readSessionPlannerSource("print-renderer");
  const runtimeSource = `${app}\n${workspaceRuntimeComposer}\n${workspaceController}\n${runtimeRenderers}\n${runtimeService}\n${runtimeStateService}`;

  expect(app).toContain("./src/modules/session-planner/index.mjs");
  expect(app).toContain("createSessionPlannerAutosaveBoundary");
  expect(app).not.toContain("createSessionPlannerWorkspaceController");
  expect(runtimeService).toContain("createSessionPlannerWorkspaceController({");
  expect(app).toContain("createSessionPlannerAppRuntimeComposition({");
  expect(appRuntimeComposer).toContain("createSessionPlannerRuntimeRenderers");
  expect(runtimeRenderers).toContain("createSessionPlannerPlayerBoardRenderer");
  expect(runtimeRenderers).toContain("createSessionPlannerPrintRenderer");
  expect(runtimeRenderers).toContain("createSessionPlannerRenderer");
  expect(runtimeRenderers).toContain("createSessionPlannerVisualRenderer");
  expect(app).toContain("createWorkspaceRuntimeComposition({");
  expect(app).not.toContain("createSessionPlannerRuntimeServiceComposition({");
  expect(workspaceRuntimeComposer).toContain("createSessionPlannerRuntimeServiceComposition({");
  expect(app).not.toContain("createSessionPlannerRuntimeService({");
  expect(runtimeServiceComposer).toContain("createSessionPlannerRuntimeService({");
  expect(app).not.toContain("createSessionPlannerRuntimeStateService({");
  expect(runtimeStateService).toContain("sessionPlannerAutosaveBoundary.markSessionPlannerWrite();");
  expect(runtimeRenderers).toContain("sessionPlannerRenderer.renderBlockList(session, options)");
  expect(runtimeSource).toContain("sessionPlannerRenderer.renderEditableField(block, key, label, options)");
  expect(runtimeSource).toContain("sessionPlannerVisualRenderer.renderExerciseVisual(block, options)");
  expect(runtimeSource).toContain("sessionPlannerVisualRenderer.renderTacticalboardOverlay(block)");
  expect(runtimeSource).toContain("sessionPlannerPlayerBoardRenderer.renderPlayerBoard(block, options)");
  expect(runtimeSource).toContain("sessionPlannerPlayerBoardRenderer.renderPlayerBoardOverlay(block, options)");
  expect(runtimeSource).toContain("sessionPlannerPrintRenderer.renderOverlay(session, options)");
  expect(printRenderer).toContain("function renderSessionPlannerPrintDocument(session, goalkeeperRequirements)");
  expect(printRenderer).toContain("renderDocument: renderSessionPlannerPrintDocument");
  expect(app).not.toContain('const sessionPlannerStorageKey = "football-session-planner-v3";');
  expect(app).not.toContain('return workspaceId === "session-planner";');
});

test("Session Planner is tracked as partial extraction while deeper UI remains in app.js", () => {
  const contract = moduleStandardRegistry.require("session-planner");

  expect(contract.migrationStatus).toBe(moduleMigrationStatuses.partialExtraction);
  expect(contract.currentFiles).toContain("src/modules/session-planner/index.mjs");
  expect(contract.currentFiles).toContain("src/modules/session-planner/session-planner-autosave.mjs");
  expect(contract.currentFiles).toContain("src/modules/session-planner/session-planner-renderer.mjs");
  expect(contract.currentFiles).toContain("src/modules/session-planner/session-planner-workspace-controller.mjs");
  expect(contract.currentFiles).toContain("src/modules/session-planner/session-planner-visual-renderer.mjs");
  expect(contract.currentFiles).toContain("src/modules/session-planner/session-planner-player-board-renderer.mjs");
  expect(contract.currentFiles).toContain("src/modules/session-planner/session-planner-print-renderer.mjs");
  expect(contract.testFiles).toContain("qa/session-planner-module-contract.api.spec.mjs");
  expect(platformModuleImplementationStages["session-planner"]).toBe("partial-extraction");
});
