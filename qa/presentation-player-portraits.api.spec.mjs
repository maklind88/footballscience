import { expect, test } from "@playwright/test";
import { defaultMedicalPlayers } from "../src/modules/medical/medical-default-roster.mjs";
import { createPresentationBirthdaySlide, createPresentationModeRenderer } from "../src/modules/presentation-mode/index.mjs";
import { renderLineupBoard } from "../src/modules/presentation-mode/presentation-lineup-board.mjs";
import { presentationPlayers } from "../src/modules/presentation-mode/presentation-object-tools.mjs";
import { renderPlayerLibrary } from "../src/modules/presentation-mode/presentation-player-library.mjs";
import { createPresentationSlideModel } from "../src/modules/presentation-mode/presentation-slide-model.mjs";

const legacy = defaultMedicalPlayers[0].photoUrl;
const current = "https://example.com/current.jpg";
const player = Object.freeze({ id: "test-1", name: "Alex Test", photoUrl: legacy });

test("presentation library, lineup boards and linked portraits respect player photos without changing slides or local media", () => {
  const profiles = { players: [player, { id: "test-2", name: "Jo Test", photoUrl: "javascript:invalid" }] };
  const deck = { textBoxes: { cover: [
    { id: "portrait", kind: "image", playerId: player.id },
    { id: "custom", kind: "image", mediaId: "file" },
  ] } };
  const before = structuredClone(deck);
  const slides = createPresentationSlideModel({
    getPlayerProfilesState: () => profiles,
    localMediaAttachments: new Map([["file", { url: "blob:local-image" }]]),
  });
  const readBoxes = () => slides.applySlideStyle(deck, { id: "cover" }).textBoxes;
  const libraryAndBoard = () => {
    const players = presentationPlayers(profiles);
    return renderPlayerLibrary(players)
      + renderLineupBoard({ id: "board", lineup: { gk: player.id } }, {}, { presentationPlayers: players });
  };
  const pending = libraryAndBoard();
  expect(pending).not.toContain("<img");
  expect(pending).toContain("No photo");
  expect(pending).toContain(">AT<");
  expect(readBoxes()[0]).toMatchObject({ mediaSrc: "", mediaStatus: "missing" });
  expect(readBoxes()[1].mediaSrc).toBe("blob:local-image");

  profiles.players[0] = { ...player, photoUrl: current };
  expect(libraryAndBoard().split(current)).toHaveLength(3);
  expect(readBoxes()[0]).toMatchObject({ mediaSrc: current, mediaStatus: "ready" });
  expect(readBoxes()[1].mediaSrc).toBe("blob:local-image");
  expect(deck).toEqual(before);
});

test("generated slides and saved leaderboard entries never display the old roster graphics", () => {
  const renderer = createPresentationModeRenderer();
  const dateValue = "2026-09-12";
  const birthday = createPresentationBirthdaySlide({
    dateValue, birthdayCalendar: { items: [{ ...player, nextBirthday: dateValue, daysUntil: 0 }] },
  });
  const html = [
    renderer.renderInfoSlide({}, birthday),
    renderer.renderLeaderboardSlide({}, { leaderboard: { standings: [{ ...player, rank: 1, points: 3 }] } }),
    renderer.renderMatchSquadSlide({}, { matchSquad: { selectedPlayers: [{ ...player, photoUrl: "", avatarUrl: legacy }] } }),
    renderer.renderOverviewSlide({ medicalRecommendations: [{ player: { ...player, photoUrl: "", imageUrl: legacy } }] }),
  ];
  for (const slide of html) {
    expect(slide).toContain(">AT<");
    expect(slide).not.toContain(legacy);
  }
});
