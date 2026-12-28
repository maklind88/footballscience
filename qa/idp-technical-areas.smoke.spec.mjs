import { expect, test } from "@playwright/test";
import { individualTrainingSeed } from "../src/modules/idp/training/library-seed.mjs";

test("All 374 manual Player Board suggestions preserve the measured practice and goal sizes in new drafts", async ({ page }) => {
  await page.route("**/__idp-technical-areas", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html><head><link rel="stylesheet" href="/styles.css">
      <link rel="stylesheet" href="/session-planner-overrides.css">
      <link rel="stylesheet" href="/src/modules/session-planner/session-planner-tacticalboard.css">
      <link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body>
      <dialog open class="idp-form-dialog idp-new-exercise is-suggesting"><header>Exercise suggestions</header>
        <main class="idp-start-content"></main></dialog></body></html>`,
  }));
  await page.route("**/api/**", route => route.abort());
  await page.goto("/__idp-technical-areas");
  const results = await page.evaluate(async exercises => {
    const { gameModelTechnicalSkills } = await import("/src/modules/game-model/technical-skills.mjs");
    const { showSuggestions } = await import("/src/modules/idp/idp-exercise-suggestions.mjs");
    const { buildIdpPlayerBoardBlock } = await import("/src/modules/idp/idp-player-board-helpers.mjs");
    const { parseTrainingArea } = await import("/src/modules/tactical-board/training-area.mjs");
    const library = new Map(exercises.map(e => [e.id, e]));
    const root = document.querySelector("main");
    const issues = [], sizes = new Set();
    let count = 0;
    for (const skill of gameModelTechnicalSkills) {
      const profile = { playerId: "test", position: skill.category.startsWith("Goalkeeping") ? "GK" : "RW" };
      let draft;
      // Exercise the actual preview and Use suggestion callbacks. No IDP is saved.
      showSuggestions(root, { profile, library, focuses: [], catalog: { technicalSkills: [skill] },
        accept: value => { draft = value; }, back: () => {} });
      root.querySelector("[data-skill]").click();
      for (const choice of root.querySelectorAll("[data-variant]")) {
        choice.click();
        draft = null;
        root.querySelector("[data-use]").click();
        const block = buildIdpPlayerBoardBlock({ profile }, { intervention: draft });
        const preview = root.querySelector(".idp-start-preview");
        const board = preview.querySelector(".session-visual-board-training");
        const pitch = board?.querySelector(".session-training-pitch")?.getBoundingClientRect();
        const people = preview.querySelectorAll(".session-tactical-player, .session-tactical-coach").length;
        const { x, y } = parseTrainingArea(preview.querySelector(".idp-start-practice small").textContent) || {};
        const goals = [...preview.querySelectorAll(".session-training-goal")];
        const expected = block.tacticalElements.filter(e => e.type === "mini-goal" || e.type === "big-goal");
        const reason = message => issues.push([skill.id, choice.textContent, message]);
        if (!pitch?.height || Math.abs(pitch.width - pitch.height * x / y) >= 1 ||
            Number(board.dataset.trainingWidth) !== x || Number(board.dataset.trainingHeight) !== y ||
            block.trainingArea?.x !== x || block.trainingArea?.y !== y) reason("area");
        if (preview.querySelector(".session-pitch-diagram, .session-pitch-circle, .session-pitch-goal")) reason("full pitch");
        if (people < 1 || people > 2) reason("participants");
        const description = preview.querySelector(".idp-start-practice small").textContent;
        const solo = / · (1 player|1 taker|Defender)$/.test(description);
        if (people !== (solo ? 1 : 2)) reason("player count differs from setup");
        if (goals.length !== expected.length) reason("missing goal");
        for (const [i, goal] of goals.entries()) {
          const mini = /\b(mini|small) goal/i.test(preview.querySelector("details p").textContent);
          const size = mini ? 1.8 : 7.32;
          sizes.add(size);
          if (expected[i]?.type !== (mini ? "mini-goal" : "big-goal") ||
              Math.abs(goal.getBoundingClientRect().height - size * pitch.height / y) >= 1) reason("goal size");
        }
        count++;
      }
    }
    return { count, sizes: [...sizes].sort(), issues };
  }, individualTrainingSeed().exercises);
  expect(results).toEqual({ count: 374, sizes: [1.8, 7.32], issues: [] });
});
