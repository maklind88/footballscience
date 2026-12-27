import { test, expect } from "@playwright/test";
import { teamLiftDays } from "../src/modules/performance/performance-lift-schedule.mjs";
import { weekDates } from "../src/modules/performance/performance-overview.mjs";

const today = "2026-11-25";
const players = [{ id: "one", name: "Alex Example" }, { id: "two", name: "Blair Example" }];
const button = (root, name) => root.getByRole("button", { name, exact: typeof name === "string" });

// Performance Room itself remains behind the verified owner preview gate.
async function openRoom(page, { role = "admin", deepLink = true, standalone = false, entries = {}, roster = players } = {}) {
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
  await page.route("**/api/app-state**", route => {
    const keys = (new URL(route.request().url()).searchParams.get("keys") || "").split(",");
    const present = keys.filter(key => key in entries);
    return route.fulfill({ json: {
      ok: true, entries: Object.fromEntries(present.map(key => [key, JSON.stringify(entries[key])])),
      metadata: Object.fromEntries(present.map(key => [key, { revision: 1 }])),
      absentKeys: keys.filter(key => !(key in entries)),
    } });
  });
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
      if (body.action === "upload" || body.action === "media") {
        (mock.media ||= []).push(body);
        const kind = body.mime?.split("/")[0] || "image";
        return route.fulfill({ json: { ok: true, kind, media: { kind, id: "fbdc4d2d-4af0-48c3-90ed-f950cebfd016" },
          url: "https://qa.supabase.co/storage/v1/object/" + body.action } });
      }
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
    return route.fulfill({ json: { ok: true, today, week, players: roster, sessions } });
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

test("Lift reads the club's compound labels and skips personal, inactive or unrelated calendar entries", () => {
  const date = today;
  const source = (title, change = {}, sessionType = "") => teamLiftDays([{
    date, sessionType, events: [{ date, id: "entry", type: "training", title, ...change }],
  }]).get(date);
  for (const title of ["Lift", "Training/IDP + Lift", "Lift + Training/IDP", "Lift + Training", "Training + Lift (Madrid)",
    "Training + Lift", "Training/Lift", "Lift (Home)", "Rehab/Lift", "training / LIFT"]) {
    expect(source(title)).toBe(title + " · Schedule");
  }
  for (const title of ["Optional Training/Lift/Recovery", "Recovery + Lift"]) {
    expect(source(title, { type: "recovery" })).toBe(title + " · Schedule");
  }
  for (const title of ["Lifted", "No lift", "Lift (cancelled)", "Training", "Gym", "Off", "Training / IDP"]) {
    expect(source(title)).toBeUndefined();
  }
  for (const change of [{ type: "meeting" }, { type: "match" }, { playerId: "one" }, { deletedAt: today },
    { status: "cancelled" }, { draft: true }, { private: true }, { teamId: "elsewhere" }, { date: "2026-11-26" }]) {
    expect(source("Lift", change, "Training + Lift")).toBeUndefined();
  }
  expect(source("Training", {}, "Training + Lift")).toBe("Training + Lift · Periodization");
  expect(source("Training", { cancelled: true }, "Training + Lift")).toBeUndefined();
});

for (const standalone of [false, true]) {
  test(`Lift dates separate the team calendar and individual exercises in ${standalone ? "standalone Lift" : "Performance Room"}`, async ({ page }, testInfo) => {
    const events = [
      ["2026-11-23", "Training/Lift"], ["2026-11-24", "Lifted"], [today, "Lift"],
      [today, "Training"], ["2026-11-26", "Training + Lift"], ["2026-11-27", "Training"],
      ["2026-11-29", "Training"], ["2026-11-30", "Lift"],
    ].map(([date, title], index) => ({ id: "fixture-" + index, type: "training", date, title }));
    const days = { "2026-11-27": { sessionType: "Training + Lift" }, "2026-11-28": { sessionType: "Training + Lift" } };
    const entries = { "football-schedule-v1": { events }, "football-periodization-v2": { days } };
    const { lift, mock, room } = await openRoom(page, { standalone, entries, role: standalone ? "performance" : "admin" });
    const week = lift.getByRole("group", { name: "Lift dates" });
    const markers = week.getByText("Lift", { exact: true });
    await expect(markers).toHaveCount(4);
    await expect(button(week, /Mon,? 23 Nov.*Training\/Lift · Schedule/)).toBeVisible();
    await expect(button(week, /Wed,? 25 Nov.*Lift · Schedule/)).toBeVisible();
    await expect(button(week, /Thu,? 26 Nov.*Training \+ Lift · Schedule/)).toBeVisible();
    await expect(button(week, /Fri,? 27 Nov.*Periodization/)).toBeVisible();
    await expect(lift.locator(".pr-lift-head, .pr-lift-roster h3, .pr-lift-coverage")).toHaveCount(0);
    await expect(button(lift, "Refresh Lift")).toHaveCount(0);
    await expect(button(lift, /Alex Example No plan/)).toBeVisible();
    await expect(button(lift, /Blair Example No plan/)).toBeVisible();
    expect(mock.writes).toHaveLength(0);

    await button(week, /Wed,? 25 Nov/).click();
    await expect(lift.getByLabel("Exercise", { exact: true })).toBeVisible();
    await expect(lift.getByLabel("Session title")).toHaveCount(0);
    await expect(lift.getByLabel("Note for player")).toHaveCount(0);
    await exercise(lift, "Step up");
    await button(lift, "Save draft").click();
    await expect(button(week, /Wed,? 25 Nov.*Lift · Schedule.*Draft/)).toBeVisible();
    await lift.locator(".pr-lift-plan").screenshot({ path: testInfo.outputPath("lift-calendar.png") });
    await button(lift, standalone ? /Alex Example/ : /Blair Example/).click();
    await expect(button(week, /Wed,? 25 Nov.*Lift · Schedule.*No individual session/)).toBeVisible();
    await expect(lift.getByLabel("Exercise", { exact: true })).toHaveValue("");

    await button(week, /Sun,? 29 Nov/).click();
    await expect(lift.locator(".pr-lift-source")).toHaveCount(0);
    await exercise(lift, "Calf raise");
    await button(lift, "Save draft").click();
    await expect(button(week, /Sun,? 29 Nov.*Draft/)).toBeVisible();
    await expect(markers).toHaveCount(4);
    expect(mock.writes.map(row => [row.day, row.playerId, row.action])).toEqual([
      [today, standalone ? "two" : "one", "draft"], ["2026-11-29", standalone ? "one" : "two", "draft"],
    ]);
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(markers.first()).toBeVisible();
    await expect.poll(() => room.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await week.screenshot({ path: testInfo.outputPath("lift-calendar-mobile.png") });
    await button(lift, "Copy session").click();
    await button(lift, "Create unsaved copy").click();
    await expect(button(week, /Mon,? 30 Nov.*Lift · Schedule/)).toBeVisible();
    await expect(markers).toHaveCount(1);
    await expect(lift.getByLabel("Exercise", { exact: true })).toHaveValue("Calf raise");
    expect(mock.writes).toHaveLength(2);
  });
}

for (const standalone of [false, true]) {
  test(`Lift follows Squad order and portraits in ${standalone ? "the Squad shortcut" : "Performance Room"}`, async ({ page }, testInfo) => {
    const roster = [{ id: "pending", name: "Avery Example" }, ...players,
      { id: "three", name: "Charlie Example" }, { id: "four", name: "Dana Example" }];
    const entries = { "football-player-profiles-v1": { schemaVersion: 3, players: [
      { ...roster[1], primaryRole: "ST", photoUrl: "/qa-missing.svg" },
      { ...roster[2], primaryRole: "CB", photoUrl: "/qa-centre.svg" },
      { ...roster[3], primaryRole: "LB" },
      { ...roster[4], primaryRole: "GK", photoUrl: "/qa-keeper.svg" },
      { id: "outside", name: roster[3].name, primaryRole: "GK", photoUrl: "/qa-outside.svg" },
    ] } };
    await page.route("**/qa-*.svg", route => route.request().url().endsWith("missing.svg")
      ? route.fulfill({ status: 404, body: "" })
      : route.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="58">
          <rect width="48" height="58" fill="#dae5f1"/><circle cx="24" cy="22" r="11" fill="#986b50"/>
          <circle cx="24" cy="56" r="21" fill="${route.request().url().endsWith("keeper.svg") ? "#167661" : "#225685"}"/></svg>` }));
    const { lift, mock } = await openRoom(page, { role: standalone ? "performance" : "admin", standalone, entries, roster });
    const rows = lift.locator("[data-lift-roster] button");
    const order = ["four", "three", "two", "one", "pending"];
    await expect(rows.locator("strong")).toHaveText(["Dana Example", "Charlie Example", "Blair Example", "Alex Example", "Avery Example"]);
    await expect(rows.nth(0).locator("img")).toHaveAttribute("src", "/qa-keeper.svg");
    await expect(rows.nth(1).locator(".pr-lift-avatar")).toHaveText("CE");
    await expect(rows.nth(2).locator("img")).toHaveAttribute("src", "/qa-centre.svg");
    await expect(rows.nth(3).locator(".pr-lift-avatar")).toHaveText("AE");
    await expect(rows.last().locator(".pr-lift-avatar")).toHaveText("AE");
    await expect(rows.locator('[src="/qa-outside.svg"]')).toHaveCount(0);
    await expect(rows.nth(standalone ? 2 : 0)).toHaveAttribute("aria-pressed", "true");
    await rows.nth(2).click();
    await exercise(lift, "Step up");
    await button(lift, "Save draft").click();
    await expect(lift.getByRole("status")).toContainText("Draft saved");
    expect(mock.writes[0].playerId).toBe("two");
    await expect(rows.nth(2)).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => rows.nth(2).locator("img").evaluate(img => img.naturalWidth)).toBe(48);
    await lift.screenshot({ path: testInfo.outputPath("lift-squad.png") });
    await button(lift, "Copy session").click();
    const ids = options => options.evaluateAll(nodes => nodes.map(option => option.value));
    expect(await ids(lift.locator("[data-lift-copy-player] option"))).toEqual(order);
    await page.setViewportSize({ width: 375, height: 812 });
    const select = lift.locator("[data-lift-player]");
    expect(await ids(select.locator("option"))).toEqual(order);
    await select.selectOption("four");
    await expect(lift.locator(".pr-lift-roster > .pr-lift-portrait img:visible")).toHaveAttribute("src", "/qa-keeper.svg");
    await expect(lift.getByRole("heading", { name: "Dana Example" })).toBeVisible();
    expect(await lift.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 375, height: 1080 });
    await lift.screenshot({ path: testInfo.outputPath("lift-squad-mobile.png") });
  });
}

test("Lift builds, saves, publishes and withdraws one session with ordered exercises", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1450, height: 1120 });
  const { mock, room, lift } = await openRoom(page, { deepLink: false });
  expect(mock.calls).toEqual([]);
  await button(room.getByRole("navigation", { name: "Performance Room" }), "Lift").click();
  await expect(button(lift, /Alex Example No plan/)).toBeVisible();
  expect(mock.calls).toEqual(["2026-11-23"]);
  await button(lift, "Save draft").click();
  expect(mock.writes).toHaveLength(0);
  await exercise(lift, "Squat");
  await lift.getByLabel("Load").fill("Test load");
  await lift.getByLabel("Rest").fill("60 s");
  await lift.getByLabel("Coaching cue").fill("Sample cue");
  await button(lift, "+ Add exercise").click();
  await exercise(lift.getByRole("group", { name: "Exercise 2" }), "Jump");
  await button(lift, "Move exercise 2 up").click();
  await button(lift, "+ Add exercise").click();
  await button(lift, "Remove exercise 3").click();
  await expect(lift.locator(".pr-lift-order")).toHaveCount(0);
  await room.screenshot({ path: testInfo.outputPath("lift-staff.png") });
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("status")).toContainText("Draft saved");
  expect(mock.writes[0]).toMatchObject({ day: today, revision: 0, playerId: "one", action: "draft",
    title: "Strength training", note: "", exercises: [
      { name: "Jump" }, { name: "Squat", sets: 3, reps: "8", load: "Test load", rest: "60 s", note: "Sample cue" },
    ] });
  expect(mock.writes[0].exercises.every(row => !("done" in row))).toBe(true);
  await expect(button(lift, /Alex Example 1 draft/)).toBeVisible();
  await button(lift, "Publish to FS Player").click();
  await expect(lift.getByRole("status")).toContainText("Published to FS Player for Alex Example");
  await expect(lift.getByRole("heading", { name: "Strength training" })).toBeVisible();
  expect(mock.writes[1]).toMatchObject({ action: "publish", revision: 1, playerId: "one" });
  await expect(button(lift, "Save draft")).toHaveCount(0);
  page.once("dialog", dialog => dialog.accept());
  await button(lift, "Withdraw from FS Player").click();
  await expect(lift.getByRole("group", { name: "Exercise 1" }).getByLabel("Exercise", { exact: true })).toHaveValue("Jump");
  expect(mock.writes[2]).toEqual({ action: "withdraw", revision: 2, playerId: "one", day: today });
});

test("Lift keeps player progress read-only, protects occupied days and copies across weeks without publishing", async ({ page }, testInfo) => {
  const { lift, mock, room } = await openRoom(page);
  await exercise(lift, "Jump");
  await button(lift, "Publish to FS Player").click();
  await expect(lift.getByText("0 of 1 exercises complete")).toBeVisible();
  mock.sessions[0].exercises[0].done = true;
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(lift.getByText("1 of 1 exercises complete")).toBeVisible();
  await expect(lift.getByText("✓ Done")).toBeVisible();
  await expect(lift.getByRole("checkbox")).toHaveCount(0);
  await expect(lift.getByRole("form", { name: "Lift session" })).toHaveCount(0);
  await button(lift, "Copy session").click();
  await lift.getByLabel("Copy to date").fill(today);
  await button(lift, "Create unsaved copy").click();
  await expect(lift.getByRole("alert")).toContainText("already has a session");
  await lift.getByLabel("Copy to player").selectOption("two");
  await lift.getByLabel("Copy to date").fill("2026-11-30");
  await button(lift, "Create unsaved copy").click();
  await expect(lift.getByRole("status")).toContainText("unsaved draft");
  await expect(room.getByLabel("Selected date")).toHaveValue("2026-11-30");
  await expect(lift.getByLabel("Exercise", { exact: true })).toHaveValue("Jump");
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

test("Lift retains existing session text when editing and keeps it out of a new player's copy", async ({ page }) => {
  const { lift, mock } = await openRoom(page);
  await expect(lift.getByLabel("Exercise", { exact: true })).toBeVisible();
  mock.sessions.push({ playerId: "one", day: today, revision: 1, status: "draft",
    title: "Original strength", note: "Only for Alex", exercises: [
      { id: "aab6cf25-2051-420b-9201-d50b0872afde", name: "Jump", sets: 3, reps: "8", load: "", rest: "",
        note: "Land softly", done: false },
    ] });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(lift.getByLabel("Coaching cue")).toHaveValue("Land softly");
  await expect(lift.locator(".pr-lift-session")).toHaveCount(0);
  await lift.getByLabel("Reps").fill("6");
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("status")).toContainText("Draft saved");
  expect(mock.writes[0]).toMatchObject({ title: "Original strength", note: "Only for Alex" });
  await button(lift, "Copy session").click();
  await lift.getByLabel("Copy to player").selectOption("two");
  await button(lift, "Create unsaved copy").click();
  await expect(lift.getByLabel("Exercise", { exact: true })).toBeFocused();
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("status")).toContainText("Draft saved");
  expect(mock.writes[1]).toMatchObject({ playerId: "two", title: "Strength training", note: "",
    exercises: [{ name: "Jump", reps: "6", note: "Land softly" }] });
});

test("Lift preserves unsaved edits on conflict and disallows past writes", async ({ page }) => {
  const { lift, mock } = await openRoom(page);
  await button(lift, /Tue,? 24 Nov/).click();
  await expect(lift.getByRole("form", { name: "Lift session" })).toHaveCount(0);
  await button(lift, /Wed,? 25 Nov/).click();
  await exercise(lift, "Jump");
  mock.conflict = true;
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("alert")).toContainText("Refresh before trying again.");
  await expect(button(lift, "Refresh Lift")).toBeVisible();
  page.once("dialog", dialog => dialog.dismiss());
  await button(lift, /Blair Example/).click();
  await expect(lift.getByLabel("Exercise", { exact: true })).toHaveValue("Jump");
  expect(mock.writes).toHaveLength(1);
  page.once("dialog", dialog => dialog.accept());
  await button(lift, "Refresh Lift").click();
  await expect(lift.getByLabel("Exercise", { exact: true })).toHaveValue("");
  await expect(button(lift, "Refresh Lift")).toHaveCount(0);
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

test("Lift attaches media to the right exercise, previews, saves, reorders and copies it", async ({ page }, testInfo) => {
  const { mock, lift } = await openRoom(page);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP0b9j/HwAFjQKOmWlnwQAAAABJRU5ErkJggg==","base64");
  const requests = [];
  await page.route("https://qa.supabase.co/storage/**", route => {
    const req = route.request();
    requests.push(req.method());
    expect(req.headers().authorization).toBeUndefined();
    if (req.method() === "PUT") expect(req.postDataBuffer()).toEqual(png);
    return route.fulfill({ body: png, contentType: "image/png", headers: { "access-control-allow-origin": "*" } });
  });
  await exercise(lift, "Squat");
  await button(lift, "YouTube").click();
  await lift.getByLabel("YouTube link").fill("https://youtube.com.example.org/watch?v=QaSample_X1");
  await button(lift, "Add link").click();
  await expect(lift.getByRole("alert")).toContainText("Paste");
  await lift.getByLabel("YouTube link").fill("https://youtu.be/QaSample_X1?si=tracking");
  await lift.getByLabel("YouTube link").press("Enter");
  await expect(lift.getByRole("link", { name: /YouTube/ })).toHaveAttribute("href", "https://www.youtube.com/watch?v=QaSample_X1");
  await button(lift, "+ Add exercise").click();
  const row = lift.getByRole("group", { name: "Exercise 2" });
  await exercise(row, "Jump");
  const file = row.locator("input[type=file]");
  await file.setInputFiles({ name: "bad.svg", mimeType: "image/svg+xml", buffer: png });
  await expect(row.getByRole("alert")).toContainText("8 MB");
  await file.setInputFiles({ name: "demo.png", mimeType: "image/png", buffer: png });
  await button(row, "View image").click();
  await expect(lift.getByRole("dialog").locator("img")).toHaveAttribute("alt", "Jump");
  await button(lift, "Close").click();
  await button(lift, "Move exercise 2 up").click();
  expect(requests).toEqual([]);
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("status")).toContainText("Draft saved");
  expect(requests).toEqual(["PUT"]);
  expect(mock.writes[0].exercises).toMatchObject([{ name: "Jump", media: { kind: "image" } },
    { name: "Squat", media: { kind: "youtube", id: "QaSample_X1" } }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(button(lift, "View image")).toBeVisible();
  expect(await lift.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await lift.screenshot({ path: testInfo.outputPath("lift-media-mobile.png") });
  await page.setViewportSize({ width: 1470, height: 942 });
  await lift.screenshot({ path: testInfo.outputPath("lift-media-staff.png") });
  await button(lift, "Publish to FS Player").click();
  await expect(lift.getByRole("status")).toContainText("Published");
  await button(lift, "View image").click();
  await expect(lift.locator("dialog img")).toBeVisible();
  await button(lift, "Close").click();
  expect(requests).toEqual(["PUT", "GET"]);
  expect(mock.media[1]).toMatchObject({ action: "media", day: today, playerId: "one", revision: 2,
    exerciseId: mock.writes[0].exercises[0].id });
  await button(lift, "Copy session").click();
  await lift.locator('[data-lift-action="copy"]').click();
  await expect(lift.getByRole("status")).toContainText("Copied");
  await expect(button(lift, "View image")).toBeVisible();
  await expect(lift.getByRole("link", { name: /YouTube/ })).toBeVisible();
  await button(lift, "Remove media").first().click();
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("status")).toContainText("Draft saved");
  expect(mock.writes.at(-1).exercises[0].media).toBeUndefined();
  expect(mock.writes.at(-1).exercises[1].media.kind).toBe("youtube");
});

test("A failed video upload keeps the Lift editor and never publishes a partial session", async ({ page }) => {
  const { mock, lift } = await openRoom(page);
  let fail = true;
  await page.route("https://qa.supabase.co/storage/**", route => route.fulfill({
    status: fail ? 503 : 200, headers: { "access-control-allow-origin": "*" },
  }));
  await exercise(lift, "Jump");
  await lift.locator("input[type=file]").setInputFiles({ name: "demo.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(32) });
  await button(lift, "Publish to FS Player").click();
  await expect(lift.getByRole("alert")).toContainText("Upload failed");
  expect(mock.writes).toEqual([]);
  await expect(lift.getByLabel("Exercise", { exact: true })).toHaveValue("Jump");
  fail = false;
  await button(lift, "Publish to FS Player").click();
  await expect(lift.getByRole("status")).toContainText("Published to FS Player");
  await expect(button(lift, "View video")).toBeVisible();
  expect(mock.writes[0].exercises[0].media.kind).toBe("video");
});
