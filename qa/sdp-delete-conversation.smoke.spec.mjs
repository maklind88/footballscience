import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";

const completed = "e0123d00-1923-4a22-9ff9-123456789123";
const cancelled = "cd8c1b18-9582-4866-9d60-5a145cc97ed8";
const booked = "8abf78c2-40c3-4ac4-b420-27a156dcdb80";
const other = "567cc3d1-d4bb-47fd-a554-c4da03d761f1";

async function pastConversations(page) {
  const fixture = await setup(page);
  const { click, root, data } = fixture;
  const meeting = { time: "10:00", duration: 45, templateId: "initial", date: "2025-12-24" };
  data.plans[staffId] = { version: 4, meetings: [
    { ...meeting, id: completed, status: "completed", notes: "Private discussion", followUpId: booked, nextDate: "2030-01-15" },
    { ...meeting, id: cancelled, status: "cancelled", date: "2025-12-13" },
    { ...meeting, id: booked, status: "scheduled", templateId: "monthly", date: "2030-01-15" },
  ] };
  data.plans[data.actorId] = { version: 2, meetings: [
    { ...meeting, id: other, status: "completed", notes: "Unrelated discussion" },
  ] };
  const writes = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/sdp") writes.push(request.postDataJSON());
  });
  await click("Conversations");
  await click("Refresh");
  const past = root.locator("section.sd-panel").filter({ has: page.getByRole("heading", { name: "Past conversations" }) });
  const row = id => root.locator('button[data-action="meeting"][data-ref="' + id + '"]');
  const remove = id => root.locator('button[data-action="deleteMeeting"][data-ref="' + id + '"]');
  const confirm = page.getByRole("alertdialog", { name: "Delete conversation?", exact: true });
  await expect(past.locator('[data-action="deleteMeeting"]')).toHaveCount(3);
  await expect(row(booked)).toBeVisible();
  await expect(remove(booked)).toHaveCount(0);
  return { ...fixture, past, row, remove, confirm, writes };
}

test("Past conversations asks for confirmation and deletes only the selected completed or cancelled record", async ({ page }) => {
  const { click, root, data, errors, past, row, remove, confirm, writes } = await pastConversations(page);
  const before = structuredClone(data.plans);
  await expect(remove(completed)).toHaveAccessibleName(/^Delete conversation.*QA Assistant/);
  await expect(remove(cancelled)).toHaveAccessibleName(/^Delete conversation.*QA Assistant/);
  await expect(remove(other)).toHaveAccessibleName(/^Delete conversation.*QA Manager/);
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({ path: "/private/tmp/fs-sdp-past-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await past.scrollIntoViewIfNeeded();
  expect(await past.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({ path: "/private/tmp/fs-sdp-past-mobile.png" });
  await remove(completed).click();
  await expect(confirm).toContainText("QA Assistant");
  await expect(confirm.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await expect(confirm).toContainText("24 Dec 2025");
  await expect(confirm).toContainText("10:00");
  await expect(confirm).not.toContainText("Private discussion");
  expect(await confirm.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({ path: "/private/tmp/fs-sdp-delete-confirm.png" });
  expect(writes).toEqual([]);
  await click("Cancel", confirm);
  await expect(confirm).toHaveCount(0);
  await expect(row(completed)).toBeVisible();
  expect(data.plans).toEqual(before);
  expect(writes).toEqual([]);

  for (const [id, version] of [[completed, 4], [cancelled, 5]]) {
    await remove(id).click();
    await expect(confirm).toContainText(id === completed ? "24 Dec 2025" : "13 Dec 2025");
    await click("Delete conversation", confirm);
    await expect(confirm).toHaveCount(0);
    await expect(row(id)).toHaveCount(0);
    await expect(remove(id)).toHaveCount(0);
    await expect(root.locator(".sd-message")).toHaveText("Conversation deleted.");
    expect(writes.at(-1)).toEqual({ teamId: data.teamId, staffId, version, command: { type: "deleteMeeting", id } });
    expect(data.plans[data.actorId]).toEqual(before[data.actorId]);
    await expect(row(other)).toBeVisible();
    await expect(row(booked)).toBeVisible();
  }
  expect(writes).toHaveLength(2);
  expect(data.plans[staffId].meetings).toEqual(before[staffId].meetings.filter(m => m.id === booked));
  await page.reload();
  await waitForStorageHealthApp(page);
  await click("Conversations");
  await expect(row(other)).toBeVisible();
  await expect(row(booked)).toBeVisible();
  await expect(past.locator('[data-action="deleteMeeting"]')).toHaveCount(1);
  await expect(row(completed)).toHaveCount(0);
  await expect(row(cancelled)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("Deleting a stale conversation does not remove the newer record or retry automatically", async ({ page }) => {
  const { click, root, data, errors, row, remove, confirm, writes } = await pastConversations(page);
  await remove(completed).click();
  await expect(confirm).toBeVisible();
  data.plans[staffId].version++;
  data.plans[staffId].meetings[0].notes = "Revised elsewhere";
  const changed = structuredClone(data.plans);
  await click("Delete conversation", confirm);
  await expect(root.locator(".sd-message")).toContainText(/conflict|refresh|changed/i);
  await expect(row(completed)).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].version).toBe(4);
  expect(data.plans).toEqual(changed);
  expect(errors).toEqual([]);
});

test("Revoked access closes the open deletion confirmation and clears its identifying details", async ({ page }) => {
  const { root, data, errors, remove, confirm, writes } = await pastConversations(page);
  await remove(completed).click();
  await expect(confirm).toBeVisible();
  data.staff = data.staff.filter(s => s.id !== staffId);
  delete data.plans[staffId];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(confirm).toHaveCount(0);
  await expect(root).not.toContainText("QA Assistant");
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});
