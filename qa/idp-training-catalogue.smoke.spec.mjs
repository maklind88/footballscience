import { expect, test } from "@playwright/test";
import { gameModelTechnicalSkills } from "../src/modules/game-model/technical-skills.mjs";
import { selectIdpTrainingActivities } from "../src/modules/idp/idp-training-schedule.mjs";
import { individualTrainingSeed } from "../src/modules/idp/training/library-seed.mjs";
import { trainingBoards } from "../api/_lib/idp-training.js";

// Exercise the real server selector and the board renderer, without a signed-in
// account, personal data or any writes. Names never supply the skill in this test.
async function scheduledCards(time) {
  const people = gameModelTechnicalSkills.map((_, i) => ({ id: "profile-" + i, player_id: "player-" + i }));
  const focuses = gameModelTechnicalSkills.map((skill,i) => ({
    id: "focus-" + i, player_id: people[i].player_id, profile_id: people[i].id, title: "Agreed focus",
    focus_level: i % 2 ? "main" : "secondary", category: "Technical", status: "Active", row_version: 1,
    metadata: { technical_skill_id: skill.id },
  }));
  const squad = new Map(people.map((p,i) => [p.player_id, {
    id: p.player_id, position: gameModelTechnicalSkills[i].category.startsWith("Goalkeeping") ? "GK" : "RW",
  }]));
  const activities = selectIdpTrainingActivities({
    now: Date.parse("2027-01-10T05:00:00Z"), timeZone: "America/New_York", teamId: "home", organizationId: "club",
    events: [{ id: "am", type: "training", title: "IDP", time, date: "2027-01-12" }],
  });
  const { exercises } = individualTrainingSeed();
  let reads = 0;
  const loadLibrary = async () => {
    reads++;
    return new Map(exercises.map(record => [record.id, record]));
  };
  const rows = await trainingBoards({ squad, focuses, people, activities, actions: new Map(), blocks: [], participation: new Map(), loadLibrary });
  expect(reads).toBe(1);
  expect(rows.filter(r => r.card.libraryExerciseId)).toHaveLength(187);
  expect(rows).toHaveLength(187);
  return rows.map(({ _save, ...row }, i) => {
    const skill = gameModelTechnicalSkills[i];
    expect(row.card.skillId).toBe(skill.id);
    expect(row.skill).toBe(skill.title);
    expect(row.alternatives).toHaveLength(time ? 1 : 2);
    expect(row.card.variant).toBe(time ? "lighter" : "standard");
    return { ...row, canManage: true };
  });
}

test("All 187 technical targets reach the scheduled Player Board with a full and a shorter practice", async ({ page }) => {
  await page.route("**/__idp-training-catalogue", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><html><head><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body><main class="idp-shell"></main></body></html>',
  }));
  await page.route("**/api/**", route => route.abort());
  await page.goto("/__idp-training-catalogue");
  const rows = [...await scheduledCards(""), ...await scheduledCards("10:00-10:04")];
  expect(new Set(rows.map(r => r.card.id)).size).toBe(374);
  const issues = await page.evaluate(async cards => {
    const { renderTrainingBoard } = await import("/src/modules/idp/idp-training-view.mjs");
    const { measuredCard } = await import("/src/modules/idp/training/measured-practice.mjs");
    const root = document.querySelector("main");
    const failures = [];
    for (const row of cards) {
      const profile = { playerId: row.playerId, playerName: "Test Player" };
      const { html, diagram } = renderTrainingBoard({ profile }, { training: { rows: [row], playerId: row.playerId } }, true);
      root.innerHTML = html + diagram;
      const text = root.textContent;
      const svg = root.querySelector('svg[role="img"]');
      const card = row.card;
      const { trainingArea } = measuredCard(card);
      const field = svg?.querySelector('rect[stroke="#fff"]');
      const fieldRatio = field?.width.baseVal.value / field?.height.baseVal.value;
      if (![row.skill, card.title, card.sourceTitle, card.measure, card.setup, ...card.cues].every(s => s && text.includes(s))
        || !trainingArea || !text.includes(trainingArea.x + " × " + trainingArea.y + " m")
        || !Number.isFinite(fieldRatio) || Math.abs(fieldRatio - trainingArea.x / trainingArea.y) > .001
        || card.diagram.players.length > 2
        || /undefined|\[object Object\]|NaN/.test(text + diagram)
        || root.querySelectorAll("li").length !== 3
        || !root.querySelector('[data-idp-training="approved"]')
        || svg?.getAttribute("aria-label") !== card.setup
        || svg?.querySelectorAll("polyline").length !== card.diagram.paths.length
        || svg?.querySelectorAll("circle").length !== card.diagram.players.length) failures.push(card.id);
    }
    return failures;
  }, rows);
  expect(issues).toEqual([]);
});
