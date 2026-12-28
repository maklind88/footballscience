import { test, expect } from "@playwright/test";

const meeting = { date: "2027-01-03", meetingType: "technical" };
const note = "Kickoff invitation for staff";
const shell = page => page.locator("[data-presentation-mode-shell]");
const dialog = page => page.getByRole("dialog", { name: "Presentation access" });
const alert = page => page.locator(".dashboard-meeting-loading [role=alert]");

async function openMeeting(page, userId, { stale = false, offline = false } = {}) {
  const owner = userId === "owner";
  const deck = { infoSlides: [{ id: "note", title: "Technical notes", body: note, layout: "text" }] };
  const server = { deck, revision: 3, restricted: !owner, viewerIds: owner ? [] : ["coach"], writes: [], conflict: false };
  const people = [{ id: "coach", name: "Alex North", role: "coach" }, { id: "staff", name: "Robin Öst", role: "analyst" }];
  const store = value => ({ meetingDecks: { technical: { [meeting.date]: value } } });
  function access() {
    if (!server.restricted) return { mode: "open", version: "" };
    const version = "grant-" + server.revision;
    if (!owner && !server.viewerIds.includes(userId)) return { mode: "blocked", version };
    return { mode: owner ? "owner" : "viewer", version, userId };
  }

  await page.route("**/access-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"></head><body></body></html>',
  }));
  await page.route("**/api/app-state?*", route => {
    if (offline) return route.abort("internetdisconnected");
    const req = route.request();
    const query = new URL(req.url()).searchParams;
    const reply = (data, status = 200) => route.fulfill({ status, json: { ok: status === 200, revision: server.revision, ...data } });
    if (req.headers().authorization !== "Bearer test-" + userId) return reply({}, 401);
    if (query.has("keys")) {
      const projection = owner ? { ...deck, ...(server.restricted && { access: access() }) } : { access: access() };
      return reply({ store: store(projection) });
    }
    const target = { date: query.get("date"), meetingType: query.get("meetingType") };
    if (query.get("presentationGate") === "1") {
      const grant = target.date === meeting.date && target.meetingType === meeting.meetingType
        ? access() : { mode: "open", version: "" };
      return reply({ ...grant, userId, ...(grant.mode === "viewer" && { deck: { ...deck, access: grant } }) });
    }
    if (!owner || query.get("presentationAccess") !== "team-1") return reply({}, 403);
    if (req.method() === "POST") {
      const data = req.postDataJSON();
      if (server.conflict || data.revision !== server.revision) return reply({}, 409);
      server.writes.push({ ...target, ...data });
      server.revision++;
      server.restricted = data.restricted;
      server.viewerIds = data.viewerIds;
    }
    return reply({ restricted: server.restricted, ownerId: userId, viewerIds: server.viewerIds, people });
  });
  await page.goto("/access-harness");
  const cache = owner || stale ? deck : { access: access() };
  await page.evaluate(async ({ userId, meeting, initial, revision }) => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey: key } =
      await import("/src/modules/presentation-mode/index.mjs");
    const user = { id: userId, role: userId === "owner" ? "admin" : "coach", teamId: "team-1" };
    const token = "test-" + user.id;
    localStorage.setItem(key, JSON.stringify(initial));
    const bridge = {
      getStatus: () => ({ metadata: { [key]: { revision } } }),
      getReadScope: () => user.id,
      async hydrate() {
        const response = await fetch("/api/app-state?keys=" + key, { headers: { Authorization: "Bearer " + token } });
        const result = await response.json();
        revision = result.revision;
        localStorage.setItem(key, JSON.stringify(result.store));
      },
    };
    const controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => meeting.date, getDraftScope: () => user.id,
      getSessionForDate: () => ({ blocks: [] }),
      readJson: (name, fallback) => JSON.parse(localStorage.getItem(name)) ?? fallback,
      writeJson: (name, value) => localStorage.setItem(name, JSON.stringify(value)),
      accessServices: {
        getUser: () => user, canManage: () => user.role === "admin", getTeamId: () => user.teamId,
        getToken: async () => token, bridge: () => bridge, pending: () => false, flush: async () => {},
      },
    });
    controller.bindInteractions();
    window.accessHarness = { controller, meeting };
    controller.open(meeting.date, meeting.meetingType);
  }, { userId, meeting, initial: store(cache), revision: server.revision });
  return server;
}

async function manage(page) {
  await page.locator("[data-presentation-slide-actions-menu] > summary").click();
  await page.locator("[data-presentation-access]").click();
  await expect(dialog(page).getByRole("radio", { name: "Only me" })).toBeVisible();
}

test("the owner can lock one meeting, choose staff and restore default access", async ({ page }) => {
  const server = await openMeeting(page, "owner");
  await manage(page);
  const panel = dialog(page);
  const save = panel.getByRole("button", { name: "Save changes" });
  await expect(panel.getByRole("radio", { name: "Default access" })).toBeChecked();
  await panel.getByRole("radio", { name: "Only me" }).check();
  await save.click();
  await expect(panel.getByRole("status")).toHaveText("Access saved");
  await panel.getByRole("button", { name: "Done" }).click();
  await manage(page);
  await expect(panel.getByRole("radio", { name: "Only me" })).toBeChecked();
  await panel.getByRole("radio", { name: "Selected staff" }).check();
  await expect(save).toBeDisabled();
  const search = panel.getByRole("searchbox");
  await search.fill("ost");
  await panel.getByRole("checkbox", { name: "Robin Öst" }).check();
  await search.fill("Alex");
  await expect(panel.getByRole("checkbox", { name: "Alex North" })).not.toBeChecked();
  await save.click();
  await expect(panel.getByRole("status")).toHaveText("Access saved");
  await expect(panel.getByRole("checkbox", { name: "Robin Öst" })).toBeChecked();
  await panel.getByRole("radio", { name: "Default access" }).check();
  await save.click();
  await expect(panel.getByRole("status")).toHaveText("Access saved");
  expect(server.writes).toEqual([
    { ...meeting, restricted: true, revision: 3, viewerIds: [] },
    { ...meeting, restricted: true, revision: 4, viewerIds: ["staff"] },
    { ...meeting, restricted: false, revision: 5, viewerIds: [] },
  ]);
});

test("undo after locking restores content without changing access", async ({ page }) => {
  const server = await openMeeting(page, "owner");
  await expect(shell(page)).toBeVisible();
  await page.evaluate(() => {
    const { controller, meeting } = window.accessHarness;
    controller.writeDeckForDate(meeting.date, deck => ({ ...deck, overviewHidden: true }));
    controller.render();
  });
  server.deck.overviewHidden = true;
  await manage(page);
  await dialog(page).getByRole("radio", { name: "Only me" }).check();
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await dialog(page).getByRole("button", { name: "Done" }).click();
  await expect(shell(page).getByRole("img", { name: "Restricted" })).toBeVisible();
  expect(await page.evaluate(() => window.accessHarness.controller.getDeckForDate().overviewHidden)).toBe(true);
  await page.keyboard.press("Control+z");
  const deck = await page.evaluate(() => window.accessHarness.controller.getDeckForDate());
  expect(deck.access).toEqual({ mode: "owner", userId: "owner", version: "grant-4" });
  expect(deck.infoSlides[0]).toMatchObject({ title: "Technical notes", body: note });
  expect(deck.overviewHidden).toBeFalsy();
  await page.keyboard.press("Control+Shift+z");
  expect(await page.evaluate(() => window.accessHarness.controller.getDeckForDate())).toMatchObject({
    access: deck.access, overviewHidden: true,
  });
});

test("a rejected grant never reports success and Escape cancels the dialog only", async ({ page }) => {
  const server = await openMeeting(page, "owner");
  server.conflict = true;
  await manage(page);
  const panel = dialog(page);
  await panel.getByRole("radio", { name: "Only me" }).check();
  await panel.getByRole("button", { name: "Save changes" }).click();
  await expect(panel.getByRole("alert")).toContainText("changed");
  await expect(panel.getByRole("status")).not.toContainText("saved");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(shell(page)).toBeVisible();
  expect(server.writes).toEqual([]);
});

async function viewNotes(page) {
  await expect(shell(page)).toHaveClass(/is-presenting/);
  await page.keyboard.press("ArrowRight");
  await expect(shell(page)).toContainText(note);
  await expect(shell(page).locator("[contenteditable=true], textarea:not([readonly]), [data-presentation-access], [data-presentation-add-text-box]")).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(note);
}

test("selected staff can present without editing or caching the private slides and Escape closes", async ({ page }) => {
  await openMeeting(page, "coach");
  await viewNotes(page);
  await page.keyboard.press("Escape");
  await expect(shell(page)).not.toBeVisible();
  await expect(page.locator("body")).not.toContainText(note);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(note);
});

test("when access cannot be verified, an old cached deck stays closed", async ({ page }) => {
  await openMeeting(page, "coach", { stale: true, offline: true });
  await expect(alert(page)).toContainText("Could not verify presentation access");
  await expect(shell(page)).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(note);
});

test("an open viewer is dismissed when their access is withdrawn", async ({ page }) => {
  const server = await openMeeting(page, "coach");
  await viewNotes(page);
  server.viewerIds = [];
  server.revision++;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(alert(page)).toContainText("Access changed");
  await expect(shell(page)).not.toBeVisible();
  await expect(page.locator("body")).not.toContainText(note);
});

test("a blocked user cannot reopen an old cached copy and can still open a different meeting", async ({ page }) => {
  await openMeeting(page, "other", { stale: true });
  await expect(alert(page)).toContainText("private");
  await expect(shell(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.evaluate(() => {
    const { controller, meeting } = window.accessHarness;
    controller.open(meeting.date, "team");
  });
  await expect(shell(page)).toBeVisible();
  await expect(page.locator("[data-presentation-access]")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(note);
  await page.evaluate(() => window.accessHarness.controller.open("2027-01-04", "technical"));
  await expect(shell(page)).toContainText("Monday, 4 January 2027");
  await expect(page.locator("body")).not.toContainText(note);
});
