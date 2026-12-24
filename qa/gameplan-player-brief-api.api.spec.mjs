import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const playerBrief = require("../api/_lib/gameplan-player-brief.js");
const permissionMatrix = require("../src/core/permission-matrix.cjs");

const secret = "unit-test-gameplan-player-brief-secret";

function sampleGameplanState() {
  return {
    schemaVersion: 2,
    activeGameplanId: "plan-1",
    gameplans: [
      {
        id: "plan-1",
        title: "Final Match Plan",
        opponent: "Rivals FC",
        date: "2026-05-20",
        kickoff: "19:00",
        venue: "Home Stadium",
        opponentPlan: {
          threats: "Staff-only opponent detail",
        },
        staffResponsibilities: [
          {
            role: "Analyst",
            reportAtHalftime: "Staff-only halftime report",
          },
        ],
        matchFocus: {
          miniGamePrinciples: [
            {
              principle: "Find the Third",
              phase: "Build Up",
              playerIds: ["player-1"],
            },
            {
              principle: "Blocked player private mini",
              phase: "Pressing",
              playerIds: ["player-2"],
            },
          ],
        },
        playerBrief: {
          headline: "Press together",
          message: "Player-facing only.",
          focus: "Protect the rest defence.",
          positionGroupFocus: "Midfield screen first.",
          individualFocus: "Default individual note.",
          individualNotes: {
            "player-1": "Scan before receiving.",
            "player-2": "Blocked player private detail.",
          },
          audiencePlayerIds: ["player-1"],
          publishedAt: "2026-05-17T12:00:00.000Z",
          phases: {
            inPossession: "Find the six early.",
          },
          readReceipts: {},
        },
      },
    ],
  };
}

const samplePlayerProfilesState = {
  players: [
    {
      id: "player-1",
      name: "Selected Player",
      number: "10",
      position: "Midfielder",
    },
    {
      id: "player-2",
      name: "Blocked Player",
      number: "8",
      position: "Midfielder",
    },
  ],
};

test("Gameplan Player Brief tokens are signed, expiring, and scoped to a player", () => {
  const token = playerBrief.createPlayerBriefToken(
    { planId: "plan-1", playerId: "player-1", expiresInHours: 2 },
    { secret, nowMs: 1_000_000 }
  );
  expect(token.ok).toBe(true);

  const verified = playerBrief.verifyPlayerBriefToken(token.token, { secret, nowMs: 1_000_000 });
  expect(verified).toEqual(
    expect.objectContaining({
      ok: true,
      payload: expect.objectContaining({ planId: "plan-1", playerId: "player-1" }),
    })
  );

  const forged = playerBrief.verifyPlayerBriefToken(`${token.token.slice(0, -4)}abcd`, { secret, nowMs: 1_000_000 });
  expect(forged.ok).toBe(false);

  const expired = playerBrief.verifyPlayerBriefToken(token.token, { secret, nowMs: 1_000_000 + 3 * 60 * 60 * 1000 });
  expect(expired.ok).toBe(false);
  expect(expired.reason).toContain("expired");
});

test("Gameplan Player Brief payload returns only player-facing fields", () => {
  const payload = playerBrief.resolvePlayerBriefPayload(sampleGameplanState(), samplePlayerProfilesState, {
    planId: "plan-1",
    playerId: "player-1",
  });
  expect(payload.ok).toBe(true);
  expect(payload.brief.headline).toBe("Press together");
  expect(payload.brief.positionGroupFocus).toBe("Midfield screen first.");
  expect(payload.brief.individualFocus).toBe("Scan before receiving.");
  expect(payload.brief.miniGamePrinciples).toEqual([
    expect.objectContaining({ principle: "Find the Third", phase: "Build Up" }),
  ]);
  expect(payload.player.name).toBe("Selected Player");
  expect(JSON.stringify(payload)).not.toContain("Staff-only");
  expect(JSON.stringify(payload)).not.toContain("Blocked player private detail");
  expect(JSON.stringify(payload)).not.toContain("Blocked player private mini");
  expect(JSON.stringify(payload)).not.toContain("individualNotes");
  expect(JSON.stringify(payload)).not.toContain("staffResponsibilities");
  expect(JSON.stringify(payload)).not.toContain("opponentPlan");
});

test("Archived Gameplan Player Briefs are no longer accessible", () => {
  const state = sampleGameplanState();
  state.gameplans[0].archivedAt = "2026-08-22T12:00:00.000Z";
  state.gameplans[0].archivedBy = "coach-1";
  const payload = playerBrief.resolvePlayerBriefPayload(state, samplePlayerProfilesState, {
    planId: "plan-1",
    playerId: "player-1",
  });
  expect(payload).toMatchObject({ ok: false, status: 404, reason: "Brief not found." });
});

test("Gameplan Player Brief audience and receipts stay enforced server-side", () => {
  const blocked = playerBrief.resolvePlayerBriefPayload(sampleGameplanState(), samplePlayerProfilesState, {
    planId: "plan-1",
    playerId: "player-2",
  });
  expect(blocked.ok).toBe(false);
  expect(blocked.status).toBe(403);

  const state = sampleGameplanState();
  const opened = playerBrief.upsertPlayerBriefReceipt(state, { planId: "plan-1", playerId: "player-1" });
  expect(opened.ok).toBe(true);
  expect(opened.receipt.openCount).toBe(1);

  const acknowledged = playerBrief.upsertPlayerBriefReceipt(state, {
    planId: "plan-1",
    playerId: "player-1",
    acknowledge: true,
    countOpen: false,
  });
  expect(acknowledged.ok).toBe(true);
  expect(acknowledged.receipt.acknowledgedAt).toBeTruthy();
  expect(acknowledged.receipt.openCount).toBe(1);
});

test("Gameplan Player Brief API is registered as a public signed route with staff-only signing in code", () => {
  expect(permissionMatrix.platformPermissionMatrixByModule.gameplan.routes).toContain("/api/gameplan-player-brief");
  expect(permissionMatrix.apiRouteSecurity["/api/gameplan-player-brief"]).toEqual(
    expect.objectContaining({
      moduleId: "gameplan",
      public: true,
      actions: expect.objectContaining({ GET: "read", POST: "write" }),
      enforcePermission: false,
    })
  );
});

test("Gameplan state carries elite workflow sections", async () => {
  const output = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
        const { cloneGameplanState, createGameplanFromMatch } = await import("./gameplan-state.js");
        const plan = createGameplanFromMatch({
          id: "match-1",
          title: "Rivals FC",
          date: "2026-05-20",
          time: "19:00",
        });
        const state = cloneGameplanState({
          activeGameplanId: plan.id,
          activeTab: "live",
          gameplans: [{
            ...plan,
            meeting: { decisions: "Press trigger approved." },
            scenarioCards: [{ title: "Protect lead", trigger: "75+", staffAction: "Control rest defence", status: "ready" }],
            evidence: [
              {
                title: "Opponent build-up clip",
                source: "Analysis Room",
                linkedSourceType: "analysis",
                linkedSourceId: "clip-1",
                linkedSourceLabel: "Analysis Room",
                linkedWorkspace: "analysis-room",
                mediaType: "clip",
                matchEventId: "match-1",
                sourceRef: "football-analysis-room-v1:clips#clip-1",
                confidence: "high",
                url: "https://example.com/clip",
              },
            ],
            lineup: {
              formation: "4-3-3",
              startingPlayerIds: ["player-1"],
              benchPlayerIds: ["player-2", "player-1"],
            },
            matchFocus: {
              sourceGeneratedAt: "2026-05-19T12:00:00.000Z",
              sourceWindow: "2026-05-14 to 2026-05-19",
              phasePrinciples: {
                inPossession: "Create width",
                outOfPossession: "Protect central lane",
              },
              miniGamePrinciples: [
                {
                  id: "mini-1",
                  principle: "Find the Third",
                  phase: "Build Up",
                  playerIds: ["player-1"],
                  source: "Periodization",
                },
              ],
            },
            playerBrief: {
              ...plan.playerBrief,
              positionGroupFocus: "Midfield screen first.",
              individualNotes: { "player-1": "Scan before receiving." },
            },
            live: {
              observations: [{ minute: "33", phase: "Out of Possession", observation: "Their six is free.", status: "reported" }],
              halftime: { keyMessage: "Protect central access." },
            },
            review: { lessons: "Trigger worked after first adjustment." },
          }],
        });
        const active = state.gameplans[0];
        console.log(JSON.stringify({
          activeTab: state.activeTab,
          planMode: state.planMode,
          agenda: active.meeting.agenda,
          decisions: active.meeting.decisions,
          scenario: active.scenarioCards[0],
          evidence: active.evidence[0],
          lineup: active.lineup,
          matchFocus: active.matchFocus,
          playerNote: active.playerBrief.individualNotes["player-1"],
          observation: active.live.observations[0],
          lessons: active.review.lessons,
        }));
      `,
    ],
    { cwd: process.cwd(), encoding: "utf8" }
  );
  const result = JSON.parse(output.trim().split("\n").at(-1));

  expect(result.activeTab).toBe("matchday");
  expect(result.planMode).toBe("briefing");
  expect(result.agenda).toBe("");
  expect(result.decisions).toBe("Press trigger approved.");
  expect(result.scenario).toEqual(expect.objectContaining({ title: "Protect lead", status: "ready" }));
  expect(result.evidence).toEqual(
    expect.objectContaining({
      confidence: "high",
      linkedSourceType: "analysis",
      linkedSourceId: "clip-1",
      mediaType: "clip",
    })
  );
  expect(result.lineup).toEqual(
    expect.objectContaining({
      formation: "4-3-3",
      startingPlayerIds: ["player-1"],
      benchPlayerIds: ["player-2"],
    })
  );
  expect(result.matchFocus.phasePrinciples.inPossession).toContain("Create width");
  expect(result.matchFocus.miniGamePrinciples[0]).toEqual(
    expect.objectContaining({
      principle: "Find the Third",
      phase: "Build Up",
      playerIds: ["player-1"],
    })
  );
  expect(result.playerNote).toBe("Scan before receiving.");
  expect(result.observation).toEqual(expect.objectContaining({ minute: "33", status: "reported" }));
  expect(result.lessons).toContain("Trigger worked");
});

test("an assigned Gameplan link stays unavailable until the player is restored", () => {
  const gameplan = sampleGameplanState();
  const request = { planId: "plan-1", playerId: "player-1" };
  const roster = { players: [], archivedPlayers: [{ id: request.playerId }] };
  expect(playerBrief.resolvePlayerBriefPayload(gameplan, roster, request).status).toBe(403);
  expect(playerBrief.resolvePlayerBriefPayload(gameplan, samplePlayerProfilesState, request).ok).toBe(true);
});
