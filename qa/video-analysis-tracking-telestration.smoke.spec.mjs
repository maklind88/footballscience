import { expect, test } from "@playwright/test";

const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";

async function openDrawingWorkspace(page) {
  await page.addInitScript(({ currentMatchId, currentVideoId }) => {
    window.__videoAnalysisInitialState = {
      view: "workspace",
      match: { id: currentMatchId, title: "Match #11 @ Angel City" },
      video: { id: currentVideoId, match_id: currentMatchId },
      source: { id: "source-1", match_id: currentMatchId, video_id: currentVideoId, local_video_identifier: "existing-video" },
      selectedClipId: "clip-1",
      timeline: {
        zoom: 1,
        viewMode: "overview",
        laneMode: "all",
        playheadMs: 12_000,
        selectedClipIds: ["clip-1"],
        history: [],
      },
    };
  }, { currentMatchId: matchId, currentVideoId: videoId });
  await page.goto("/qa/video-analysis-browser-smoke.html?elite=1&workspace=1", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Playlists", exact: true }).click();
  await page.locator('[data-video-analysis-presentation-open="presentation-1"]').click();
  await page.locator("[data-video-analysis-presentation-add]").first().click();
  await page.getByRole("tab", { name: "Telestrate" }).click();
  await expect(page.locator(".video-analysis-drawing-builder")).toBeVisible();
}

async function openTrackingWorkspace(page) {
  await openDrawingWorkspace(page);
  await page.locator('[data-video-analysis-tracking-mode="tracking"]').click();
  await expect(page.locator(".video-analysis-tracking-side")).toBeVisible();
  await expect(page.locator(".video-analysis-tracking-provider")).toContainText("SAM 2.1");
  await expect(page.locator(".video-analysis-tracking-readiness")).toContainText("Selected object only");
  await expect(page.locator('[data-video-analysis-tracking-capability="detection"]')).toContainText("Not installed");
  await expect(page.locator(".video-analysis-ground-truth")).toBeVisible();
  await expect(page.locator('[data-video-analysis-tracking-field="groundTruthScenario"]')).toHaveCount(7);
  await expect(page.locator('[data-video-analysis-tracking-field="groundTruthSceneComplete"]')).toHaveCount(0);
  await expect(page.locator('[data-video-analysis-ground-truth-benchmark-type="selected-object"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".video-analysis-benchmark-suite")).toContainText("Real-match suite");
  await expect(page.locator('[data-video-analysis-tracking-action="ground-truth-runs-download"]')).toBeDisabled();
}

async function drawingSurfaceBox(page) {
  const surface = page.locator("[data-video-analysis-drawing-surface]");
  let box = null;
  await expect.poll(async () => {
    try {
      await surface.scrollIntoViewIfNeeded({ timeout: 250 });
      box = await surface.boundingBox();
      return Boolean(box?.width && box?.height);
    } catch {
      box = null;
      return false;
    }
  }, { timeout: 10_000 }).toBe(true);
  return box;
}

async function createTrackedHighlight(page) {
  await page.locator('[data-video-analysis-tracking-field="playerId"]').selectOption("p1");
  await page.locator('[data-video-analysis-tracking-action="select-target"]').click();
  const box = await drawingSurfaceBox(page);
  await page.mouse.move(box.x + (box.width * 0.34), box.y + (box.height * 0.34));
  await page.mouse.down();
  await page.mouse.move(box.x + (box.width * 0.43), box.y + (box.height * 0.62));
  await page.mouse.up();
  await expect(page.locator(".video-analysis-track-prompt")).toBeVisible();
  await expect(page.locator('[data-video-analysis-tracking-action="run"]')).toBeEnabled();
  await page.locator('[data-video-analysis-tracking-action="manual"]').click();
  await expect(page.locator(".video-analysis-tracking-list li")).toHaveCount(1);
  await expect(page.locator(".video-analysis-track-box")).toBeVisible();
  await expect(page.locator(".video-analysis-tracking-review")).toContainText("Add at least two tracking points");
  await page.locator('[data-video-analysis-tracking-action="add-graphic"]').click();
  await expect(page.locator(".video-analysis-dynamic-anchor.is-circle")).toBeVisible();
}

async function drawTrackingTarget(page, left, top, right, bottom) {
  await page.locator('[data-video-analysis-tracking-action="select-target"]').click();
  const box = await drawingSurfaceBox(page);
  await page.mouse.move(box.x + (box.width * left), box.y + (box.height * top));
  await page.mouse.down();
  await page.mouse.move(box.x + (box.width * right), box.y + (box.height * bottom));
  await page.mouse.up();
}

async function drawFreehandPath(page) {
  await page.locator('[data-video-analysis-draw-tool="freehand"]').click();
  const box = await drawingSurfaceBox(page);
  await page.mouse.move(box.x + (box.width * 0.18), box.y + (box.height * 0.38));
  await page.mouse.down();
  await page.mouse.move(box.x + (box.width * 0.42), box.y + (box.height * 0.24), { steps: 8 });
  await page.mouse.move(box.x + (box.width * 0.68), box.y + (box.height * 0.52), { steps: 8 });
  await page.mouse.up();
  return page.locator(".video-analysis-drawing-freehand:not(.is-draft) polyline");
}

async function mountTrackingProgressFixture(page) {
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await page.evaluate(async () => {
    const { renderTrackingSidebar } = await import("/src/modules/video-analysis/components/TrackingTelestration.js");
    const track = {
      id: "track-progress",
      entityType: "player",
      playerLabel: "Player 8",
      status: "review",
      startMs: 0,
      endMs: 1000,
      confidence: 0.91,
      identityConfidence: 0.88,
      metadata: { model: "SAM 2.1 Hiera Tiny", device: "mps", sampleFps: 12.5 },
      segments: [{ startMs: 0, endMs: 1000, points: [
        { atMs: 0, x: 0.2, y: 0.4, width: 0.1, height: 0.2, confidence: 0.91, identityConfidence: 0.88 },
        { atMs: 1000, x: 0.3, y: 0.4, width: 0.1, height: 0.2, confidence: 0.9, identityConfidence: 0.87 },
      ] }],
    };
    const sidebar = renderTrackingSidebar({
      players: [],
      presentation: { tracking: {
        mode: "tracking",
        provider: { status: "ready", available: true, name: "Football Science SAM 2.1 Player Tracker", version: "1.0.0" },
        selectedTrackIds: [track.id],
        job: {
          stage: "Tracking player",
          progress: 0.64,
          elapsedMs: 64_000,
          estimatedRemainingMs: 36_000,
          processedFrames: 16,
          totalFrames: 25,
        },
      } },
    }, { id: "item-progress", clipId: "clip-progress", objectTracks: [track], dynamicGraphics: [] });
    document.body.innerHTML = `<main style="box-sizing:border-box;width:min(360px,calc(100vw - 24px));margin:12px;padding:12px;background:#fff">${sidebar}</main>`;
  });
}

async function mountBenchmarkResultFixture(page) {
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await page.evaluate(async () => {
    const { renderTrackingBenchmarkSuitePanel } = await import(
      "/src/modules/video-analysis/components/TrackingBenchmarkSuitePanel.js"
    );
    const panel = renderTrackingBenchmarkSuitePanel({
      presentation: { tracking: {
        groundTruth: { suite: { id: "real-match-pilot", cases: [] } },
        providerRuns: { byItemId: {} },
        provider: {
          benchmarkAvailable: true,
          trackEvalAvailable: true,
          referenceEvaluator: "TrackEval",
        },
        benchmarkEvaluation: {
          status: "passed",
          stage: "Provider evidence verified",
          progress: 1,
          benchmarkType: "multi-object",
          reportSha256: "a".repeat(64),
          evidenceSet: { protocol: "football-science-tracking-benchmark-evidence-set-v1" },
          report: {
            benchmarkType: "multi-object-suite",
            summary: { passed: true, providerApprovalReady: true, passedCaseCount: 5, caseCount: 5 },
            referenceValidation: { metrics: { HOTA: 0.83, IDF1: 0.79, MOTA: 0.76 } },
          },
        },
      } },
    });
    document.body.innerHTML = `<main style="box-sizing:border-box;width:min(360px,calc(100vw - 24px));margin:12px;padding:12px;background:#fff">${panel}</main>`;
  });
}

async function mountCandidatePipelineFixture(page) {
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await page.evaluate(async () => {
    const { renderTrackingCandidatePanel } = await import(
      "/src/modules/video-analysis/components/TrackingCandidatePanel.js"
    );
    const capabilityMap = {
      detection: ["detect:player", "detect:ball", "detect:referee"],
      association: ["associate:multi-object"],
      reidentification: ["reidentify:player"],
      classification: ["classify:team"],
    };
    const providers = Object.fromEntries(Object.keys(capabilityMap).map((stage, index) => [stage, {
      id: `fs-${stage}`,
      version: "1.0.0",
      protocol: "football-science-tracking-stage-v1",
      stage,
      capabilities: capabilityMap[stage],
      providerFingerprintSha256: "9".repeat(64),
      executionFingerprintSha256: String(index + 1).repeat(64),
      executionProfile: {
        device: "cpu",
        runtimeMode: "native-stage-process-v1",
        cpuThreads: 8,
        sampleFps: 12.5,
        modelResident: false,
      },
      benchmarkOnly: true,
      status: "candidate-ready",
      available: true,
      executionAvailable: true,
      priority: 100,
    }]));
    const panel = renderTrackingCandidatePanel({
      presentation: { tracking: {
        provider: { candidateStageExecutionAvailable: true, candidates: Object.values(providers) },
        groundTruth: { suite: { id: "real-match", revision: 1, status: "draft", benchmarkType: "multi-object", cases: [] } },
        candidatePipeline: {
          status: "review",
          progress: 1,
          activeRunId: "candidate-fixture",
          runs: [{
            id: "candidate-fixture",
            createdAt: "2026-08-31T10:15:00.000Z",
            sourceFingerprint: "a".repeat(64),
            serializedBytes: 2_400_000,
            review: {
              trackCount: 24,
              playerIdentityReviewCount: 20,
              lowConfidenceTrackCount: 3,
              reidentificationMergeCount: 4,
              classificationConflictCount: 2,
              unassignedObservationCount: 1,
            },
          }],
        },
        candidateBenchmarkProviders: providers,
        candidateBenchmarkProvider: providers.reidentification,
      } },
    }, { id: "item-candidate" });
    document.body.innerHTML = `<main style="box-sizing:border-box;width:min(360px,calc(100vw - 24px));margin:12px;padding:12px;background:#fff">${panel}</main>`;
  });
}

async function mountContinuityReviewFixture(page) {
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await page.evaluate(async () => {
    const { renderTrackingReviewPanel } = await import("/src/modules/video-analysis/components/TrackingReviewPanel.js");
    const track = {
      id: "track-continuity",
      entityType: "player",
      playerLabel: "Player 8",
      status: "review",
      startMs: 0,
      endMs: 2000,
      confidence: 0.9,
      identityConfidence: 0.9,
      segments: [
        { id: "segment-1", startMs: 0, endMs: 1000, points: [
          { atMs: 0, x: 0.2, y: 0.4, width: 0.1, height: 0.2, confidence: 0.9, identityConfidence: 0.9 },
          { atMs: 1000, x: 0.3, y: 0.4, width: 0.1, height: 0.2, confidence: 0.9, identityConfidence: 0.9 },
        ] },
        { id: "segment-2", startMs: 1500, endMs: 2000, discontinuityBefore: true, points: [
          { atMs: 1500, x: 0.35, y: 0.4, width: 0.1, height: 0.2, confidence: 0.9, identityConfidence: 0.9 },
          { atMs: 2000, x: 0.4, y: 0.4, width: 0.1, height: 0.2, confidence: 0.9, identityConfidence: 0.9 },
        ] },
      ],
    };
    const panel = renderTrackingReviewPanel({
      timeline: { playheadMs: 1500 },
      presentation: { tracking: {
        prompt: { entityType: "player", playerLabel: "Player 8" },
        reviewHistory: { trackId: track.id, undoCount: 1, redoCount: 0 },
      } },
    }, track);
    document.body.innerHTML = `<main style="box-sizing:border-box;width:min(360px,calc(100vw - 24px));margin:12px;padding:12px;background:#fff">${panel}</main>`;
  });
}

async function mountStructuralReviewFixture(page) {
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await page.evaluate(async () => {
    const { renderTrackingReviewPanel } = await import(
      "/src/modules/video-analysis/components/TrackingReviewPanel.js"
    );
    const { createTrackingReviewController } = await import(
      "/src/modules/video-analysis/controllers/trackingReviewController.js"
    );
    const point = (atMs, x, identityConfidence) => ({
      atMs,
      x,
      y: 0.4,
      width: 0.08,
      height: 0.2,
      confidence: 0.9,
      identityConfidence,
    });
    const track = (id, playerId, playerLabel, shirtNumber, points) => ({
      id,
      clipId: "clip-structural-review",
      videoId: "video-structural-review",
      entityType: "player",
      playerId,
      playerLabel,
      shirtNumber,
      teamSide: "home",
      status: "review",
      startMs: 0,
      endMs: 1500,
      confidence: 0.9,
      identityConfidence: 0.8,
      segments: [{ id: `${id}-segment`, startMs: 0, endMs: 1500, points }],
    });
    const first = track("track-player-a", "player-a", "Player A", "8", [
      point(0, 0.2, 0.9),
      point(500, 0.3, 0.9),
      point(1000, 0.7, 0.5),
      point(1500, 0.8, 0.5),
    ]);
    const second = track("track-player-b", "player-b", "Player B", "10", [
      point(0, 0.8, 0.9),
      point(500, 0.7, 0.9),
      point(1000, 0.3, 0.5),
      point(1500, 0.2, 0.5),
    ]);
    let state = {
      timeline: { playheadMs: 1000 },
      presentation: {
        current: { sections: [{ id: "section-structural", items: [{
          id: "item-structural",
          clipId: "clip-structural-review",
          objectTracks: [first, second],
          dynamicGraphics: [],
        }] }] },
        selectedItemId: "item-structural",
        tracking: {
          selectedTrackIds: [first.id, second.id],
          prompt: { entityType: "player", playerId: first.playerId, playerLabel: first.playerLabel },
          reviewHistory: {},
        },
      },
    };
    const currentItem = () => state.presentation.current.sections[0].items[0];
    const render = () => {
      const tracks = currentItem().objectTracks;
      const selectedId = state.presentation.tracking.selectedTrackIds[0];
      const selected = tracks.find((entry) => entry.id === selectedId) || tracks[0];
      document.body.innerHTML = `<main style="box-sizing:border-box;width:min(380px,calc(100vw - 24px));margin:12px;padding:12px;background:#fff">${renderTrackingReviewPanel(state, selected, tracks)}</main>`;
    };
    const updateState = (updater) => {
      state = typeof updater === "function" ? updater(state) : updater;
      window.__trackingStructuralState = state;
      render();
      return state;
    };
    const controller = createTrackingReviewController({
      getState: () => state,
      updateState,
      getCurrentMatchMs: () => state.timeline.playheadMs,
      seekToMatchMs: (atMs) => { state.timeline.playheadMs = atMs; render(); },
      getReviewer: () => "browser-reviewer",
    });
    window.__trackingStructuralState = state;
    window.__trackingStructuralActions = [];
    window.__trackingStructuralPaths = () => currentItem().objectTracks.map((entry) => (
      entry.segments.flatMap((segment) => segment.points).map((entryPoint) => entryPoint.x)
    ));
    document.body.addEventListener("click", (event) => {
      const action = event.target.closest?.("[data-video-analysis-tracking-action]")
        ?.dataset.videoAnalysisTrackingAction;
      if (action) {
        const handled = controller.handleAction(action);
        window.__trackingStructuralActions.push({
          action,
          handled,
          error: state.presentation.tracking.error || "",
        });
      }
    });
    render();
  });
}

async function mountMergeRejectReviewFixture(page) {
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  await page.evaluate(async () => {
    const { renderTrackingSidebar, renderTrackingStage } = await import(
      "/src/modules/video-analysis/components/TrackingTelestration.js"
    );
    const { createTrackingReviewController } = await import(
      "/src/modules/video-analysis/controllers/trackingReviewController.js"
    );
    const point = (atMs, x) => ({
      atMs,
      x,
      y: 0.4,
      width: 0.08,
      height: 0.2,
      confidence: 0.9,
      identityConfidence: 0.9,
    });
    const fragment = (id, startMs, endMs, points) => ({
      id,
      clipId: "clip-merge-reject",
      videoId: "video-merge-reject",
      entityType: "player",
      playerId: "player-8",
      playerLabel: "Player 8",
      shirtNumber: "8",
      teamSide: "home",
      status: "review",
      startMs,
      endMs,
      confidence: 0.9,
      identityConfidence: 0.9,
      segments: [{ id: `${id}-segment`, startMs, endMs, points }],
    });
    const first = fragment("track-fragment-first", 0, 500, [point(0, 0.2), point(500, 0.25)]);
    const second = fragment("track-fragment-second", 1000, 1500, [point(1000, 0.3), point(1500, 0.35)]);
    let state = {
      players: [],
      timeline: { playheadMs: 500 },
      presentation: {
        current: { sections: [{ id: "section-merge-reject", items: [{
          id: "item-merge-reject",
          clipId: first.clipId,
          objectTracks: [first, second],
          dynamicGraphics: [{
            id: "graphic-merge-reject",
            clipId: first.clipId,
            type: "circle",
            source: "tracking",
            startMs: 0,
            endMs: 1500,
            bindings: [{ trackId: second.id, role: "primary", anchor: "ground" }],
          }],
        }] }] },
        selectedItemId: "item-merge-reject",
        tracking: {
          mode: "tracking",
          provider: {},
          selectedTrackIds: [first.id, second.id],
          prompt: { entityType: "player", playerId: first.playerId, playerLabel: first.playerLabel },
          reviewHistory: {},
        },
      },
    };
    const currentItem = () => state.presentation.current.sections[0].items[0];
    const render = () => {
      document.body.innerHTML = `
        <main style="box-sizing:border-box;width:min(420px,calc(100vw - 24px));margin:12px;padding:12px;background:#fff">
          <div style="position:relative;width:100%;aspect-ratio:16/9">${renderTrackingStage(state, currentItem())}</div>
          ${renderTrackingSidebar(state, currentItem())}
        </main>`;
    };
    const updateState = (updater) => {
      state = typeof updater === "function" ? updater(state) : updater;
      window.__trackingMergeRejectState = state;
      render();
      return state;
    };
    const controller = createTrackingReviewController({
      getState: () => state,
      updateState,
      getCurrentMatchMs: () => state.timeline.playheadMs,
      getReviewer: () => "browser-reviewer",
    });
    window.__trackingMergeRejectState = state;
    document.body.addEventListener("click", (event) => {
      const action = event.target.closest?.("[data-video-analysis-tracking-action]")
        ?.dataset.videoAnalysisTrackingAction;
      if (action) controller.handleAction(action);
    });
    render();
  });
}

test("tracking benchmark workspace restores and autosaves only inside its user scope", async ({ page }) => {
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase("football-science-tracking-benchmarks");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(true);
      request.onblocked = () => resolve(false);
    });
    const workspaceService = await import(
      "/src/modules/video-analysis/services/trackingBenchmarkWorkspaceService.js"
    );
    const localStore = await import(
      "/src/modules/video-analysis/services/localTrackingBenchmarkStore.js"
    );
    const { createTrackingBenchmarkPersistenceController } = await import(
      "/src/modules/video-analysis/controllers/trackingBenchmarkPersistenceController.js"
    );
    const scopeValues = {
      organizationId: "org-persistence",
      teamId: "team-persistence",
      userId: "analyst-persistence",
      matchId: "match-persistence",
      videoId: "video-persistence",
      localVideoIdentifier: "source-persistence",
    };
    const content = workspaceService.emptyTrackingBenchmarkWorkspaceContent();
    content.groundTruth.byItemId["item-persistence"] = {
      itemId: "item-persistence",
      status: "draft",
      revision: 1,
      selectedTrackIds: ["track-restored"],
      benchmarkTargetTrackId: "",
      scenarioTags: [],
      sourceFingerprint: "",
      angleId: "",
      frame: { width: 1920, height: 1080 },
      range: { startMs: 0, endMs: 60_000 },
      attested: false,
      exhaustiveSceneAttested: false,
      lockedArtifact: null,
      lockedAt: "",
      downloadedAt: "",
    };
    const scope = workspaceService.createTrackingBenchmarkWorkspaceScope(scopeValues);
    await localStore.saveLocalTrackingBenchmarkWorkspace(
      workspaceService.createTrackingBenchmarkWorkspaceArtifact({ scope, ...content }, {
        now: () => 1_800_000_000_000,
      }),
    );

    let state = {
      match: { id: scopeValues.matchId },
      video: { id: scopeValues.videoId, match_id: scopeValues.matchId },
      videoRef: { localVideoIdentifier: scopeValues.localVideoIdentifier },
      presentation: {
        tracking: {
          ...workspaceService.emptyTrackingBenchmarkWorkspaceContent(),
          benchmarkStorage: { status: "waiting-source", lastSavedAt: "", error: "" },
        },
      },
    };
    const listeners = new Set();
    const store = {
      getState: () => state,
      update(updater) {
        state = typeof updater === "function" ? updater(state) : { ...state, ...updater };
        listeners.forEach((listener) => listener(state));
        return state;
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    let nowMs = 1_800_000_001_000;
    const persistence = createTrackingBenchmarkPersistenceController({
      getState: store.getState,
      updateState: store.update,
      getStore: () => store,
      getContext: () => ({
        currentUser: {
          id: scopeValues.userId,
          organizationId: scopeValues.organizationId,
          teamId: scopeValues.teamId,
        },
      }),
      getWindow: () => window,
      now: () => nowMs++,
      saveDelayMs: 10,
    });
    await persistence.restore();
    persistence.start();
    const restoredTrackIds = state.presentation.tracking.groundTruth
      .byItemId["item-persistence"].selectedTrackIds.slice();
    store.update((current) => ({
      ...current,
      presentation: {
        ...current.presentation,
        tracking: {
          ...current.presentation.tracking,
          groundTruth: {
            ...current.presentation.tracking.groundTruth,
            byItemId: {
              ...current.presentation.tracking.groundTruth.byItemId,
              "item-persistence": {
                ...current.presentation.tracking.groundTruth.byItemId["item-persistence"],
                selectedTrackIds: ["track-autosaved"],
              },
            },
          },
        },
      },
    }));
    await new Promise((resolve) => setTimeout(resolve, 80));
    const saved = await localStore.getLocalTrackingBenchmarkWorkspace(scope);
    const isolated = await localStore.getLocalTrackingBenchmarkWorkspace({
      ...scopeValues,
      userId: "other-analyst",
    });
    for (let index = 0; index < 40; index += 1) {
      store.update((current) => ({
        ...current,
        timeline: { ...(current.timeline || {}), playheadMs: index * 100 },
      }));
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
    const afterUnrelatedUpdates = await localStore.getLocalTrackingBenchmarkWorkspace(scope);
    store.update((current) => ({
      ...current,
      presentation: {
        ...current.presentation,
        tracking: {
          ...current.presentation.tracking,
          groundTruth: {
            ...current.presentation.tracking.groundTruth,
            byItemId: {
              ...current.presentation.tracking.groundTruth.byItemId,
              "item-persistence": {
                ...current.presentation.tracking.groundTruth.byItemId["item-persistence"],
                selectedTrackIds: ["track-before-switch"],
              },
            },
          },
        },
      },
    }));
    store.update((current) => ({
      ...current,
      match: { id: "match-next" },
      video: { id: "video-next", match_id: "match-next" },
      videoRef: { localVideoIdentifier: "source-next" },
    }));
    await new Promise((resolve) => setTimeout(resolve, 80));
    const switchedFrom = await localStore.getLocalTrackingBenchmarkWorkspace(scope);
    const storageStatus = state.presentation.tracking.benchmarkStorage.status;
    const newWorkspaceItemCount = Object.keys(
      state.presentation.tracking.groundTruth.byItemId,
    ).length;
    await persistence.dispose();
    return {
      flushedTrackIds: switchedFrom.groundTruth.byItemId["item-persistence"].selectedTrackIds,
      isolated,
      newWorkspaceItemCount,
      restoredTrackIds,
      savedTrackIds: saved.groundTruth.byItemId["item-persistence"].selectedTrackIds,
      storageStatus,
      unrelatedWriteSkipped: afterUnrelatedUpdates.updatedAt === saved.updatedAt,
    };
  });

  expect(result).toEqual({
    flushedTrackIds: ["track-before-switch"],
    isolated: null,
    newWorkspaceItemCount: 0,
    restoredTrackIds: ["track-restored"],
    savedTrackIds: ["track-autosaved"],
    storageStatus: "ready",
    unrelatedWriteSkipped: true,
  });
});

test("tracking workspace reloads chunked samples only for the exact user and clip", async ({ page }) => {
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase("football-science-local-tracking-workspaces");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(true);
      request.onblocked = () => resolve(false);
    });
    const contract = await import(
      "/src/modules/video-analysis/services/localTrackingWorkspaceContract.js"
    );
    const localStore = await import(
      "/src/modules/video-analysis/services/localTrackingWorkspaceStore.js"
    );
    const { createTrackingWorkspaceController } = await import(
      "/src/modules/video-analysis/controllers/trackingWorkspaceController.js"
    );
    const scopeValues = {
      organizationId: "org-track-reload",
      teamId: "team-track-reload",
      userId: "analyst-track-reload",
      matchId: "match-track-reload",
      videoId: "video-track-reload",
      clipId: "clip-track-reload",
    };
    const points = Array.from({ length: 1500 }, (_, index) => ({
      atMs: index * 10,
      x: 0.2 + ((index / 1499) * 0.2),
      y: 0.45,
      width: 0.05,
      height: 0.15,
      groundX: 0.2 + ((index / 1499) * 0.2),
      groundY: 0.525,
      confidence: 0.94,
      identityConfidence: 0.92,
      source: "automatic",
    }));
    const track = {
      id: "track-track-reload",
      clipId: scopeValues.clipId,
      videoId: scopeValues.videoId,
      entityType: "player",
      playerLabel: "Local Player 8",
      teamSide: "home",
      shirtNumber: "8",
      status: "review",
      startMs: 0,
      endMs: points.at(-1).atMs,
      confidence: 0.94,
      identityConfidence: 0.92,
      engine: "sam2.1-hiera-tiny",
      engineVersion: "1.1.0",
      segments: [{
        id: "segment-track-reload",
        startMs: 0,
        endMs: points.at(-1).atMs,
        points,
      }],
      corrections: [],
      metadata: { localWorkspaceTrackKey: "workspace-key-track-reload" },
    };
    const scope = contract.createLocalTrackingWorkspaceScope(scopeValues);
    await localStore.saveLocalTrackingTrack(scope, track, {
      syncStatus: "synced",
      now: () => 1_800_000_120_000,
      win: window,
    });

    const item = {
      id: "item-track-reload",
      clipId: scopeValues.clipId,
      clip: {
        id: scopeValues.clipId,
        match_id: scopeValues.matchId,
        video_id: scopeValues.videoId,
      },
      objectTracks: [],
      dynamicGraphics: [],
    };
    let state = {
      match: { id: scopeValues.matchId },
      video: { id: scopeValues.videoId, match_id: scopeValues.matchId },
      presentation: {
        current: { sections: [{ id: "section-track-reload", items: [item] }] },
        selectedItemId: item.id,
        selectedClipId: item.clipId,
        tracking: {
          selectedTrackIds: [track.id],
          workspace: { status: "waiting-item" },
        },
      },
    };
    const controller = createTrackingWorkspaceController({
      getState: () => state,
      updateState: (updater) => { state = updater(state); },
      getContext: () => ({
        currentUser: {
          id: scopeValues.userId,
          organizationId: scopeValues.organizationId,
          teamId: scopeValues.teamId,
        },
      }),
      getWindow: () => window,
      loadRemoteWorkspace: async () => ({
        objectTracks: [{ ...track, playerLabel: "Central Player 8", segments: [] }],
        dynamicGraphics: [{
          id: "graphic-track-reload",
          clipId: scopeValues.clipId,
          type: "circle",
          source: "tracking",
          startMs: 0,
          endMs: track.endMs,
          bindings: [{ trackId: track.id, role: "primary", anchor: "ground" }],
        }],
      }),
      now: () => 1_800_000_121_000,
    });
    await controller.restore();
    const restored = state.presentation.current.sections[0].items[0];
    const isolatedUser = await localStore.loadLocalTrackingTracks({
      ...scopeValues,
      userId: "another-analyst",
    }, window);
    const isolatedClip = await localStore.loadLocalTrackingTracks({
      ...scopeValues,
      clipId: "another-clip",
    }, window);
    const persisted = await localStore.loadLocalTrackingTracks(scope, window);
    controller.dispose();
    return {
      chunkCount: contract.createLocalTrackingTrackBundle({ scope, track }).record.chunkCount,
      graphicCount: restored.dynamicGraphics.length,
      isolatedClipCount: isolatedClip.length,
      isolatedUserCount: isolatedUser.length,
      persistedPointCount: persisted[0].track.segments[0].points.length,
      restoredLabel: restored.objectTracks[0].playerLabel,
      restoredPointCount: restored.objectTracks[0].segments[0].points.length,
      status: state.presentation.tracking.workspace.status,
    };
  });

  expect(result).toEqual({
    chunkCount: 2,
    graphicCount: 1,
    isolatedClipCount: 0,
    isolatedUserCount: 0,
    persistedPointCount: 1500,
    restoredLabel: "Central Player 8",
    restoredPointCount: 1500,
    status: "restored",
  });
});

test("tracking correction outbox survives reload and retries only inside its exact scope", async ({ page }) => {
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1", { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase("football-science-local-tracking-workspaces");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(true);
      request.onblocked = () => resolve(false);
    });
    const localStore = await import(
      "/src/modules/video-analysis/services/localTrackingCorrectionOutboxStore.js"
    );
    const { createTrackingCorrectionOutboxController } = await import(
      "/src/modules/video-analysis/controllers/trackingCorrectionOutboxController.js"
    );
    const scopeValues = {
      organizationId: "org-correction-reload",
      teamId: "team-correction-reload",
      userId: "analyst-correction-reload",
      matchId: "match-correction-reload",
      videoId: "video-correction-reload",
      clipId: "clip-correction-reload",
    };
    const track = {
      id: "11111111-1111-4111-8111-111111111111",
      clipId: scopeValues.clipId,
      videoId: scopeValues.videoId,
      entityType: "player",
      playerLabel: "Player 8",
      status: "review",
      startMs: 0,
      endMs: 2000,
      confidence: 0.9,
      identityConfidence: 0.9,
      segments: [{ id: "segment-correction", startMs: 0, endMs: 2000, points: [
        { atMs: 0, x: 0.2, y: 0.4, width: 0.08, height: 0.2, confidence: 0.9 },
        { atMs: 2000, x: 0.4, y: 0.4, width: 0.08, height: 0.2, confidence: 0.9 },
      ] }],
      metadata: {
        localWorkspaceStatus: "ready",
        localWorkspaceTrackKey: "workspace-correction-reload",
      },
    };
    const item = {
      id: "item-correction-reload",
      clipId: scopeValues.clipId,
      clip: {
        id: scopeValues.clipId,
        match_id: scopeValues.matchId,
        video_id: scopeValues.videoId,
      },
      objectTracks: [track],
      dynamicGraphics: [],
    };
    let state = {
      match: { id: scopeValues.matchId },
      video: { id: scopeValues.videoId, match_id: scopeValues.matchId },
      presentation: {
        current: { sections: [{ id: "section-correction-reload", items: [item] }] },
        selectedItemId: item.id,
        selectedClipId: item.clipId,
        tracking: {
          selectedTrackIds: [track.id],
          workspace: { status: "restored", pendingCorrectionCount: 0, error: "" },
        },
      },
    };
    const context = { currentUser: {
      id: scopeValues.userId,
      organizationId: scopeValues.organizationId,
      teamId: scopeValues.teamId,
    } };
    const remoteCalls = [];
    let remoteOnline = false;
    const options = {
      getState: () => state,
      updateState: (updater) => { state = updater(state); },
      getContext: () => context,
      getWindow: () => window,
      persistRemote: async (payload) => {
        remoteCalls.push(structuredClone(payload));
        if (!remoteOnline) throw new Error("Central correction audit offline.");
        return { correction: payload };
      },
    };
    const operationId = "correction-reload-operation-1";
    const firstController = createTrackingCorrectionOutboxController(options);
    try {
      await firstController.persist({
        operationId,
        objectTrackId: track.id,
        atMs: 1000,
        correctionType: "occlusion",
        reason: "Marked occluded",
        metadata: { occluded: true },
      });
    } catch {
    }
    firstController.dispose();

    const secondController = createTrackingCorrectionOutboxController(options);
    await secondController.restore();
    const scope = {
      ...scopeValues,
      localVideoIdentifier: "",
    };
    const retained = await localStore.loadLocalTrackingCorrections(scope, window);
    const isolatedUser = await localStore.loadLocalTrackingCorrections({
      ...scope,
      userId: "another-analyst",
    }, window);
    const isolatedClip = await localStore.loadLocalTrackingCorrections({
      ...scope,
      clipId: "another-clip",
    }, window);
    let conflictCode = "";
    try {
      await localStore.saveLocalTrackingCorrection(scope, {
        ...retained[0],
        reason: "Changed protected content",
      }, { win: window });
    } catch (error) {
      conflictCode = error.code || error.message;
    }
    const statusAfterRestore = state.presentation.tracking.workspace.status;
    const pendingAfterRestore = state.presentation.tracking.workspace.pendingCorrectionCount;
    remoteOnline = true;
    const retried = await secondController.retry();
    const remaining = await localStore.loadLocalTrackingCorrections(scope, window);
    secondController.dispose();
    return {
      conflictCode,
      isolatedClipCount: isolatedClip.length,
      isolatedUserCount: isolatedUser.length,
      operationIds: remoteCalls.map((entry) => entry.operationId),
      pendingAfterRestore,
      pendingAfterRetry: state.presentation.tracking.workspace.pendingCorrectionCount,
      remainingCount: remaining.length,
      retried,
      statusAfterRestore,
      statusAfterRetry: state.presentation.tracking.workspace.status,
    };
  });

  expect(result).toEqual({
    conflictCode: "LOCAL_TRACKING_CORRECTION_CONFLICT",
    isolatedClipCount: 0,
    isolatedUserCount: 0,
    operationIds: ["correction-reload-operation-1", "correction-reload-operation-1"],
    pendingAfterRestore: 1,
    pendingAfterRetry: 0,
    remainingCount: 0,
    retried: true,
    statusAfterRestore: "pending-sync",
    statusAfterRetry: "restored",
  });
});

test("tracking telestration follows a selected player and persists metadata", async ({ page }, testInfo) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await openTrackingWorkspace(page);
  await expect.poll(() => page.evaluate(() => (
    window.__videoAnalysisRequests || []
  ).some((request) => request.action === "tracking-workspace"))).toBe(true);
  await createTrackedHighlight(page);
  await expect(page.locator(".video-analysis-tracking-list li")).toContainText("Alex Morgan");
  await expect.poll(() => page.evaluate(() => (window.__videoAnalysisRequests || []).some((request) => request.action === "save-object-track"))).toBe(true);
  await expect.poll(() => page.evaluate(() => (window.__videoAnalysisRequests || []).some((request) => request.action === "save-dynamic-graphic"))).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("tracking-telestration-desktop.png"), fullPage: true });
  expect(pageErrors).toEqual([]);
});

test("multi-target queue remains clear and contained before shared-state tracking", async ({ page }, testInfo) => {
  await openTrackingWorkspace(page);
  await page.locator('[data-video-analysis-tracking-field="playerId"]').selectOption("p1");
  await drawTrackingTarget(page, 0.26, 0.28, 0.35, 0.62);
  await page.locator('[data-video-analysis-tracking-action="queue-target"]').click();
  await expect(page.locator(".video-analysis-tracking-batch li")).toHaveCount(1);
  await expect(page.locator(".video-analysis-tracking-batch")).toContainText("Alex Morgan");

  await page.locator('[data-video-analysis-tracking-field="playerId"]').selectOption("p2");
  await drawTrackingTarget(page, 0.58, 0.25, 0.67, 0.6);
  await expect(page.locator(".video-analysis-tracking-batch li")).toHaveCount(2);
  await expect(page.locator(".video-analysis-tracking-batch")).toContainText("2/8");
  await expect(page.locator(".video-analysis-track-prompt")).toHaveCount(2);
  await expect(page.locator('[data-video-analysis-tracking-action="run"]')).toHaveText("Track 2 targets");
  await expect(page.locator('[data-video-analysis-tracking-action="run"]')).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("tracking-batch-desktop.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  const geometry = await page.locator(".video-analysis-tracking-batch").evaluate((element) => ({
    right: element.getBoundingClientRect().right,
    viewportWidth: window.innerWidth,
    pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
    elementOverflow: element.scrollWidth - element.clientWidth,
  }));
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth + 1);
  expect(geometry.pageOverflow).toBeLessThanOrEqual(1);
  expect(geometry.elementOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-batch-mobile.png"), fullPage: true });
});

test("tracking review marks visibility and supports race-safe undo and redo", async ({ page }, testInfo) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await openTrackingWorkspace(page);
  await createTrackedHighlight(page);
  const review = page.locator(".video-analysis-tracking-review");
  await expect(review).toContainText("review event");
  await expect(review.locator('[data-video-analysis-tracking-action="review-identity"]')).toBeEnabled();

  await review.locator('[data-video-analysis-tracking-action="review-visibility"]').click();
  await expect(review.locator('[data-video-analysis-tracking-action="review-visibility"]')).toHaveText("Mark visible");
  await expect(review.locator('[data-video-analysis-tracking-action="review-undo"]')).toBeEnabled();

  await review.locator('[data-video-analysis-tracking-action="review-undo"]').click();
  await expect(review.locator('[data-video-analysis-tracking-action="review-visibility"]')).toHaveText("Mark occluded");
  await expect(review.locator('[data-video-analysis-tracking-action="review-redo"]')).toBeEnabled();

  await review.locator('[data-video-analysis-tracking-action="review-redo"]').click();
  await expect(review.locator('[data-video-analysis-tracking-action="review-visibility"]')).toHaveText("Mark visible");
  await page.screenshot({ path: testInfo.outputPath("tracking-review-desktop.png"), fullPage: true });
  expect(pageErrors).toEqual([]);
});

test("tracking review relabels a saved player as ball and restores it with undo", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await openTrackingWorkspace(page);
  await createTrackedHighlight(page);
  const review = page.locator(".video-analysis-tracking-review");
  const entityAction = review.locator('[data-video-analysis-tracking-action="review-entity"]');
  await expect(entityAction).toBeDisabled();

  await page.locator('[data-video-analysis-tracking-field="entityType"]').selectOption("ball");
  await expect(entityAction).toBeEnabled();
  await entityAction.click();
  await expect(page.locator(".video-analysis-tracking-side h3")).toHaveText("Ball");
  await expect(review.locator('[data-video-analysis-tracking-action="review-identity"]')).toHaveCount(0);
  await expect(entityAction).toBeDisabled();

  await review.locator('[data-video-analysis-tracking-action="review-undo"]').click();
  await expect(page.locator(".video-analysis-tracking-side h3")).not.toHaveText("Ball");
  await expect(review.locator('[data-video-analysis-tracking-action="review-identity"]')).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test("continuity review action stays clear and contained on desktop and mobile", async ({ page }, testInfo) => {
  await mountContinuityReviewFixture(page);
  const review = page.locator(".video-analysis-tracking-review");
  const continuity = review.locator('[data-video-analysis-tracking-action="review-continuity"]');
  await expect(continuity).toBeEnabled();
  await expect(continuity).toHaveText("Confirm continuity");
  const geometry = async () => review.evaluate((element) => ({
    left: element.getBoundingClientRect().left,
    right: element.getBoundingClientRect().right,
    viewportWidth: window.innerWidth,
    pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
    elementOverflow: element.scrollWidth - element.clientWidth,
  }));
  let measured = await geometry();
  expect(measured.left).toBeGreaterThanOrEqual(0);
  expect(measured.right).toBeLessThanOrEqual(measured.viewportWidth + 1);
  expect(measured.pageOverflow).toBeLessThanOrEqual(1);
  expect(measured.elementOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-continuity-desktop.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  measured = await geometry();
  expect(measured.right).toBeLessThanOrEqual(measured.viewportWidth + 1);
  expect(measured.pageOverflow).toBeLessThanOrEqual(1);
  expect(measured.elementOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-continuity-mobile.png"), fullPage: true });
});

test("structural track repair swaps crossed identities and remains atomically reversible", async ({ page }, testInfo) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await mountStructuralReviewFixture(page);
  const review = page.locator(".video-analysis-tracking-review");
  const split = review.locator('[data-video-analysis-tracking-action="review-split"]');
  const swap = review.locator('[data-video-analysis-tracking-action="review-identity-swap"]');
  await expect(split).toBeEnabled();
  await expect(swap).toBeEnabled();

  await swap.click();
  await expect.poll(() => page.evaluate(() => window.__trackingStructuralActions.at(-1))).toMatchObject({
    action: "review-identity-swap",
    handled: true,
    error: "",
  });
  await expect.poll(() => page.evaluate(() => window.__trackingStructuralPaths())).toEqual([
    [0.2, 0.3, 0.3, 0.2],
    [0.8, 0.7, 0.7, 0.8],
  ]);
  await expect(review.locator('[data-video-analysis-tracking-action="review-undo"]')).toBeEnabled();

  await review.locator('[data-video-analysis-tracking-action="review-undo"]').click();
  await expect.poll(() => page.evaluate(() => window.__trackingStructuralPaths())).toEqual([
    [0.2, 0.3, 0.7, 0.8],
    [0.8, 0.7, 0.3, 0.2],
  ]);
  await review.locator('[data-video-analysis-tracking-action="review-redo"]').click();
  await expect.poll(() => page.evaluate(() => window.__trackingStructuralPaths())).toEqual([
    [0.2, 0.3, 0.3, 0.2],
    [0.8, 0.7, 0.7, 0.8],
  ]);
  await page.screenshot({ path: testInfo.outputPath("tracking-structural-review-desktop.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  const geometry = await review.evaluate((element) => ({
    left: element.getBoundingClientRect().left,
    right: element.getBoundingClientRect().right,
    viewportWidth: window.innerWidth,
    pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
    elementOverflow: element.scrollWidth - element.clientWidth,
  }));
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth + 1);
  expect(geometry.pageOverflow).toBeLessThanOrEqual(1);
  expect(geometry.elementOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-structural-review-mobile.png"), fullPage: true });
  expect(pageErrors).toEqual([]);
});

test("trajectory fragments merge and false positives reject and restore without stale overlays", async ({ page }, testInfo) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await mountMergeRejectReviewFixture(page);
  const review = page.locator(".video-analysis-tracking-review");
  const merge = review.locator('[data-video-analysis-tracking-action="review-merge"]');
  await expect(merge).toBeEnabled();
  await merge.click();
  await expect.poll(() => page.evaluate(() => {
    const item = window.__trackingMergeRejectState.presentation.current.sections[0].items[0];
    return {
      trackIds: item.objectTracks.map((track) => track.id),
      binding: item.dynamicGraphics[0].bindings[0].trackId,
    };
  })).toEqual({ trackIds: ["track-fragment-first"], binding: "track-fragment-first" });
  await expect(page.locator(".video-analysis-dynamic-anchor.is-circle")).toBeVisible();

  await review.locator('[data-video-analysis-tracking-action="review-reject"]').click();
  await expect(review).toContainText("Rejected false positive");
  await expect(page.locator(".video-analysis-track-box")).toHaveCount(0);
  await expect(page.locator(".video-analysis-dynamic-anchor")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (
    window.__trackingMergeRejectState.presentation.current.sections[0].items[0].objectTracks[0].status
  ))).toBe("archived");

  await review.locator('[data-video-analysis-tracking-action="review-undo"]').click();
  await expect(page.locator(".video-analysis-track-box")).toBeVisible();
  await expect(page.locator(".video-analysis-dynamic-anchor.is-circle")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (
    window.__trackingMergeRejectState.presentation.current.sections[0].items[0].objectTracks[0].status
  ))).toBe("review");

  await page.setViewportSize({ width: 390, height: 844 });
  const geometry = await page.locator(".video-analysis-tracking-side").evaluate((element) => ({
    right: element.getBoundingClientRect().right,
    viewportWidth: window.innerWidth,
    pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
    elementOverflow: element.scrollWidth - element.clientWidth,
  }));
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth + 1);
  expect(geometry.pageOverflow).toBeLessThanOrEqual(1);
  expect(geometry.elementOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-merge-reject-mobile.png"), fullPage: true });
  expect(pageErrors).toEqual([]);
});

test("freehand telestration draws, undoes, redoes and persists a bounded path", async ({ page }, testInfo) => {
  await openDrawingWorkspace(page);
  const path = await drawFreehandPath(page);
  await expect(path).toBeVisible();
  expect((await path.getAttribute("points"))?.trim().split(/\s+/).length).toBeGreaterThan(4);
  await expect(page.locator(".video-analysis-drawing-layer-list")).toContainText("freehand");

  await page.locator("[data-video-analysis-drawing-undo]").click();
  await expect(page.locator(".video-analysis-drawing-freehand:not(.is-draft)")).toHaveCount(0);
  await page.locator("[data-video-analysis-drawing-redo]").click();
  await expect(page.locator(".video-analysis-drawing-freehand:not(.is-draft)")).toHaveCount(1);
  await page.locator(".video-analysis-drawing-settings summary").click();
  await page.locator("[data-video-analysis-drawing-save]").click();
  await expect.poll(() => page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((request) => request.action === "save-drawing-layer")?.body?.drawingLayer || null
  ))).toMatchObject({ tool: "freehand" });
  const savedPointCount = await page.evaluate(() => (
    [...(window.__videoAnalysisRequests || [])].reverse().find((request) => request.action === "save-drawing-layer")?.body?.drawingLayer?.geometry?.points?.length || 0
  ));
  expect(savedPointCount).toBeGreaterThan(4);
  expect(savedPointCount).toBeLessThanOrEqual(256);
  await page.screenshot({ path: testInfo.outputPath("freehand-telestration-desktop.png"), fullPage: true });
});

test("freehand controls and saved path stay contained on mobile", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDrawingWorkspace(page);
  await expect(await drawFreehandPath(page)).toBeVisible();
  const geometry = await page.locator(".video-analysis-drawing-builder").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      viewportWidth: window.innerWidth,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth + 1);
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("freehand-telestration-mobile.png"), fullPage: true });
});

test("tracking controls and overlays stay contained on mobile", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTrackingWorkspace(page);
  await createTrackedHighlight(page);
  await page.locator('[data-video-analysis-tracking-action="ground-truth-toggle"]').click();
  await expect(page.locator('[data-video-analysis-tracking-action="ground-truth-toggle"]')).toHaveText("Remove target");
  await expect(page.locator('[data-video-analysis-tracking-action="ground-truth-target"]')).toHaveCount(0);
  const reviewer = page.locator('[data-video-analysis-tracking-field="groundTruthReviewer"]');
  await expect(reviewer).toBeVisible();
  await reviewer.fill("Mobile Analyst");
  await reviewer.press("Tab");
  await expect(page.locator('[data-video-analysis-tracking-field="groundTruthReviewer"]'))
    .toHaveValue("Mobile Analyst");
  const sceneReview = page.locator(".video-analysis-ground-truth__scene-review");
  const sceneProgress = sceneReview.locator(".video-analysis-ground-truth__scene-progress span");
  await expect(sceneProgress).toHaveText(/^0\/\d+$/);
  const checkpoint = sceneReview.locator(".video-analysis-ground-truth__checkpoint");
  await expect(checkpoint).toContainText("Next checkpoint");
  await expect(checkpoint).toContainText("Selected visible");
  await expect(checkpoint).toContainText(/P\s+1\s+\|\s+B\s+0\s+\|\s+R\s+0/);
  expect(await checkpoint.locator('[data-video-analysis-tracking-action="ground-truth-checkpoint-select"]').count())
    .toBeGreaterThan(0);
  await expect(page.locator('[data-video-analysis-tracking-field="groundTruthAttested"]')).toBeDisabled();
  await sceneReview.locator('[data-video-analysis-tracking-action="ground-truth-scene-review"]').click();
  await expect(sceneProgress).toHaveText(/^0\/\d+$/);
  await expect(page.locator(".video-analysis-ground-truth__status.is-error")).toContainText("known checkpoint issues");
  const geometry = await page.locator(".video-analysis-drawing-builder").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      viewportWidth: window.innerWidth,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth + 1);
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  const suiteGeometry = await page.locator(".video-analysis-benchmark-suite").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      viewportWidth: window.innerWidth,
      overflow: element.scrollWidth - element.clientWidth,
    };
  });
  expect(suiteGeometry.left).toBeGreaterThanOrEqual(0);
  expect(suiteGeometry.right).toBeLessThanOrEqual(suiteGeometry.viewportWidth + 1);
  expect(suiteGeometry.overflow).toBeLessThanOrEqual(1);
  const groundTruthGeometry = await page.locator(".video-analysis-ground-truth").evaluate((element) => ({
    right: element.getBoundingClientRect().right,
    viewportWidth: window.innerWidth,
    overflow: element.scrollWidth - element.clientWidth,
  }));
  expect(groundTruthGeometry.right).toBeLessThanOrEqual(groundTruthGeometry.viewportWidth + 1);
  expect(groundTruthGeometry.overflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-telestration-mobile.png"), fullPage: true });
});

test("tracking progress telemetry stays contained on desktop and mobile", async ({ page }, testInfo) => {
  await mountTrackingProgressFixture(page);
  const progress = page.locator(".video-analysis-tracking-progress");
  await expect(progress).toBeVisible();
  await expect(progress).toContainText("64% | 1m 4s elapsed | ~36s left | 16/25 frames");
  await expect(page.locator(".video-analysis-tracking-provenance")).toContainText("SAM 2.1 Hiera Tiny | MPS | 12.5 fps");
  const geometry = async () => progress.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      viewportWidth: window.innerWidth,
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      elementOverflow: element.scrollWidth - element.clientWidth,
    };
  });
  let measured = await geometry();
  expect(measured.left).toBeGreaterThanOrEqual(0);
  expect(measured.right).toBeLessThanOrEqual(measured.viewportWidth + 1);
  expect(measured.pageOverflow).toBeLessThanOrEqual(1);
  expect(measured.elementOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-progress-desktop.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  measured = await geometry();
  expect(measured.left).toBeGreaterThanOrEqual(0);
  expect(measured.right).toBeLessThanOrEqual(measured.viewportWidth + 1);
  expect(measured.pageOverflow).toBeLessThanOrEqual(1);
  expect(measured.elementOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-progress-mobile.png"), fullPage: true });
});

test("verified benchmark evidence stays scannable and contained on desktop and mobile", async ({ page }, testInfo) => {
  await mountBenchmarkResultFixture(page);
  const panel = page.locator(".video-analysis-benchmark-suite");
  await expect(panel).toContainText("Provider benchmark passed");
  await expect(panel).toContainText(/HOTA\s*83\.0%/);
  await expect(panel).toContainText(/IDF1\s*79\.0%/);
  await expect(panel.locator('[data-video-analysis-tracking-action="tracking-benchmark-evidence-download"]')).toBeEnabled();
  const geometry = async () => panel.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      viewportWidth: window.innerWidth,
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      elementOverflow: element.scrollWidth - element.clientWidth,
    };
  });
  let measured = await geometry();
  expect(measured.left).toBeGreaterThanOrEqual(0);
  expect(measured.right).toBeLessThanOrEqual(measured.viewportWidth + 1);
  expect(measured.pageOverflow).toBeLessThanOrEqual(1);
  expect(measured.elementOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-benchmark-result-desktop.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  measured = await geometry();
  expect(measured.left).toBeGreaterThanOrEqual(0);
  expect(measured.right).toBeLessThanOrEqual(measured.viewportWidth + 1);
  expect(measured.pageOverflow).toBeLessThanOrEqual(1);
  expect(measured.elementOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-benchmark-result-mobile.png"), fullPage: true });
});

test("candidate pipeline evidence stays operational and contained on desktop and mobile", async ({ page }, testInfo) => {
  await mountCandidatePipelineFixture(page);
  const panel = page.locator(".video-analysis-candidate");
  await expect(panel).toContainText("Tracking Intelligence v2");
  await expect(panel).toContainText("Review required");
  await expect(panel).toContainText(/Identity review\s*20/);
  await expect(panel.locator('[data-video-analysis-tracking-candidate-stage="reidentification"]')).toHaveAttribute("aria-pressed", "true");
  await expect(panel.locator('[data-video-analysis-tracking-action="candidate-pipeline-run"]')).toBeEnabled();
  const geometry = async () => panel.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      viewportWidth: window.innerWidth,
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      elementOverflow: element.scrollWidth - element.clientWidth,
    };
  });
  let measured = await geometry();
  expect(measured.left).toBeGreaterThanOrEqual(0);
  expect(measured.right).toBeLessThanOrEqual(measured.viewportWidth + 1);
  expect(measured.pageOverflow).toBeLessThanOrEqual(1);
  expect(measured.elementOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-candidate-desktop.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  measured = await geometry();
  expect(measured.left).toBeGreaterThanOrEqual(0);
  expect(measured.right).toBeLessThanOrEqual(measured.viewportWidth + 1);
  expect(measured.pageOverflow).toBeLessThanOrEqual(1);
  expect(measured.elementOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("tracking-candidate-mobile.png"), fullPage: true });
});
