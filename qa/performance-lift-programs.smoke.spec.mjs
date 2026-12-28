import { expect, test } from "@playwright/test";
import { today, button, openRoom, exercise } from "./helpers/performance-lift.mjs";
import { parseProgram } from "../src/modules/performance/performance-lift-program-data.mjs";

const base = { id: "squat", name: "Squat", sets: 3, reps: "8", load: "35 kg", rest: "60 s", note: "Individual cue", done: false };
function session(playerId, title, status = "published", done = false, day = today) {
  return { playerId, title, day, revision: 1, status, note: "Private note", exercises: [{ ...base, done },
    { ...base, name: "Step up", id: "step", done: true }] };
}

test("Lift board shows the Squad once per player with date controls only in the detail", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 830 });
  const roster = ["Dana Rivera", "Alex Morgan", "Charlie Brown", "Toni Reed", "Blair Ellis"].map((name, i) =>
    ({ id: "p" + i, name }));
  const positions = ["Goalkeeper", "Defender", "Defender", "Midfielder", "Forward"];
  await page.route("**/test-player-*.svg", route => route.fulfill({ contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="#e3ebf4"/><circle cx="24" cy="18" r="11" fill="#b6805f"/><circle cx="24" cy="48" r="18" fill="#1b4069"/></svg>' }));
  const entries = { "football-player-profiles-v1": { schemaVersion: 3, players: roster.map((player, i) =>
    ({ ...player, photoUrl: i === 2 ? "" : "/test-player-" + i + ".svg", position: positions[i], primaryRole: ["GK", "LB", "CB", "6", "ST"][i] })) } };
  const sessions = [session("p0", "Upper body"), session("p0", "Core", "draft", false, "2026-11-27"),
    session("p1", "Lower body", "published", true), session("p3", "Matchday primer", "draft"),
    session("p4", "Full body", "published", true)];
  const { room, lift, mock } = await openRoom(page, { board: true, entries, roster: [...roster].reverse(), sessions });
  await expect(room.getByLabel("Selected date")).toBeHidden();
  await expect(room.locator(".pr-dates")).toBeHidden();
  await expect(lift.locator(".pr-lift-columns span").nth(1)).toHaveText("Program");
  const rows = lift.locator("[data-lift-action=open]:visible");
  await expect(rows.locator(".pr-lift-person strong")).toHaveText(roster.map(p => p.name));
  await expect(rows.first().locator("img")).toHaveAttribute("src", "/test-player-0.svg");
  await expect(rows.first()).toContainText("1/2 completed");
  await expect(rows.first()).toContainText("2 sessions");
  await expect(rows.first()).not.toContainText("Wed");
  await expect(rows.nth(2)).toContainText("Add exercises");
  await expect(rows.nth(3)).toContainText("Draft");
  await expect(lift.getByRole("form")).toHaveCount(0);
  expect(mock.programReads).toEqual([]);
  await lift.screenshot({ path: testInfo.outputPath("board.png") });
  await lift.getByRole("searchbox").fill("body");
  await expect(rows).toHaveCount(3);
  await lift.getByLabel("Filter programs").selectOption("Complete");
  await expect(rows).toHaveCount(2);
  await rows.first().click();
  await expect(lift.getByRole("heading", { name: "Alex Morgan" })).toBeVisible();
  await expect(room.getByLabel("Selected date")).toBeVisible();
  await expect(button(lift, "Load program")).toHaveCount(0);
  await button(lift, /All players/).click();
  await expect(room.getByLabel("Selected date")).toBeHidden();
  await expect(rows).toHaveCount(2);
  await lift.getByRole("searchbox").fill("");
  await lift.getByLabel("Filter programs").selectOption("");
  for (const width of [1180, 800, 375]) {
    await page.setViewportSize({ width, height: 1050 });
    expect(await lift.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await lift.screenshot({ path: testInfo.outputPath("board-mobile.png") });
  await rows.nth(2).click();
  await expect(lift.getByLabel("Select player")).toHaveValue("p2");
  expect(mock.writes).toHaveLength(0);
});

test("Lift ignores another tab's date and opens the matching program across the week boundary", async ({ page }) => {
  const sessions = [
    session("one", "Last session", "published", true, "2026-11-24"),
    session("one", "Cancelled", "withdrawn"),
    session("one", "Power", "published", false, "2026-11-30"),
    session("one", "Core", "draft", false, "2026-12-01"),
  ];
  const { room, lift, mock } = await openRoom(page, { deepLink: false, sessions });
  const date = room.getByLabel("Selected date");
  await date.fill("2026-10-08");
  await button(room.getByRole("navigation", { name: "Performance Room" }), "Lift").click();
  const alex = button(lift, "Open program for Alex Example");
  await expect(alex).toContainText("Power");
  await expect(alex).toContainText("3 sessions");
  await expect(lift.getByLabel("Filter programs")).toContainText("Published (1)");
  await expect(button(lift, "Open program for Blair Example")).toContainText("Add exercises");
  await alex.click();
  await expect(date).toHaveValue("2026-11-30");
  await expect(button(lift, /Mon.*30 Nov.*Power/)).toHaveAttribute("aria-pressed", "true");
  await button(lift, /All players/).click();
  await expect(date).toBeHidden();
  await lift.getByRole("searchbox").fill("Core");
  await expect(alex).toContainText("Draft");
  await alex.click();
  await expect(date).toHaveValue("2026-12-01");
  await button(lift, /All players/).click();
  await expect(lift.getByRole("searchbox")).toHaveValue("Core");
  await lift.getByRole("searchbox").fill("");
  await lift.getByLabel("Filter programs").selectOption("Complete");
  await expect(alex).toContainText("Last session");
  await button(lift, "Create program").click();
  await expect(date).toBeHidden();
  await button(room.getByRole("navigation", { name: "Performance Room" }), "Overview").click();
  await expect(date).toBeVisible();
  expect(mock.writes).toEqual([]);
});

test("Lift never combines different rosters or starts editing a fallback player", async ({ page }) => {
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (path, options) => {
      const response = await fetch(path, options);
      if (!String(path).includes("view=lift&week=2026-11-30")) return response;
      const body = await response.json();
      return Response.json({ ...body, players: body.players.slice(1) });
    };
  });
  const { lift, mock } = await openRoom(page, { board: true });
  await expect(lift.getByRole("alert")).toContainText("Could not load Lift");
  await expect(lift.locator("[data-lift-action=open]")).toHaveCount(0);
  expect(mock.writes).toEqual([]);
});

test("Lift creates a reusable program, assigns an independent draft, loads and appends in place", async ({ page }, testInfo) => {
  const { lift, mock } = await openRoom(page, { board: true });
  const dialog = lift.getByRole("dialog");
  await button(lift, "Create program").click();
  await lift.getByLabel("Program name").fill("Power A");
  await button(lift, "Browse exercises").click();
  await dialog.getByRole("searchbox").fill("Step up");
  await button(dialog, /Step up/).click();
  await button(dialog, "Add exercise").click();
  await expect(lift.getByLabel("Exercise", { exact: true })).toHaveValue("Step up");
  await lift.getByLabel("Sets").fill("3");
  await lift.getByLabel("Reps").fill("6 / side");
  await lift.getByLabel("Load", { exact: true }).fill("20 kg");
  await button(lift, "YouTube").click();
  await lift.getByLabel("YouTube link").fill("https://youtu.be/QaSample_X1");
  await button(lift, "Add link").click();
  await lift.screenshot({ path: testInfo.outputPath("builder.png") });
  await button(lift, "Save program").click();
  await expect(lift.getByRole("status")).toContainText("saved to the program library");
  expect(mock.writes).toHaveLength(0);
  await page.reload({ waitUntil: "domcontentloaded" });
  await button(lift, "Program library").click();
  await button(dialog, /Power A/).click();
  await dialog.getByRole("combobox", { name: "Player", exact: true }).selectOption("two");
  await dialog.screenshot({ path: testInfo.outputPath("program-preview.png") });
  await button(dialog, "Prepare draft").click();
  await expect(lift.getByRole("status")).toContainText("unsaved draft");
  expect(mock.writes).toHaveLength(0);
  await expect(lift.getByRole("link", { name: /YouTube/ })).toBeVisible();
  await lift.getByLabel("Load", { exact: true }).fill("12 kg");
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("status")).toContainText("Draft saved");
  expect(mock.writes[0]).toMatchObject({ title: "Power A", playerId: "two", action: "draft", note: "",
    exercises: [{ load: "12 kg", name: "Step up", media: { kind: "youtube", id: "QaSample_X1" } }] });
  expect(mock.library[0].exercises[0].load).toBe("20 kg");
  expect(mock.writes[0].exercises[0].id).not.toBe(mock.library[0].exercises[0].id);
  await button(lift, "Load program").click();
  await button(dialog, /Power A/).click();
  await button(dialog, "Append exercises").click();
  await expect(lift.getByLabel("Load", { exact: true })).toHaveCount(2);
  await expect(lift.getByLabel("Load", { exact: true }).first()).toHaveValue("12 kg");
  await expect(lift.getByLabel("Load", { exact: true }).last()).toHaveValue("20 kg");
  expect(mock.writes).toHaveLength(1);
});

test("Previous Lift sessions can be reused without copying player notes, personal loads or completion", async ({ page }) => {
  const { lift, mock } = await openRoom(page, { sessions: [session("two", "Full body", "published", true, "2026-11-18")] });
  const dialog = lift.getByRole("dialog");
  await button(lift, "Load program").click();
  await button(dialog, "Player sessions").click();
  await button(dialog, /Previous/).click();
  await button(dialog, /Blair Example/).click();
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await button(dialog, "Use program").click();
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("status")).toContainText("Draft saved");
  expect(mock.writes[0]).toMatchObject({ playerId: "one", day: today, title: "Strength training", note: "" });
  for (const row of mock.writes[0].exercises) {
    expect(row).toMatchObject({ load: "", note: "", rest: "60 s" });
    expect(row).not.toHaveProperty("done");
  }
});

test("Staff CSV upload validates, previews and protects occupied dates on mobile", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 940 });
  const { lift, mock } = await openRoom(page, { board: true, sessions: [session("one", "Strength")] });
  const dialog = lift.getByRole("dialog");
  await button(lift, "Program library").click();
  await button(dialog, "Upload CSV").click();
  const upload = csv => dialog.locator("input[type=file]").setInputFiles({ name: "Speed.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await upload("Exercise,Sets,Reps\nJump,0,8");
  await expect(dialog.getByRole("alert")).toContainText("1–99");
  await upload('Exercise,Sets,Reps,Coaching cue\r\nJump,2,5,"Soft, controlled"\r\nStep up,3,6,');
  await expect(dialog.getByText("Soft, controlled")).toBeVisible();
  await dialog.getByRole("combobox", { name: "Player", exact: true }).selectOption("one");
  await button(dialog, "Prepare draft").click();
  await expect(dialog.getByRole("alert")).toContainText("already a session");
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.screenshot({ path: testInfo.outputPath("upload-mobile.png") });
  await button(dialog, "Edit as new program").click();
  await expect(lift.getByLabel("Program name")).toHaveValue("Speed");
  await expect(lift.getByLabel("Exercise", { exact: true })).toHaveCount(2);
  expect(mock.writes).toEqual([]);
  expect(mock.library).toEqual([]);
  await button(lift, "Save program").click();
  await expect(lift.getByRole("status")).toContainText("saved");
  expect(mock.library[0].exercises[0].note).toBe("Soft, controlled");
});

test("Lift CSV accepts standard separators and rejects out-of-scope fields or unsafe links", () => {
  expect(parseProgram("Exercise;Sets;Reps\nJump;2;5", "A.csv").exercises[0].sets).toBe(2);
  for (const text of ["Exercise,Sets,Reps,Player\nClean,1,3,Alex", "Exercise,Sets,Reps,YouTube\nRow,1,2,https://example.org/",
    "Exercise,Sets,Reps\n" + "Row,1,3\n".repeat(25), "[]"]) expect(() => parseProgram(text, "Test.csv")).toThrow();
});

test("Saved program media can be reviewed on another player without uploading the file twice", async ({ page }) => {
  const { lift, mock } = await openRoom(page, { board: true });
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP0b9j/HwAFjQKOmWlnwQAAAABJRU5ErkJggg==","base64");
  const requests = [];
  await page.route("https://qa.supabase.co/storage/**", route => {
    requests.push(route.request().method());
    return route.fulfill({ body: png, contentType: "image/png", headers: { "access-control-allow-origin": "*" } });
  });
  await button(lift, "Create program").click();
  await lift.getByLabel("Program name").fill("Jump technique");
  await exercise(lift, "Hop");
  await lift.locator("input[type=file]").setInputFiles({ name: "hop.png", mimeType: "image/png", buffer: png });
  await button(lift, "Save program").click();
  await expect(lift.getByRole("status")).toContainText("saved");
  await button(lift, "Open program for Blair Example").click();
  await button(lift, "Load program").click();
  await button(lift, /Jump technique/).click();
  await button(lift, "Use program").click();
  await button(lift, "View image").click();
  await expect(lift.locator("dialog img")).toHaveAttribute("alt", "Hop");
  await button(lift, "Close").click();
  await button(lift, "Save draft").click();
  await expect(lift.getByRole("status")).toContainText("Draft saved");
  expect(requests).toEqual(["PUT", "GET"]);
  expect(mock.media).toEqual([{ action: "program-upload", mime: "image/png", size: png.length },
    { action: "program-media", programId: mock.library[0].id, exerciseId: mock.library[0].exercises[0].id }]);
  expect(mock.writes[0].playerId).toBe("two");
  expect(mock.writes[0].exercises[0].media).toEqual(mock.library[0].exercises[0].media);
});

test("Cancel, duplicate names and a lost staff permission never silently apply a program", async ({ page }) => {
  const { lift, mock } = await openRoom(page, { board: true });
  mock.library.push({ id: "existing", title: "Lower body", exercises: [base] });
  await button(lift, "Create program").click();
  await lift.getByLabel("Program name").fill("Lower body");
  await exercise(lift, "Lunge");
  await button(lift, "Save program").click();
  await expect(lift.getByRole("alert")).toContainText("name is taken");
  await button(lift, "Load program").click();
  await button(lift, /Lower body/).click();
  await page.keyboard.press("Escape");
  await expect(lift.getByLabel("Exercise", { exact: true })).toHaveValue("Lunge");
  mock.denied = true;
  await button(lift, "Load program").click();
  await expect(lift.getByRole("alert")).toContainText("access is unavailable");
  await expect(lift.getByRole("dialog")).toHaveCount(0);
  expect(mock.writes).toEqual([]);
  expect(mock.library).toHaveLength(1);
});
