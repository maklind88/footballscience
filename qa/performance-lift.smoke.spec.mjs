import { test, expect } from "@playwright/test";
import { weekDates } from "../src/modules/performance/performance-overview.mjs";

const today = "2026-11-25";
const players = [{ id: "one", name: "Alex Example" }, { id: "two", name: "Blair Example" }];
const button = (root, name) => root.getByRole("button", { name, exact: typeof name === "string" });

// Performance Room itself remains behind the verified owner preview gate.
async function openRoom(page, { role = "admin", deepLink = true, standalone = false } = {}) {
  const mock = { calls: [], writes: [], sessions: [], otherPerformanceRequests: [] };
  const user = {
    id: "qa-lift-user", email: "qa-lift@footballscience.test",
    user_metadata: { firstName: "QA", lastName: "Lift", username: "qa.lift" },
    app_metadata: { role, status: "active", teamId: "team-north-carolina-courage" },
  };
  await page.clock.setFixedTime(new Date(today + "T15:00:00Z"));
  await page.addInitScript(() => { window.__footballScienceQaForceCentralState = true; });
  await page.route("**/npm/@supabase/supabase-js@2/**", route => route.fulfill({ contentType: "text/javascript", body: `
    const session = ${JSON.stringify({ access_token: "qa-lift-token", user })};
    window.supabase = { createClient: () => ({ auth: {
      getSession: async () => ({ data: { session }, error: null }),
      refreshSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    } }) };` }));
  await page.route("**/api/client-config", route => route.fulfill({ json: {
    ok: true, url: "https://qa.supabase.co", anonKey: "qa-public-key", hasServiceRoleKey: true,
  } }));
  await page.route("**/api/admin-users**", route => route.fulfill({ json: {
    ok: true, user, users: [user], canPreviewWorkspaces: role === "admin",
  } }));
  await page.route("**/api/presence**", route => route.fulfill({ json: { ok: true, entries: [] } }));
  await page.route("**/api/app-state**", route => route.fulfill({ json: {
    ok: true, entries: {}, metadata: {}, absentKeys: (new URL(route.request().url()).searchParams.get("keys") || "").split(","),
  } }));
  await page.route("**/api/performance-load-plan**", route => {
    const request = route.request();
    const params = new URL(request.url()).searchParams;
    const week = params.get("week");
    if (params.get("view") !== "lift") {
      mock.otherPerformanceRequests.push(request.url());
      return route.fulfill({ json: { ok: true, week, canEdit: false, records: [], activities: [], players, wellness: [] } });
    }
    expect(request.headers().authorization).toBe("Bearer qa-lift-token");
    mock.calls.push(week);
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      mock.writes.push(body);
      const { playerId, day, revision, action } = body;
      const previous = mock.sessions.find(item => item.playerId === playerId && item.day === day);
      if (mock.conflict || revision !== (previous?.revision ?? 0)) {
        return route.fulfill({ status: 409, json: { ok: false, reason: "Refresh before trying again." } });
      }
      const { title, note, exercises } = action === "withdraw" ? previous : body;
      mock.sessions = mock.sessions.filter(item => item !== previous);
      mock.sessions.push({
        title, day, note, playerId, revision: revision + 1, status: { draft: "draft", publish: "published", withdraw: "withdrawn" }[action],
        exercises: exercises.map(row => ({ done: false, ...row })),
      });
    }
    const sessions = mock.sessions.filter(item => weekDates(item.day)[0] === week);
    return route.fulfill({ json: { ok: true, today, week, players, sessions } });
  });
  const url = standalone ? "/?workspace=lift&performancePlayer=two&performanceDate=2026-11-26"
    : "/?workspace=performance-room" + (deepLink ? "&performancePlan=lift" : "");
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const room = page.locator("#performanceWorkspace");
  const lift = room.locator(".pr-lift");
  if (role === "coach") await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  else if (standalone) await expect(lift).toBeVisible();
  else await expect(room.getByRole("heading", { name: "Performance Room" })).toBeVisible();
  return { mock, room, lift };
}

async function exercise(root, name) {
  await root.getByLabel("Exercise", { exact: true }).fill(name);
  await root.getByLabel("Sets").fill("3");
  await root.getByLabel("Reps").fill("8");
}

test("Lift builds, saves, publishes and withdraws one session with ordered exercises", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1450, height: 1120 });
  const { mock, room, lift } = await openRoom(page, { deepLink: false });
  expect(mock.calls).toEqual([]);
  await button(room.getByRole("navigation", { name: "Performance Room" }), "Lift").click();
  await expect(lift.getByText("2 unplanned")).toBeVisible();
  expect(mock.calls).toEqual(["2026-11-23"]);
  await button(lift, "Save draft").click();
  expect(mock.writes).toHaveLength(0);
  await lift.getByLabel("Session title").fill("Test <A>");
  await lift.getByLabel("Note for player").fill("QA only");
  await exercise(lift, "Squat");
  await lift.getByLabel("Load").fill("Test load");
  await lift.getByLabel("Rest").fill("60 s");
  await lift.getByLabel("Coaching cue").fill("Sample cue");
  await button(lift, "+ Add exercise").click();
  await exercise(lift.getByRole("group", { name: "Exercise 2" }), "Jump");
  await button(lift, "Move exercise 2 up").click();
  await button(lift, "+ Add exercise").click();
  await button(lift, "Remove exercise 3").click();
  await room.screenshot({ path: testInfo.outputPath("lift-staff.png") });
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("status")).toContainText("Draft saved");
  expect(mock.writes[0]).toMatchObject({ day: today, revision: 0, playerId: "one", action: "draft",
    title: "Test <A>", note: "QA only", exercises: [
      { name: "Jump" }, { name: "Squat", sets: 3, reps: "8", load: "Test load", rest: "60 s", note: "Sample cue" },
    ] });
  expect(mock.writes[0].exercises.every(row => !("done" in row))).toBe(true);
  await expect(lift.getByText("1 draft only")).toBeVisible();
  await button(lift, "Publish to FS Player").click();
  await expect(lift.getByRole("status")).toContainText("Published to FS Player for Alex Example");
  await expect(lift.getByText("Test <A>", { exact: true })).toBeVisible();
  expect(mock.writes[1]).toMatchObject({ action: "publish", revision: 1, playerId: "one" });
  await expect(button(lift, "Save draft")).toHaveCount(0);
  page.once("dialog", dialog => dialog.accept());
  await button(lift, "Withdraw from FS Player").click();
  await expect(lift.getByLabel("Session title")).toHaveValue("Test <A>");
  expect(mock.writes[2]).toEqual({ action: "withdraw", revision: 2, playerId: "one", day: today });
});

test("Lift keeps player progress read-only, protects occupied days and copies across weeks without publishing", async ({ page }, testInfo) => {
  const { lift, mock, room } = await openRoom(page);
  await lift.getByLabel("Session title").fill("Test session");
  await exercise(lift, "Jump");
  await button(lift, "Publish to FS Player").click();
  await expect(lift.getByText("0 of 1 exercises complete")).toBeVisible();
  mock.sessions[0].exercises[0].done = true;
  await button(lift, "Refresh Lift").click();
  await expect(lift.getByText("1 of 1 exercises complete")).toBeVisible();
  await expect(lift.getByText("✓ Done")).toBeVisible();
  await expect(lift.getByRole("checkbox")).toHaveCount(0);
  await expect(lift.getByLabel("Session title")).toHaveCount(0);
  await button(lift, "Copy session").click();
  await lift.getByLabel("Copy to date").fill(today);
  await button(lift, "Create unsaved copy").click();
  await expect(lift.getByRole("alert")).toContainText("already has a session");
  await lift.getByLabel("Copy to player").selectOption("two");
  await lift.getByLabel("Copy to date").fill("2026-11-30");
  await button(lift, "Create unsaved copy").click();
  await expect(lift.getByRole("status")).toContainText("unsaved draft");
  await expect(room.getByLabel("Selected date")).toHaveValue("2026-11-30");
  await expect(lift.getByLabel("Session title")).toHaveValue("Test session");
  expect(mock.writes).toHaveLength(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(lift.getByLabel("Select player")).toHaveValue("two");
  await expect.poll(() => room.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await room.screenshot({ path: testInfo.outputPath("lift-staff-mobile.png") });
  await button(lift, "Save draft").scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("lift-staff-mobile-editor.png") });
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("status")).toContainText("Draft saved");
  expect(mock.writes[1]).toMatchObject({ day: "2026-11-30", playerId: "two", revision: 0, action: "draft" });
  expect(mock.writes[1].exercises[0].id).not.toEqual(mock.writes[0].exercises[0].id);
  expect(mock.writes[1].exercises[0]).not.toHaveProperty("done");
});

test("Lift preserves unsaved edits on conflict and disallows past writes", async ({ page }) => {
  const { lift, mock } = await openRoom(page);
  await button(lift, /Tue,? 24 Nov/).click();
  await expect(lift.getByLabel("Session title")).toHaveCount(0);
  await button(lift, /Wed,? 25 Nov/).click();
  await lift.getByLabel("Session title").fill("Test session");
  await exercise(lift, "Jump");
  mock.conflict = true;
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("alert")).toContainText("Refresh before trying again.");
  page.once("dialog", dialog => dialog.dismiss());
  await button(lift, /Blair Example/).click();
  await expect(lift.getByLabel("Session title")).toHaveValue("Test session");
  expect(mock.writes).toHaveLength(1);
});

test("Performance staff outside the owner preview can plan in standalone Lift only", async ({ page }) => {
  const { room, lift, mock } = await openRoom(page, { role: "performance", standalone: true });
  const date = room.locator("input[data-lift-date]");
  await expect(lift.getByRole("heading", { name: "Blair Example" })).toBeVisible();
  await expect(date).toHaveValue("2026-11-26");
  await expect(room.locator(".pr-navigation, .pr-coach-toggle, .pr-overview, .pr-plan-workbench, [data-pr-register]")).toHaveCount(0);
  await button(lift, /Fri,? 27 Nov/).click();
  await expect(date).toHaveValue("2026-11-27");
  await date.fill("2026-12-01");
  await expect(button(lift, /Tue,? 1 Dec/)).toHaveAttribute("aria-pressed", "true");
  await lift.getByLabel("Session title").fill("Standalone session");
  await exercise(lift, "Test exercise");
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("status")).toContainText("Draft saved");
  expect(mock.writes).toEqual([expect.objectContaining({ playerId: "two", day: "2026-12-01", action: "draft" })]);
  expect(mock.calls).toContain("2026-11-23");
  expect(mock.calls.at(-1)).toEqual("2026-11-30");
  expect(mock.otherPerformanceRequests).toEqual([]);
});

for (const standalone of [false, true]) {
  test(`Coach cannot open or fetch Lift through ${standalone ? "standalone Lift" : "Performance Room"}`, async ({ page }) => {
    const { room, mock, lift } = await openRoom(page, { role: "coach", standalone });
    await expect(button(room, "Lift")).toHaveCount(0);
    await expect(lift).toHaveCount(0);
    expect(mock.calls).toEqual([]);
  });
}
