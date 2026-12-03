import { expect, test } from "@playwright/test";
import transport from "../api/_lib/session-state-transport.js";
import access from "../api/_lib/session-warm-up-access.js";
import { applyLibraryChange } from "../src/modules/exercise-library/library-save-protocol.mjs";
import { applySessionDateChange, sameSessionValue, sessionDateValue } from "../src/modules/session-planner/session-save-protocol.mjs";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test("Performance uses the scoped Warm Up journal and leaves the coaches' session and library records intact", async ({ page }) => {
  const date = "2026-12-01";
  const sessionKey = "football-session-planner-v3";
  const libraryKey = "football-session-exercise-library-v1";
  const normalBlock = { id: "press", label: "Block 1", title: "Pressing", minutes: 20, objective: "Existing team plan" };
  const regularExercise = { id: "press-template", title: "Pressing", minutes: 20 };
  const goalkeeperPlan = {
    blocks: [{
      id: "gk-hands", title: "Hands and set", minutes: 12, objective: "Set early before the shot",
      setup: "Three quick sets", equipment: "Balls",
    }],
    joinBlockId: normalBlock.id,
  };
  const server = {
    revision: { [sessionKey]: 1, [libraryKey]: 1 },
    sessions: { selectedDate: date, sessions: { [date]: { id: "training-qa", date, title: "Training", blocks: [normalBlock], goalkeeperPlan } } },
    library: JSON.stringify([regularExercise]),
  };
  await page.clock.setFixedTime(new Date(date + "T16:00:00Z"));
  const fixture = await installSetPiecesCentralFixture(page);
  fixture.actor.id = "qa-performance";
  fixture.actor.app_metadata.role = "performance";

  await page.route("**/api/app-state**", async (route) => {
    const request = route.request();
    const metadata = (key) => ({ revision: server.revision[key], organizationId: "set-pieces-org" });
    if (request.method() === "GET") {
      const entries = { [sessionKey]: JSON.stringify(server.sessions), [libraryKey]: server.library };
      const keys = new URL(request.url()).searchParams.get("keys")?.split(",") || Object.keys(entries);
      return route.fulfill({ json: {
        ok: true, canManageSessionWarmUp: true,
        entries: Object.fromEntries(keys.filter((key) => key in entries).map((key) => [key, entries[key]])),
        metadata: Object.fromEntries(keys.filter((key) => key in entries).map((key) => [key, metadata(key)])),
        absentKeys: keys.filter((key) => !(key in entries)),
      } });
    }
    const body = request.postDataJSON();
    if (body.key === sessionKey && body.sessionChange) {
      const change = JSON.parse(await transport.decodeSessionStateValue(sessionKey, body.sessionChange));
      const operation = access.validateWarmUpTransition(change.before, change.after, change.date, sameSessionValue);
      const current = sessionDateValue(server.sessions, change.date);
      const result = applySessionDateChange(server.sessions, change);
      if (!operation || !result.ok || !access.matchesAuthoritativeWarmUp(current, operation, change.date) ||
        !access.validateWarmUpTransition(current, result.next, change.date, sameSessionValue, true)) {
        return route.fulfill({ status: 403, json: { ok: false, reason: "Scoped Warm Up permission rejected this change." } });
      }
      server.sessions = result.state;
      server.revision[sessionKey]++;
      return route.fulfill({ json: { ok: true, metadata: metadata(sessionKey),
        sessionChange: JSON.stringify({ id: change.id, date: change.date, value: sessionDateValue(server.sessions, change.date) }),
      } });
    }
    if (body.key === libraryKey && access.validateWarmUpTemplateAdd(body.libraryChange, fixture.actor.id)) {
      const change = body.libraryChange;
      const result = applyLibraryChange(server.library, change);
      expect(result.ok).toBe(true);
      server.library = result.value;
      server.revision[libraryKey]++;
      return route.fulfill({ json: { ok: true, value: server.library, metadata: metadata(libraryKey), libraryChange: { id: change.id } } });
    }
    return route.fulfill({ status: 403, json: { ok: false, reason: "This role can write only Warm Ups and Warm Up templates." } });
  });

  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.canManageSessionWarmUp?.());
  await page.evaluate(() => document.querySelector("#dashboardModalRoot [data-dashboard-modal-close]")?.click());
  const root = page.locator("#sessionPlannerWorkspace");
  const overview = root.locator(".session-blocks-card");
  await expect(overview.getByRole("button", { name: "Review local saves" })).toBeVisible();
  await expect(root.locator("[data-session-save-exercise]")).toHaveCount(0);
  await root.getByRole("button", { name: "Add exercise" }).click();
  const menu = root.getByRole("menu");
  await expect(menu.getByRole("group", { name: "Warm Up", exact: true }).getByRole("button")).toHaveCount(2);
  await expect(menu.getByRole("group", { name: "Exercises", exact: true })).toHaveCount(0);
  await menu.locator("[data-session-add-warm-up]").click();
  await expect.poll(() => server.sessions.sessions[date].blocks.length).toBe(2);
  const form = root.locator(".session-warm-up-builder");
  const name = form.locator(".session-builder-identity").getByRole("textbox", { name: "Name", exact: true });
  await expect(name).toHaveValue("New Warm Up");
  await name.fill("Speed prep");
  await form.getByPlaceholder("Add the focus for this exercise.").fill("Progressive accelerations");
  await form.getByRole("textbox", { name: "Measure & Material", exact: true }).fill("Six cones");
  await form.getByRole("textbox", { name: "Objective", exact: true }).fill("Accelerate from a stable posture");
  await form.locator('[data-session-multiselect-toggle="phase"]').click();
  await form.locator('[data-session-multiselect-option="phase"][data-session-multiselect-value="In Possession"]').click();
  await expect(form.locator('[data-session-multiselect-toggle="phase"]')).toContainText("In Possession");
  await form.locator('[data-session-multiselect-toggle="subPhase"]').click();
  await form.locator('[data-session-multiselect-option="subPhase"][data-session-multiselect-value="Build Up"]').click();
  await expect(form.locator('[data-session-multiselect-toggle="subPhase"]')).toContainText("Build Up");
  await form.getByText("Post Session Notes", { exact: true }).click();
  await form.getByRole("textbox", { name: "Coach reflection", exact: true }).fill("Allow more rest.");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => server.sessions.sessions[date].blocks[0]).toMatchObject({
    title: "Speed prep", focus: "Progressive accelerations", material: "Six cones",
    objective: "Accelerate from a stable posture", phase: "In Possession", subPhase: "Build Up",
    postSessionNotes: "Allow more rest.",
  });
  await form.getByRole("button", { name: "Save as template" }).click();
  await expect.poll(() => JSON.parse(server.library)).toMatchObject([
    regularExercise, {
      exerciseKind: "warm-up", title: "Speed prep", material: "Six cones",
      objective: "Accelerate from a stable posture", phase: "In Possession", subPhase: "Build Up",
    },
  ]);
  expect(JSON.parse(server.library)[1]).not.toHaveProperty("postSessionNotes");
  expect(server.sessions.sessions[date].blocks[1]).toEqual(normalBlock);
  await root.getByRole("button", { name: /Block 1 Pressing/ }).click();
  await expect(root.locator("[data-session-save-exercise]")).toHaveCount(0);
  await expect(root.locator('[data-session-delete-block="press"]')).toHaveCount(0);
  await expect(root.locator("[data-session-team-gk-count]")).toHaveCount(0);
  expect(server.sessions.sessions[date].goalkeeperPlan).toEqual(goalkeeperPlan);
  const sessionRevision = server.revision[sessionKey];
  await root.locator('[data-session-training-mode="gk"]').click();
  await expect(root.locator('[data-session-gk-block="gk-hands"]')).toContainText("Hands and set");
  await expect(root.locator(".session-gk-exercise-details dt")).toHaveText(["Minutes", "Objective", "Set-up", "Equipment"]);
  await expect(root.locator(".session-gk-exercise-details")).toContainText("Set early before the shot");
  await expect(root.locator("[data-session-gk-add]:enabled, [data-session-gk-join]:enabled, [data-session-gk-field]:enabled")).toHaveCount(0);
  expect(server.revision[sessionKey]).toBe(sessionRevision);
});
