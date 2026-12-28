import { test, expect } from "@playwright/test";

async function setup(page, { occupied = false, canEdit = true, conflict = false } = {}) {
  const profile = { playerId: "p1", status: "active", playerName: "Test Player", position: "ST" };
  const detail = {
    profile, focuses: occupied ? [{ id: "other", title: "Occupying focus", status: "Active", focusLevel: "main" }] : [],
    goals: [], interventions: [], evidence: [{ id: "note", focusId: "f1", note: "Find space behind the fullback", evidenceType: "Coach Note" }],
  };
  const items = [
    { kind: "focus", id: "f1", title: "Dribble 1v1", focusLevel: "main", category: "Technical", description: "Drive diagonally and beat your opponent." },
    { kind: "goal", id: "g1", title: "10 attempts in a week", focusId: "f1", targetValue: 10, currentValue: 5, metricLabel: "1v1 attempts", category: "Technical" },
    { kind: "exercise", id: "e1", title: "Draw the defender and drive across", objective: "Go through the far gate", focusId: "f1" },
  ].map(item => ({ ...item, rowVersion: 3, archivedAt: "2026-12-24T13:00:00Z", createdAt: "2026-11-20T13:00:00Z", archivedBy: "c1" }));
  const events = items.map(({ id, title, kind, archivedAt }) => ({ id, title, kind, at: archivedAt, event: "archived", by: "c1" }));
  const writes = [];
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/__idp-archive", route => route.fulfill({ contentType: "text/html",
    body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body><main id="idpWorkspace"></main></body></html>',
  }));
  await page.route("**/api/idp**", route => {
    const req = route.request();
    const url = new URL(req.url());
    const action = url.searchParams.get("action");
    if (action === "dashboard") return route.fulfill({ json: { players: [{ profile }] } });
    if (action !== "archive") return route.fulfill({ json: detail });
    expect(url.searchParams.get("playerId")).toBe(profile.playerId);
    if (req.method() === "GET") return route.fulfill({ json: { ok: true, playerId: "p1", items, events, canReactivate: true, canDelete: true } });
    const body = req.postDataJSON();
    writes.push(body);
    if (conflict) return route.fulfill({ status: 409, json: { reason: "This item has changed. Refresh History and try again." } });
    const i = items.findIndex(item => item.id === body.id && item.rowVersion === body.rowVersion && item.kind === body.kind);
    expect(i).toBeGreaterThanOrEqual(0);
    const [item] = items.splice(i, 1);
    if (body.operation === "reactivate") {
      const collection = { focus: "focuses", goal: "goals", exercise: "interventions" }[item.kind];
      detail[collection].push({ ...item, status: item.kind === "focus" ? "Active" : "active", rowVersion: 4 });
      events.push({ ...item, event: "reactivated", at: "2026-12-26T16:00:00Z", by: "c1" });
    } else {
      events.splice(events.findIndex(entry => entry.id === item.id), 1);
    }
    return route.fulfill({ json: { ok: true, playerId: "p1", ...body } });
  });
  await page.goto("/__idp-archive");
  await page.evaluate(async editable => {
    const idp = await import("/src/modules/idp/index.mjs");
    const root = document.querySelector("#idpWorkspace");
    root.addEventListener("click", idp.handleClick);
    idp.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => editable,
      users: [{ id: "c1", name: "Test Coach", role: "coach" }], currentUser: { id: "c1", role: "coach" } });
  }, canEdit);
  const button = name => page.getByRole("button", { name, exact: true });
  await page.locator('[data-idp-player="p1"]').click();
  await button("History").click();
  await expect(page.getByText("Focus archived", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Archived/ }).click();
  const row = name => page.getByRole("article", { name, exact: true });
  return { button, row, writes, errors };
}

for (const width of [1470, 390]) {
  test("Staff can inspect and reactivate the same records without losing their history at " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 763 });
    const { button, row, writes, errors } = await setup(page);
    const focus = row("Dribble 1v1");
    await focus.getByText("View details").click();
    await expect(focus).toContainText("Find space behind the fullback");
    await expect(focus).toContainText("10 attempts in a week");
    await expect(button("Delete focus")).toHaveCount(1);
    const history = page.locator(".idp-river-panel");
    await history.screenshot({ path: testInfo.outputPath("history.png") });
    expect(await history.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await history.getByRole("button", { name: "Goals", exact: true }).click();
    await expect(focus).toHaveCount(0);
    await expect(button("Delete focus")).toHaveCount(0);
    await button("All").click();
    for (const [kind, id, title] of [["focus", "f1", "Dribble 1v1"], ["goal", "g1", "10 attempts in a week"], ["exercise", "e1", "Draw the defender and drive across"]]) {
      await row(title).getByRole("button", { name: "Reactivate" }).click();
      const dialog = page.getByRole("dialog", { name: "Reactivate " + kind + "?" });
      await expect(dialog).toContainText("Previously shared");
      await dialog.getByRole("button", { name: "Reactivate", exact: true }).click();
      await expect(page.getByText("Reactivated “" + title + "”.", { exact: true })).toBeVisible();
      expect(writes.at(-1)).toEqual({ kind, operation: "reactivate", rowVersion: 3, id });
    }
    await expect(page.getByText("No archived items.")).toBeVisible();
    await button("Timeline").click();
    await button("Focuses").click();
    await expect(page.getByText("Focus archived", { exact: true })).toBeVisible();
    await expect(page.getByText("Focus reactivated", { exact: true })).toBeVisible();
    await expect(page.getByText("Goal archived", { exact: true })).toHaveCount(0);
    await button("IDP").click();
    await expect(page.locator(".idp-focus-card")).toContainText("Dribble 1v1");
    await button("Player Board").click();
    await expect(page.locator('[data-idp-board-select="e1"]')).toHaveCount(1);
    expect(writes).toHaveLength(3);
    expect(errors).toEqual([]);
  });
}

test("A current focus is protected and only an archived focus can be deleted after confirmation", async ({ page }) => {
  const { row, button, writes } = await setup(page, { occupied: true });
  const focus = row("Dribble 1v1");
  await expect(focus.getByRole("button", { name: "Reactivate" })).toBeDisabled();
  await expect(focus).toContainText("Main focus is in use");
  await focus.getByText("View details").click();
  await button("Delete focus").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Dribble 1v1");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual([]);
  await focus.getByRole("button", { name: "Delete focus", exact: true }).click();
  await dialog.getByRole("button", { name: "Delete focus", exact: true }).click();
  await expect(page.getByText("Focus deleted.", { exact: true })).toBeVisible();
  await expect(focus).toHaveCount(0);
  await expect(page.locator(".idp-archive-row")).toHaveCount(2);
  expect(writes).toEqual([{ id: "f1", kind: "focus", rowVersion: 3, operation: "delete" }]);
});

test("Read-only coaches can inspect the archive without actions", async ({ page }) => {
  const { row, button, writes } = await setup(page, { canEdit: false });
  await row("Dribble 1v1").getByText("View details").click();
  await expect(button("Delete focus")).toHaveCount(0);
  await expect(button("Reactivate")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("An archive conflict refreshes the archive with no retry or false confirmation", async ({ page }) => {
  const { row, writes } = await setup(page, { conflict: true });
  await row("Dribble 1v1").getByRole("button", { name: "Reactivate" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reactivate", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("This item has changed");
  await expect(row("Dribble 1v1")).toBeVisible();
  expect(writes).toHaveLength(1);
});
