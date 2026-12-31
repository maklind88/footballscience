import { expect, test } from "@playwright/test";

async function board(page, { allowed = true, role = "performance", failOnce = false, failRead = false } = {}) {
  const updates = [];
  const thread = { id: "feedback-1", leadership: true, createdAt: "2026-12-10T15:00:00Z", message: "We recovered possession.", replies: [],
    context: { kind: "goal", goalId: "goal-1", title: "Support the team", available: true } };
  const followUp = { ...thread, id: "feedback-2", message: "Earlier example", createdAt: "2026-12-09T16:00:00Z", staffSeenAt: "2026-12-09T18:00:00Z",
    replies: [
      { id: "r1", author: "coach", authorName: "Grant Barge", message: "What changed?", createdAt: "2026-12-09T17:00:00Z" },
      { id: "r2", author: "player", message: "We were more compact.", createdAt: "2026-12-09T17:30:00Z" },
    ] };
  const goal = { id: "goal-1", title: "Support the team", rowVersion: 2, publishedRevision: 1,
    description: "Recognize a teammate’s recovery run.", reflectionPrompt: "How did the team respond?",
    shared: true, latestReflection: { id: thread.id, hasCoachReply: false },
    nextReflection: { id: followUp.id, hasCoachReply: false, staffSeenAt: followUp.staffSeenAt }, needsReplyCount: 2 };
  const main = { ...goal, id: "main", title: "Lead the warm-up", reflectionPrompt: null,
    latestReflection: null, nextReflection: null, needsReplyCount: 0, isMain: true };
  const players = [
    { profile: { playerName: "Example One", playerId: "p1" }, leadershipGoals: [main, goal] },
    { profile: { playerName: "Example Two", playerId: "p2" }, leadershipGoals: [] },
    { profile: { playerName: "Inactive Three", playerId: "p3", status: "none" }, leadershipGoals: [] },
  ];
  await page.route("**/__idp-leader-test", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"><main id="idpWorkspace"></main>',
  }));
  await page.route("**/api/idp**", route => {
    const req = route.request();
    const params = new URL(req.url()).searchParams;
    const action = params.get("action");
    if (req.method() === "POST") updates.push({ action, data: req.postDataJSON(), playerId: params.get("playerId") });
    if (action === "dashboard") return route.fulfill({ json: { players, canManageLeadership: allowed,
      leadershipCoach: { name: "Grant Barge", role: "Senior Director of Leadership" } } });
    if (action === "leadership-goal") {
      const body = req.postDataJSON();
      if (body.operation === "finish") {
        goal.completed = true;
        goal.rowVersion++;
        return route.fulfill({ json: { ok: true, goal, shared: true, completed: true } });
      }
      const updated = { ...body, shared: body.share, latestReflection: null, id: "goal-2", publishedRevision: body.share ? 1 : 0, rowVersion: (body.rowVersion || 0) + 1 };
      players[1].leadershipGoals = [updated];
      return route.fulfill({ json: { ok: true, goal: updated, shared: updated.shared } });
    }
    if (action === "player-feedback") {
      expect(params.get("playerId")).toBe("p1");
      expect(params.get("goalId")).toBe("goal-1");
      if (failRead) {
        failRead = false;
        return route.fulfill({ status: 503, json: { reason: "Unavailable" } });
      }
      return route.fulfill({ json: { feedback: [
        { ...thread, id: "other", message: "Unrelated note", context: { ...thread.context, goalId: "other" } },
        { ...thread, id: "regular", leadership: false, message: "Regular goal" },
        followUp, thread,
      ] } });
    }
    if (action === "player-feedback-reply") {
      if (failOnce) {
        failOnce = false;
        return route.fulfill({ status: 503, json: { reason: "Please retry" } });
      }
      const entry = req.postDataJSON().parentId === followUp.id ? followUp : thread;
      entry.replies.push({ ...req.postDataJSON(), author: "coach", createdAt: "2026-12-10T15:10:00Z" });
      if (entry === thread) goal.latestReflection.hasCoachReply = true;
      goal.needsReplyCount--;
      goal.nextReflection = goal.needsReplyCount ? { ...goal.latestReflection } : null;
      return route.fulfill({ json: { entry } });
    }
    if (action === "player-feedback-status") thread.staffSeenAt = goal.latestReflection.staffSeenAt = "2026-12-10T15:05:00Z";
    return route.fulfill({ json: { hasUnread: false } });
  });
  await page.goto("/__idp-leader-test");
  await page.evaluate(async role => {
    const module = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    root.addEventListener("click", module.handleClick);
    root.addEventListener("input", module.handleInput);
    root.addEventListener("change", module.handleChange);
    root.addEventListener("submit", module.handleSubmit);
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
    const toggle = page.locator('[data-idp-leadership-action="toggle"]');
    const needs = page.locator('[data-idp-leadership-action="needs"]');
    const search = page.locator("[data-idp-search]");
    await expect(first).toHaveCount(1);
    await expect(first).toContainText("2 replies needed");
    await expect(needs).toHaveText("Needs reply · 1");
    await expect(page.locator('[data-idp-leader-player="p3"] button')).toHaveCount(0);
    await expect(page.getByText(/Senior Director of Leadership/)).toBeVisible();
    await search.fill("warm-up");
    await expect(first).toBeVisible();
    await expect(second).toHaveCount(0);
    await search.fill("");
    await toggle.nth(1).click();
    await second.getByLabel("Challenge templates").selectOption({ label: "Lead the warm-up" });
    await expect(second.getByLabel("Focus", { exact: true })).toHaveValue("Lead the warm-up");
    await second.getByLabel("Focus", { exact: true }).fill("Celebrate a recovery");
    await second.getByLabel("Action", { exact: true }).fill("Recognize a teammate.");
    await second.getByLabel("Reflection question").fill("How did they react?");
    await toggle.nth(1).click();
    await toggle.nth(1).click();
    await expect(second.getByLabel("Reflection question")).toHaveValue("How did they react?");
    await second.getByText("Save draft").click();
    await expect(second.locator(".idp-leader-status")).toHaveText("Draft");
    await second.getByText("Share challenge").click();
    await expect(second).toContainText("Awaiting player");
    expect(updates.map(u => u.action)).toEqual(["leadership-goal", "leadership-goal"]);
    const draft = { playerId: "p2", title: "Celebrate a recovery", description: "Recognize a teammate.",
      reflectionPrompt: "How did they react?", share: false };
    expect(updates[0].data).toEqual(draft);
    expect(updates[1].data).toEqual({ ...draft, id: "goal-2", share: true, rowVersion: 1, publishedRevision: 0 });
    await second.getByRole("button", { name: "Edit", exact: true }).click();
    await second.getByLabel("Action", { exact: true }).fill("Recognize the keeper.");
    await second.getByText("Update challenge").click();
    await expect(second.locator(".idp-leader-task")).toContainText("Recognize the keeper.");
    await needs.click();
    await expect(second).toHaveCount(0);
    await expect(first.getByRole("article")).toContainText("We were more compact.");
    await expect(first.getByRole("article")).toContainText("Grant Barge");
    await expect(first).not.toContainText("Unrelated note");
    await expect(first).not.toContainText("Regular goal");
    await expect(first).toContainText("Earlier example");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const receipts = () => updates.filter(update => update.action === "player-feedback-status").map(update => update.data);
    expect(receipts()).toHaveLength(0);
    const reply = first.getByLabel("Reply to Example One");
    await reply.fill("That helped the team.");
    if (process.env.FS_STAFF_VISUAL) await page.screenshot({ path: `/private/tmp/fs-leadership-staff-${role}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await first.getByLabel(/Reflections/).selectOption("feedback-1");
    await expect(first.getByRole("article")).toContainText("We recovered possession.");
    await expect(reply).toHaveValue("");
    await expect.poll(() => receipts().flatMap(receipt => receipt.seenIds)).toContain("feedback-1");
    expect(receipts().every(receipt => receipt.cardVisible && receipt.seenIds.every(id => id === "feedback-1"))).toBeTruthy();
    await first.getByLabel(/Reflections/).selectOption("feedback-2");
    await expect(reply).toHaveValue("That helped the team.");
    await first.getByText("Send reply").click();
    await expect(page.getByText("Reply sent.")).toBeVisible();
    await expect(first.getByRole("article")).toContainText("We recovered possession.");
    await expect(first.getByText("Finish challenge")).toHaveCount(0);
    await reply.fill("Good work.");
    await first.getByText("Send reply").click();
    await expect(first.locator(".idp-leader-status")).toHaveText("Awaiting player");
    await expect(needs).toHaveText("Needs reply · 0");
    await expect(second).toBeVisible();
    await expect(first.getByRole("article")).toContainText("Good work.");
    expect(updates.filter(update => update.action === "player-feedback-reply").map(update => [update.playerId, update.data.parentId]))
      .toEqual([["p1", "feedback-2"], ["p1", "feedback-1"]]);
    await first.getByText("Finish challenge").click();
    await page.getByRole("dialog").getByRole("button", { name: "Finish challenge" }).click();
    await expect(first.getByLabel("Challenges and history")).toHaveValue("main");
    const defaultQuestion = "What did you do, and how did your teammate respond?";
    await expect(first.locator(".idp-leader-task")).toContainText(defaultQuestion);
    await first.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(first.getByLabel("Reflection question")).toHaveValue(defaultQuestion);
    await first.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(updates.find(update => update.action === "leadership-goal" && update.data.operation)?.data)
      .toEqual({ operation: "finish", playerId: "p1", id: "goal-1", rowVersion: 2, publishedRevision: 1 });
    await first.getByLabel("Challenges and history").selectOption("goal-1");
    await expect(first.getByRole("article")).toContainText("Good work.");
    await expect(reply).toHaveCount(0);
    await expect(first.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  });
}

test("feedback retry, draft isolation and idempotent reply retry", async ({ page }) => {
  const updates = await board(page, { failOnce: true, failRead: true });
  const toggle = page.locator('[data-idp-leadership-action="toggle"]');
  await toggle.first().click();
  await page.getByText("Retry", { exact: true }).click();
  const input = page.getByLabel("Reply to Example One");
  await input.fill("One reply");
  await page.getByText("Send reply").click();
  await expect(page.getByText(/Could not confirm your reply/)).toBeVisible();
  await toggle.nth(1).click();
  await expect(page.getByLabel("Action", { exact: true })).toHaveValue("");
  await toggle.first().click();
  await expect(input).toHaveValue("One reply");
  await page.getByLabel("Refresh Leadership").click();
  await expect(input).toHaveValue("One reply");
  await page.getByText("Send reply").click();
  await expect(page.getByText("Reply sent.")).toBeVisible();
  const attempts = updates.filter(u => u.action === "player-feedback-reply").map(u => u.data);
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
});

test("a completed challenge stays read-only and the next assignment starts blank", async ({ page }) => {
  await board(page);
  const expired = { id: "goal-1", title: "Support the team", completed: true, shared: true,
    description: "Recognize a teammate’s run.", latestReflection: { id: "feedback-1", hasCoachReply: true } };
  await page.route("**/api/idp?action=dashboard", route => route.fulfill({ json: {
    canManageLeadership: true, players: [{ profile: { playerName: "Example One", playerId: "p1" }, leadershipGoals: [expired] }],
  } }));
  await page.getByLabel("Refresh Leadership").click();
  await expect(page.getByText("No active challenge")).toBeVisible();
  await page.getByText("Assign", { exact: true }).click();
  const picker = page.getByLabel("Challenges and history");
  await expect(picker).toHaveValue("");
  await page.getByLabel("Focus", { exact: true }).fill("New challenge for this week");
  await picker.selectOption("goal-1");
  await expect(page.getByRole("article")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /Reply to|Focus/ })).toHaveCount(0);
  await picker.selectOption("");
  await expect(page.getByLabel("Focus", { exact: true })).toHaveValue("New challenge for this week");
  await page.getByLabel("Challenge templates").selectOption({ label: "Lead the warm-up" });
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Focus", { exact: true })).toHaveValue("New challenge for this week");
});

test("refresh preserves unsaved edits and prevents overwriting a newer assignment", async ({ page }) => {
  const updates = await board(page);
  await page.locator('[data-idp-leadership-action="toggle"]').first().click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Action", { exact: true }).fill("My edits");
  await page.route("**/api/idp?action=dashboard", route => route.fulfill({ json: {
    canManageLeadership: true, players: [{ profile: { playerName: "Example One", playerId: "p1" }, leadershipGoals: [{
      id: "goal-1", title: "Support the team", shared: true, rowVersion: 3, publishedRevision: 2,
      description: "New action", reflectionPrompt: "How did it go?",
    }] }],
  } }));
  await page.getByLabel("Refresh Leadership").click();
  await expect(page.getByText(/The challenge changed/)).toBeVisible();
  await expect(page.getByLabel("Action", { exact: true })).toHaveValue("My edits");
  await expect(page.getByText("Update challenge")).toBeDisabled();
  await page.getByText("Reload latest").click();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(page.locator(".idp-leader-task")).toContainText("New action");
  expect(updates.filter(item => item.action === "leadership-goal")).toHaveLength(0);
});

test("revoked access closes the workspace and does not mark unseen reflections", async ({ page }) => {
  const updates = await board(page);
  await page.route("**/api/idp?action=player-feedback&**", route => route.fulfill({ status: 403, json: {} }));
  await page.locator('[data-idp-leadership-action="toggle"]').first().click();
  await expect(page.getByText("Leadership access is no longer available.")).toBeVisible();
  await expect(page.locator(".idp-leader-board")).toHaveCount(0);
  expect(updates).toHaveLength(0);
});
