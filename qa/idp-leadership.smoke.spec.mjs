import { expect, test } from "@playwright/test";

async function board(page, { allowed = true, role = "performance" } = {}) {
  const updates = [];
  const thread = { id: "feedback-1", leadership: true, createdAt: "2026-12-10T15:00:00Z", message: "We recovered possession.", replies: [],
    context: { kind: "goal", goalId: "goal-1", title: "Support the team", available: true } };
  const goal = { id: "goal-1", title: "Support the team", rowVersion: 2, publishedRevision: 1,
    shared: true, latestReflection: { id: thread.id, hasCoachReply: false } };
  const players = [
    { profile: { playerName: "Example One", playerId: "p1" }, leadershipGoals: [goal] },
    { profile: { playerName: "Example Two", playerId: "p2" }, leadershipGoals: [] },
    { profile: { playerName: "Inactive Three", playerId: "p3", status: "none" }, leadershipGoals: [] },
  ];
  await page.route("**/__idp-leader-test", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"><main id="idpWorkspace"></main>',
  }));
  await page.route("**/api/idp**", route => {
    const req = route.request();
    const action = new URL(req.url()).searchParams.get("action");
    if (req.method() === "POST") updates.push({ action, data: req.postDataJSON() });
    if (action === "dashboard") return route.fulfill({ json: { players, canManageLeadership: allowed,
      leadershipCoach: { name: "Example Coach", role: "Head of Leadership" } } });
    if (action === "leadership-goal") {
      const body = req.postDataJSON();
      const updated = { ...body, shared: body.share, latestReflection: null, id: "goal-2", publishedRevision: body.share ? 1 : 0, rowVersion: body.id ? 2 : 1 };
      players[1].leadershipGoals = [updated];
      return route.fulfill({ json: { ok: true, goal: updated, shared: updated.shared } });
    }
    if (action === "player-feedback") return route.fulfill({ json: { feedback: [
      { ...thread, id: "other", message: "Unrelated note", context: { ...thread.context, goalId: "other" } },
      { ...thread, id: "regular", leadership: false, message: "Regular goal" },
      { ...thread, id: "feedback-2", message: "Earlier example" }, thread,
    ] } });
    if (action === "player-feedback-reply") {
      thread.replies.push({ ...req.postDataJSON(), author: "coach", createdAt: "2026-12-10T15:10:00Z" });
      goal.latestReflection.hasCoachReply = true;
      return route.fulfill({ json: { entry: thread } });
    }
    if (action === "player-feedback-status") goal.latestReflection.staffSeenAt = "2026-12-10T15:05:00Z";
    return route.fulfill({ json: { hasUnread: false } });
  });
  await page.goto("/__idp-leader-test");
  await page.evaluate(async role => {
    const module = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    root.addEventListener("click", module.handleClick);
    root.addEventListener("input", module.handleInput);
    module.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => role === "coach",
      teamName: "North Carolina Courage", currentUser: { role, id: "staff-1" } });
  }, role);
  await expect(page.getByText("Example One", { exact: true }).first()).toBeVisible();
  return updates;
}

test("performance access alone does not enable Leadership", async ({ page }) => {
  await board(page, { allowed: false });
  await expect(page.locator("[data-idp-overview-mode]")).toHaveCount(0);
  await expect(page.locator("[data-idp-leadership-action]")).toHaveCount(0);
});

for (const role of ["performance", "coach"]) {
  test(`Leadership assignments and replies with authorized ${role} access`, async ({ page }) => {
    await page.setViewportSize({ width: role === "coach" ? 1400 : 390, height: 850 });
    const updates = await board(page, { role });
    if (role === "coach") await page.locator('[data-idp-overview-mode="leadership"]').click();
    const first = page.locator('[data-idp-leader-player="p1"]');
    const second = page.locator('[data-idp-leader-player="p2"]');
    await expect(first).toContainText("New reflection");
    await expect(page.locator('[data-idp-leader-player="p3"] button')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await second.getByText("Assign focus").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Leadership focus").fill("Celebrate a recovery");
    await dialog.getByLabel("Action for the player").fill("Recognize a teammate.");
    await dialog.getByLabel("Reflection question").fill("How did they react?");
    await dialog.getByText("Save draft").click();
    await expect(second).toContainText("Not shared");
    await second.getByText("Review & share").click();
    await expect(dialog.getByLabel("Reflection question")).toHaveValue("How did they react?");
    await dialog.getByText("Share with player").click();
    await expect(second).toContainText("Awaiting reflection");
    expect(updates.map(u => u.action)).toEqual(["leadership-goal", "leadership-goal"]);
    const draft = { playerId: "p2", title: "Celebrate a recovery", description: "Recognize a teammate.",
      reflectionPrompt: "How did they react?", share: false };
    expect(updates[0].data).toEqual(draft);
    expect(updates[1].data).toEqual({ ...draft, id: "goal-2", share: true, rowVersion: 1, publishedRevision: 0 });
    await first.getByText("Reply", { exact: true }).click();
    await expect(dialog).toContainText("We recovered possession.");
    await expect(dialog).not.toContainText("Unrelated note");
    await expect(dialog).not.toContainText("Regular goal");
    await expect(dialog).toContainText("Earlier example");
    const latest = dialog.getByRole("article").first();
    await expect(latest).toContainText("We recovered possession.");
    const receipts = () => updates.filter(update => update.action === "player-feedback-status").map(update => update.data);
    await expect.poll(() => receipts().flatMap(receipt => receipt.seenIds)).toContain("feedback-1");
    expect(receipts().every(receipt => receipt.cardVisible && receipt.seenIds.every(id => ["feedback-1", "feedback-2"].includes(id)))).toBeTruthy();
    await latest.getByLabel("Reply to player").fill("That helped the team.");
    await latest.getByText("Send reply").click();
    await expect(dialog).toContainText("Reply sent");
    expect(updates.find(update => update.action === "player-feedback-reply")?.data).toMatchObject({ parentId: "feedback-1" });
    await dialog.getByLabel("Close").click();
    await expect(first).toContainText("Replied");
  });
}
