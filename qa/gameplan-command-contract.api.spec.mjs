import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  buildGameplanPreparation,
  resolveGameplanPhaseKeys,
  selectGameplanFocusSuggestions,
} from "../src/modules/gameplan/gameplan-preparation-selectors.mjs";
import { resolveGameplanPresentationLineup } from "../src/modules/gameplan/gameplan-presentation-adapter.mjs";
import { resolveGameplanFixture } from "../src/modules/gameplan/gameplan-fixture-selection.mjs";

const gameplanStateSource = readFileSync(new URL("../gameplan-state.js", import.meta.url), "utf8");
const gameplanState = await import(`data:text/javascript;base64,${Buffer.from(gameplanStateSource).toString("base64")}`);
const { createGameplanFromMatch, gameplanCommandPhaseKeys, normalizeGameplan } = gameplanState;

test("Gameplan uses four explicit phases without transition guessing or Set Pieces", () => {
  expect(gameplanCommandPhaseKeys).toEqual([
    "inPossession",
    "outOfPossession",
    "attackingTransition",
    "defensiveTransition",
  ]);
  expect(resolveGameplanPhaseKeys({ phase: "Offensive Transition" })).toEqual(["attackingTransition"]);
  expect(resolveGameplanPhaseKeys({ phase: "Attacking Transition" })).toEqual(["attackingTransition"]);
  expect(resolveGameplanPhaseKeys({ phase: "Defensive Transition" })).toEqual(["defensiveTransition"]);
  expect(resolveGameplanPhaseKeys({ phase: "Set Pieces", subPhase: "Offensive Set Pieces" })).toEqual([]);
});

test("Gameplan preparation reads structured weekly principles and excludes Set Pieces", () => {
  const preparation = buildGameplanPreparation({
    plan: { date: "2026-08-22" },
    periodizationState: {
      days: {
        "2026-08-19": {
          matchPhases: ["Defensive Transition"],
          subPhases: ["Defensive Transition"],
          teamPrinciples: ["Delay the opponent to allow recovery"],
          miniGamePrinciples: ["First 3 steps"],
          mainFocus: "Control after loss",
        },
        "2026-08-20": {
          matchPhases: ["Offensive Transition"],
          subPhases: ["Offensive Transition"],
          teamPrinciples: "Attack immediately after regaining the ball",
          miniGamePrinciples: [],
        },
        "2026-08-21": {
          matchPhases: ["Set Pieces"],
          subPhases: ["Offensive Set Pieces"],
          teamPrinciples: ["Create a clear scoring threat from set pieces"],
          miniGamePrinciples: [],
        },
      },
    },
    sessionState: {
      sessions: {
        "2026-08-18": {
          title: "Build up",
          blocks: [
            {
              id: "block-1",
              title: "Build through pressure",
              phase: "In Possession",
              subPhase: "Build Up",
              principles: "Break pressure with control to progress play",
            },
          ],
        },
      },
    },
  });

  expect(preparation.days.map((day) => day.mdLabel)).toEqual(["MD-5", "MD-4", "MD-3", "MD-2", "MD-1"]);
  expect(preparation.teamCandidates.map((item) => [item.phaseKey, item.principle])).toEqual(
    expect.arrayContaining([
      ["inPossession", "Break pressure with control to progress play"],
      ["attackingTransition", "Attack immediately after regaining the ball"],
      ["defensiveTransition", "Delay the opponent to allow recovery"],
    ])
  );
  expect(preparation.entries.some((entry) => entry.principle.includes("set pieces"))).toBe(false);
  expect(preparation.miniGameCandidates).toEqual([
    expect.objectContaining({ phaseKey: "defensiveTransition", principle: "First 3 steps" }),
  ]);
});

test("Gameplan reads the relevant Presentation XI and derives the bench from Match Squad", () => {
  const players = Array.from({ length: 14 }, (_, index) => ({ id: `p${index + 1}`, name: `Player ${index + 1}` }));
  const scheduleMatches = [
    { id: "match-1", date: "2026-08-22", time: "16:00" },
    { id: "match-2", date: "2026-08-29", time: "16:00" },
  ];
  const lineup = {
    gk: "p1",
    lb: "p2",
    lcb: "p3",
    rcb: "p4",
    rb: "p5",
    lcm: "p6",
    cm: "p7",
    rcm: "p8",
    lw: "p9",
    st: "p10",
    rw: "p11",
  };
  const presentationState = {
    decks: {
      "2026-08-18": {
        updatedAt: "2026-08-20T10:00:00.000Z",
        infoSlides: [
          { layout: "match-squad", matchSquadPlayerIds: players.slice(0, 14).map((player) => player.id) },
          { layout: "starting-xi", formation: "4-3-3", lineup },
        ],
      },
      "2026-08-25": {
        updatedAt: "2026-08-25T10:00:00.000Z",
        infoSlides: [{ layout: "starting-xi", formation: "4-4-2", lineup: { gk: "p14" } }],
      },
    },
  };

  const selection = resolveGameplanPresentationLineup({
    presentationState,
    scheduleMatches,
    plan: { matchEventId: "match-1", date: "2026-08-22", lineup: {} },
    players,
  });

  expect(selection.source).toBe("Presentation");
  expect(selection.sourceDate).toBe("2026-08-18");
  expect(selection.formationLabel).toBe("4-3-3");
  expect(selection.startingPlayerIds).toHaveLength(11);
  expect(selection.benchPlayerIds).toEqual(["p12", "p13", "p14"]);
  expect(selection.status).toBe("ready");
});

test("Gameplan excludes earlier fixtures and follow-up from both training sources", () => {
  const plan = { date: "2026-09-06", matchEventId: "selected" };
  const scheduleMatches = [
    { date: "2026-09-06", id: "selected" },
    { date: "2026-09-02", id: "previous" },
  ];
  const days = {
    "2026-09-01": { matchDay: "MD-5", teamPrinciples: ["Before the previous match"] },
    "2026-09-02": { teamPrinciples: ["Previous match day"] },
    "2026-09-03": { teamPrinciples: ["Automatic MD+1"] },
    "2026-09-04": { matchDay: "Match Day +2", teamPrinciples: ["Previous match review"] },
    "2026-09-05": { matchDay: "MD\u22121", teamPrinciples: ["Final preparation"] },
    "2026-09-06": { teamPrinciples: ["Current match day"] },
  };
  for (const day of Object.values(days)) day.matchPhases = ["In Possession"];
  const sessions = Object.fromEntries(Object.keys(days).map((date) => [date, {
    blocks: [{ id: date, phase: "In Possession", principles: `Session cue ${date}` }],
  }]));
  const preparation = buildGameplanPreparation({
    plan, scheduleMatches, periodizationState: { days }, sessionState: { sessions },
  });
  expect(preparation.days.map((day) => day.date)).toEqual(["2026-09-05"]);
  expect(preparation.entries.map(({ principle, source }) => [principle, source])).toEqual([
    ["Final preparation", "Periodization"],
    ["Session cue 2026-09-05", "Session Planner"],
  ]);
});

test("a matching explicit preparation tag wins and ambiguous fixtures stay empty", () => {
  const plan = { date: "2026-09-06", matchEventId: "selected" };
  const days = {
    "2026-09-03": { matchDay: "Match Day -3", matchPhases: ["In Possession"], teamPrinciples: ["Planned for next match"] },
    "2026-09-04": { matchDay: "Match Day -1", matchPhases: ["In Possession"], teamPrinciples: ["Wrong preparation offset"] },
  };
  const input = {
    plan, periodizationState: { days },
    scheduleMatches: [{ date: "2026-09-02", id: "previous" }, { date: plan.date, id: plan.matchEventId }],
  };
  expect(buildGameplanPreparation(input).entries.map((entry) => entry.principle)).toEqual(["Planned for next match"]);
  expect(buildGameplanPreparation({
    ...input,
    scheduleMatches: [...input.scheduleMatches, { date: plan.date, id: "other-same-day-match" }],
  }).entries).toEqual([]);
});

test("suggestions select three short team principles, favor repeated days and cover distinct phases", () => {
  const principle = (text, phaseKey, days, sources = ["Periodization"]) => ({
    principle: text, phaseKey, dates: days.map((day) => `2026-09-0${day}`), sources,
  });
  const candidates = [
    principle("Play through pressure", "inPossession", [2, 4, 5]),
    principle("Attack the box", "inPossession", [4, 5]),
    principle("Force play wide", "outOfPossession", [5]),
    principle("Protect the centre after loss", "defensiveTransition", [4], ["Session Planner"]),
    principle("MG Principles: Time the third run", "attackingTransition", [2, 4, 5], ["Session Planner"]),
    principle("Long note ".repeat(20), "attackingTransition", [2, 4, 5], ["Session Planner"]),
  ];
  expect(selectGameplanFocusSuggestions(candidates).map((entry) => entry.principle)).toEqual([
    "Play through pressure",
    "Force play wide",
    "Protect the centre after loss",
  ]);
  expect(selectGameplanFocusSuggestions(candidates.slice(0, 2))).toHaveLength(2);
});

test("saved empty focus lists and blank drafts survive legacy normalization", () => {
  const plan = {
    id: "qa-plan",
    tactical: { defensiveTransition: "Legacy principle" },
    matchFocus: { focusItemsInitialized: true, focusItems: [] },
  };
  expect(normalizeGameplan(plan).matchFocus.focusItems).toEqual([]);
  plan.matchFocus.focusItems = [{ id: "new-draft", principle: "", approved: false }];
  expect(normalizeGameplan(plan).matchFocus.focusItems).toMatchObject([{ id: "new-draft", principle: "", approved: false }]);
});

test("new Gameplans start empty instead of seeding synthetic coaching content", () => {
  const plan = createGameplanFromMatch({
    id: "match-1",
    title: "NCC - Boston",
    date: "2026-08-22",
  });

  expect(plan.scenarioCards).toEqual([]);
  expect(plan.staffResponsibilities).toEqual([]);
  expect(plan.checklist).toEqual([]);
  expect(plan.meeting.agenda).toBe("");
  expect(plan.matchFocus.focusItems).toEqual([]);
});

test("an upcoming fixture takes priority over a remembered past plan", () => {
  const past = { id: "old-plan", matchEventId: "old-match", date: "2026-09-06", title: "Past plan" };
  const next = { id: "next-match", date: "2027-01-16", title: "Next fixture" };
  const input = { plans: [past], matches: [next], activeId: past.id, today: "2026-12-03" };
  expect(resolveGameplanFixture(input).current).toMatchObject({ key: "fixture:next-match", match: next });
  expect(resolveGameplanFixture({ ...input, selection: past.id }).current.plan).toEqual(past);
  const saved = { id: "saved-plan", matchEventId: next.id, date: "2027-01-15", title: "Old title" };
  expect(resolveGameplanFixture({ ...input, plans: [past, saved] }).current).toMatchObject({
    key: saved.id, plan: saved, date: next.date, title: next.title,
  });
});

test("bench excludes the selected XI when Presentation sources are separate", () => {
  const selection = resolveGameplanPresentationLineup({
    plan: { date: "2027-01-16", matchEventId: "fixture" },
    scheduleMatches: [{ id: "fixture", date: "2027-01-16" }],
    presentationState: {
      decks: {
        "2027-01-16": {
          matchEventId: "other-fixture",
          infoSlides: [{ layout: "starting-xi", lineup: { cm: "other" } }],
        },
        "2027-01-14": {
          infoSlides: [{ layout: "match-squad", matchSquadPlayerIds: ["starter", "sub"] }],
        },
      },
      meetingDecks: {
        technical: {
          "2027-01-15": { infoSlides: [{ layout: "starting-xi", lineup: { cm: "starter" } }] },
        },
      },
    },
  });
  expect(selection.startingPlayerIds).toEqual(["starter"]);
  expect(selection.benchPlayerIds).toEqual(["sub"]);
  expect(selection.startingXiSourceMeetingType).toBe("technical");
  expect(selection.matchSquadSourceDate).toBe("2027-01-14");
});

test("saved tactical principles migrate into explicit match focus without Set Pieces", () => {
  const plan = normalizeGameplan({
    id: "legacy-plan",
    title: "Legacy match",
    tactical: {
      inPossession: "Create the free player behind their first line.",
      defensiveTransition: "Protect the centre before pressing the ball.",
      setPieces: "Legacy corner routine.",
    },
  });

  expect(plan.matchFocus.focusItems).toEqual([
    expect.objectContaining({
      phaseKey: "inPossession",
      principle: "Create the free player behind their first line.",
      sourceRefs: [expect.objectContaining({ label: "Saved Gameplan" })],
    }),
    expect.objectContaining({
      phaseKey: "defensiveTransition",
      principle: "Protect the centre before pressing the ball.",
    }),
  ]);
  expect(plan.matchFocus.focusItems.some((item) => item.phaseKey === "setPieces")).toBe(false);
  expect(plan.tactical.setPieces).toBe("Legacy corner routine.");
});
