import { expect, test } from "@playwright/test";
import { individualTrainingSeed } from "../src/modules/idp/training/library-seed.mjs";

const libraryKey = "football-session-exercise-library-v1";
const foldersKey = "football-session-exercise-library-folders-v1";
const plannerKey = "football-session-planner-v3";
const read = (page, key) => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);

async function openFolder(page) {
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => document.body.dataset.appReady === "true");
  await page.evaluate(() => document.querySelector("[data-dashboard-news-dismiss], [data-dashboard-modal-close]")?.click());
  await page.locator("[data-session-open-library]").first().click();
  const library = page.getByRole("dialog", { name: "Exercise Library", exact: true });
  await expect(library.getByRole("tab", { name: "Active 2", exact: true })).toBeVisible();
  await expect(library.locator('[data-session-library-folder="idp-individual-technical-training"]')).toHaveCount(0);
  await expect(library.locator('[data-session-use-exercise^="idp-training-"]')).toHaveCount(0);
  await expect(library.getByRole("button", { name: "Team 1", exact: true })).toBeVisible();
  await library.locator('[data-session-library-folder="staff-folder"]').click();
  await expect(library.locator("[data-session-library-drag-exercise]")).toHaveCount(1);
  await expect(library.locator("[data-session-edit-library-exercise]")).toHaveCount(1);
  await expect(library.locator("[data-session-use-exercise]")).toHaveCount(1);
  await expect(library.locator('[data-session-library-drag-exercise="unrelated"]')).toHaveCount(0);
  return library;
}

test("Session Planner omits all IDP templates while a staff copy with the same title stays editable and usable", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { exercises, folder } = individualTrainingSeed({ now: "2026-12-10T12:00:00Z", actorId: "qa-coach" });
  const date = "2026-12-11";
  await page.addInitScript(({ exercises, folder, date, libraryKey, foldersKey, plannerKey }) => {
    if (localStorage.getItem(libraryKey)) return;
    const block = { id: "block", label: "Block 1", title: "Current session exercise" };
    const copy = { ...exercises.find(row => row.id === "idp-training-gk-hands-to-line"), id: "staff-copy" };
    localStorage.setItem(libraryKey, JSON.stringify([...exercises, copy, { id: "unrelated", title: "Other team exercise" }]));
    localStorage.setItem(foldersKey, JSON.stringify([folder, {
      id: "staff-folder", name: "Team drills", visibility: "team", exerciseIds: ["staff-copy", exercises[0].id],
    }]));
    localStorage.setItem(plannerKey, JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "session", date, title: "Training", selectedBlockId: block.id, blocks: [block] },
    } }));
  }, { exercises, folder, date, libraryKey, foldersKey, plannerKey });

  const id = "staff-copy";
  const { organization, principles } = exercises.find(exercise => exercise.id === "idp-training-gk-hands-to-line");
  const title = "Secure the Feed & Reset";
  const library = await openFolder(page);
  const original = await read(page, plannerKey);
  await library.locator(`[data-session-edit-library-exercise="${id}"]`).click();
  const edit = page.locator("[data-session-library-edit-dialog]");
  const name = edit.locator('[data-session-library-edit-field="title"]');
  await expect(name).toHaveValue("Take the Ball Cleanly");
  await name.fill(title);
  await edit.locator("[data-session-edit-library-diagram]").click();
  const board = page.locator(".session-library-board-host .session-tacticalboard-modal");
  await expect(board.locator(".session-tactical-player").first()).toBeVisible();
  const cones = board.locator(".session-tactical-cone");
  await expect(cones).toHaveCount(2);
  await board.locator('[data-session-tactical-tool="cone"]').click();
  await board.locator("[data-session-tactical-canvas]").dblclick();
  await expect(cones).toHaveCount(3);
  await board.locator("[data-session-close-tacticalboard]").click();
  await edit.locator("[data-session-save-library-edit]").click();
  await expect(edit).toBeHidden();
  expect(await read(page, plannerKey)).toEqual(original);

  const reopened = await openFolder(page);
  await reopened.locator("[data-session-library-search]").fill("Low Catch");
  const result = reopened.locator("[data-session-library-drag-exercise]");
  await expect(result).toHaveCount(1);
  await expect(result).toContainText(title);
  await reopened.locator(`[data-session-use-exercise="${id}"]`).click();
  await expect(reopened).toBeHidden();
  await expect(page.locator(".session-builder-title-input")).toHaveValue(title);
  await expect(page.locator(".session-media-preview .session-tactical-cone")).toHaveCount(3);
  const saved = (await read(page, plannerKey)).sessions[date].blocks.find(block => block.id === "block");
  expect(saved).toMatchObject({ title, libraryExerciseId: id, minutes: 6, organization, principles });
  const records = await read(page, libraryKey);
  expect(records.map(item => item.id).sort()).toEqual(["unrelated", "staff-copy", ...folder.exerciseIds].sort());
  expect(records.find(item => item.id === "idp-training-gk-hands-to-line").title).toBe("Take the Ball Cleanly");
  expect((await read(page, foldersKey))[0]).toEqual(folder);
  expect(records.find(item => item.id === id)).toMatchObject({ title, tacticalFrames: saved.tacticalFrames });
});

test("Central reload replaces the empty folder list together with late exercise data", async ({ page }) => {
  const individual = individualTrainingSeed();
  const exercises = [...individual.exercises, { id: "training", title: "Team possession" }];
  const folder = { id: "team-training", name: "Team practices", exerciseIds: ["training"], visibility: "team" };
  await page.addInitScript(({ foldersKey, libraryKey, plannerKey }) => {
    const date = "2026-12-11";
    const block = { id: "kept", label: "Block 1", title: "Planned training" };
    localStorage.setItem(foldersKey, "[]");
    localStorage.setItem(libraryKey, "[]");
    localStorage.setItem(plannerKey, JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "session", date, title: "Training", selectedBlockId: block.id, blocks: [block] },
    } }));
  }, { foldersKey, libraryKey, plannerKey });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => document.body.dataset.appReady === "true");
  await page.evaluate(() => document.querySelector("[data-dashboard-news-dismiss], [data-dashboard-modal-close]")?.click());
  const open = page.locator("[data-session-open-library]").first();
  await open.click();
  const library = page.getByRole("dialog", { name: "Exercise Library", exact: true });
  await expect(library.getByRole("button", { name: "Team 0", exact: true })).toBeVisible();
  await library.getByRole("button", { name: "Close library" }).click();
  await expect(library).toBeHidden();
  await page.evaluate(({ foldersKey, libraryKey, exercises, folder }) => {
    localStorage.setItem(libraryKey, JSON.stringify(exercises));
    localStorage.setItem(foldersKey, JSON.stringify([folder]));
    window.dispatchEvent(new CustomEvent("footballscience:central-state-ready"));
  }, { foldersKey, libraryKey, exercises, folder });
  await open.click();
  await expect(library.getByRole("tab", { name: "Active 1", exact: true })).toBeVisible();
  await expect(library.getByRole("button", { name: "Team 1", exact: true })).toBeVisible({ timeout: 2000 });
  await library.locator('[data-session-library-folder="team-training"]').click();
  await expect(library.locator("[data-session-use-exercise]")).toHaveCount(1);
  await library.getByRole("button", { name: "All Exercises 1", exact: true }).click();
  await library.locator("[data-session-library-search]").fill("Low Catch");
  await expect(library.locator("[data-session-use-exercise]")).toHaveCount(0);
});
