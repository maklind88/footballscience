import { test, expect } from "@playwright/test";

const meeting = { date: "2027-01-03", meetingType: "technical" };
const note = "Kickoff invitation for staff";
const shell = page => page.locator("[data-presentation-mode-shell]");
const dialog = page => page.getByRole("dialog", { name: "Presentation access" });
const alert = page => page.locator(".dashboard-meeting-loading [role=alert]");

async function openMeeting(page, userId, { stale = false, offline = false, denied = false, legacyGuest = false } = {}) {
  const owner = userId === "owner";
  const deck = { infoSlides: [{ id: "note", title: "Technical notes", body: note, layout: "text" }] };
  const server = { deck, revision: 3, restricted: !owner, viewerIds: owner ? [] : ["coach"],
    editorIds: owner ? [] : ["staff"], writes: [], conflict: false, denied };
  const people = [{ id: "coach", name: "Alex North", role: "coach" }, { id: "staff", name: "Robin Öst", role: "analyst" }];
  const store = value => ({ meetingDecks: { technical: { [meeting.date]: value } } });
  function access() {
    if (!server.restricted) return { mode: "open", version: "" };
    const version = "grant-" + server.revision;
    const mode = owner ? "owner" : server.editorIds.includes(userId) ? "editor" :
      server.viewerIds.includes(userId) ? "viewer" : "blocked";
    return mode === "blocked" ? { mode, version } : { mode, version, userId };
  }

  function projection() {
    if (!server.restricted) return deck;
    const grant = access();
    return ["owner", "editor"].includes(grant.mode) ? { ...deck, access: grant } : { access: grant };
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
      if (server.denied) return reply({ store: {} });
      return reply({ store: store(projection()) });
    }
    const target = { date: query.get("date"), meetingType: query.get("meetingType") };
    if (query.get("presentationGate") === "1") {
      if (server.denied) return reply({}, 403);
      if (legacyGuest) return reply({ mode: "open", readOnly: true, userId, version: "" });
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
      server.editorIds = data.editorIds;
    }
    return reply({ restricted: server.restricted, ownerId: userId, viewerIds: server.viewerIds,
      editorIds: server.omitEditors ? [] : server.editorIds, people });
  });
  await page.goto("/access-harness");
  const cache = stale ? deck : projection();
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
  }, { userId, meeting, initial: store(cache), revision: stale ? server.revision - 1 : server.revision });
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
  await expect(panel).toContainText("Only active staff on this team can view and edit this presentation.");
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
    { ...meeting, restricted: true, revision: 3, viewerIds: [], editorIds: [] },
    { ...meeting, restricted: true, revision: 4, viewerIds: ["staff"], editorIds: [] },
    { ...meeting, restricted: false, revision: 5, viewerIds: [], editorIds: [] },
  ]);
});

test("the owner can mix editors and viewers, reopen and downgrade without removing a person", async ({ page }) => {
  const server = await openMeeting(page, "owner");
  await manage(page);
  const panel = dialog(page);
  const save = panel.getByRole("button", { name: "Save changes" });
  const robin = panel.getByRole("combobox", { name: "Access for Robin Öst" });
  const alex = panel.getByRole("combobox", { name: "Access for Alex North" });
  await panel.getByRole("radio", { name: "Selected staff" }).check();
  await panel.getByRole("checkbox", { name: "Robin Öst" }).check();
  await expect(robin).toHaveValue("viewer");
  await robin.selectOption("editor");
  await panel.getByRole("searchbox").fill("alex");
  await panel.getByRole("checkbox", { name: "Alex North" }).check();
  await expect(alex).toHaveValue("viewer");
  await expect(panel.locator("[data-count]")).toHaveText("1 viewer · 1 editor");
  await save.click();
  await panel.getByRole("button", { name: "Done" }).click();
  expect(server.writes).toEqual([{ ...meeting, restricted: true, revision: 3, viewerIds: ["coach"], editorIds: ["staff"] }]);
  await manage(page);
  await expect(robin).toHaveValue("editor");
  await expect(alex).toHaveValue("viewer");
  await robin.selectOption("viewer");
  await save.click();
  await expect(panel.getByRole("status")).toHaveText("Access saved");
  expect(server.editorIds).toEqual([]);
  expect([...server.viewerIds].sort()).toEqual(["coach", "staff"]);
  await alex.selectOption("editor");
  await panel.getByRole("checkbox", { name: "Alex North" }).uncheck();
  await panel.getByRole("checkbox", { name: "Alex North" }).check();
  await expect(alex).toHaveValue("viewer");
  await expect(save).toBeDisabled();
});

test("an incomplete editor receipt cannot display a false save confirmation", async ({ page }) => {
  const server = await openMeeting(page, "owner");
  await manage(page);
  const panel = dialog(page);
  await panel.getByRole("radio", { name: "Selected staff" }).check();
  await panel.getByRole("checkbox", { name: "Robin Öst" }).check();
  await panel.getByRole("combobox", { name: "Access for Robin Öst" }).selectOption("editor");
  server.omitEditors = true;
  await panel.getByRole("button", { name: "Save changes" }).click();
  await expect(panel.getByRole("alert")).toContainText("not confirmed");
  await expect(panel.getByRole("status")).not.toContainText("saved");
});

async function editNotes(page) {
  await page.locator('[data-presentation-slide-tab][data-slide-key="note"]').click();
  const input = page.locator(".presentation-info-body");
  await expect(input).toBeEditable();
  return input;
}

test("an invited editor can change content and reopen it but cannot manage access", async ({ page }) => {
  await openMeeting(page, "staff", { stale: true });
  const input = await editNotes(page);
  await expect(page.locator("[data-presentation-access]")).toHaveCount(0);
  const changed = "Notes updated by the invited editor";
  await input.fill(changed);
  await input.blur();
  const current = await page.evaluate(() => window.accessHarness.controller.getDeckForDate());
  expect(current.access).toEqual({ mode: "editor", userId: "staff", version: "grant-3" });
  expect(current.infoSlides[0].body).toBe(changed);
  await page.evaluate(() => {
    const { controller, meeting } = window.accessHarness;
    controller.open(meeting.date, meeting.meetingType);
  });
  await expect(await editNotes(page)).toHaveValue(changed);
});

test("an editor can apply transitions while losing access dismisses a pending batch", async ({ page }) => {
  const server = await openMeeting(page, "staff");
  await page.locator("[data-slide-jump]").click();
  const transition = page.locator("[data-batch-transition]");
  const batch = page.locator(".presentation-batch-transition");
  await transition.click();
  await batch.locator('[data-transition-effect="wipe"]').click();
  await batch.locator("[data-apply-transition]").click();
  await expect(batch).toHaveCount(0);
  const saved = await page.evaluate(() => window.accessHarness.controller.getDeckForDate());
  expect(saved.access).toEqual({ mode: "editor", userId: "staff", version: "grant-3" });
  expect(Object.keys(saved.slideTransitions).sort()).toEqual(["cover", "note", "overview"]);
  await transition.click();
  await batch.locator('[data-transition-effect="zoom"]').click();
  server.editorIds = [];
  server.viewerIds.push("staff");
  server.revision++;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(alert(page)).toContainText("Access changed");
  await expect(batch).toHaveCount(0);
  await expect(transition).toHaveCount(0);
});

test("downgrading a typing editor closes the editor and preserves the text only as a scoped draft", async ({ page }) => {
  const server = await openMeeting(page, "staff");
  const draft = "Still typing when access changes";
  await (await editNotes(page)).fill(draft);
  server.editorIds = [];
  server.viewerIds.push("staff");
  server.revision++;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(alert(page)).toContainText("Access changed");
  await expect(shell(page)).not.toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(draft);
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).not.toContain(note);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("football-presentation-text-drafts-v1")).entries))
    .toContainEqual(expect.objectContaining({ scope: "staff", value: draft, field: "info.body" }));
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.evaluate(() => {
    const { controller, meeting } = window.accessHarness;
    controller.open(meeting.date, meeting.meetingType);
  });
  await expect(shell(page)).toHaveClass(/is-presenting/);
  await page.keyboard.press("ArrowRight");
  await expect(shell(page)).toContainText(note);
  await expect(shell(page)).not.toContainText(draft);
  await expect(shell(page).locator("[contenteditable=true], textarea:not([readonly]), [data-presentation-access]")).toHaveCount(0);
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

test("a denied nonmember cannot open a cached presentation, even with a legacy guest response", async ({ page }) => {
  await openMeeting(page, "other", { stale: true, legacyGuest: true });
  await expect(alert(page)).toContainText("Could not verify");
  await expect(shell(page)).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(note);
});

test("staff-only access rejects an old local copy on open and requests a fresh projection", async ({ page }) => {
  await openMeeting(page, "other", { stale: true, denied: true });
  await expect(alert(page)).toContainText("do not have access");
  await expect(shell(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).not.toContain(note);
});

test("even an admin loses a default meeting on staff removal, retaining unsaved text as a draft", async ({ page }) => {
  const server = await openMeeting(page, "owner");
  const draft = "Admin writing before membership removal";
  await (await editNotes(page)).fill(draft);
  server.denied = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(alert(page)).toContainText("Access changed");
  await expect(shell(page)).not.toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).not.toContain(note);
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).toContain(draft);
  expect(server.writes).toEqual([]);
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
