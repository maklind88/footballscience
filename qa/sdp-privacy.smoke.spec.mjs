import { expect, test } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";

const teamId = "32323232-1000-4000-8000-200000000001";
const first = "32323232-1000-4000-8000-200000000002";
const second = "32323232-1000-4000-8000-200000000003";
const aiQuestion = "What did you notice about the first briefing?";
const privateDetail = "Restricted second focus";

async function open(page) {
  const { server } = await installSdpAppFixture(page);
  const actorId = server.actor.id;
  const requests = [];
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const data = {
    ok: true, admin: false, actorId, teamId, library: { version: 0 }, privateNotes: {},
    staff: [
      { id: actorId, name: "QA Manager", role: "Coach", canManage: false },
      { id: first, name: "QA First", role: "Analyst", managerId: actorId, canManage: true },
      { id: second, name: "QA Second", role: "Assistant Coach", managerId: actorId, canManage: true },
    ],
    plans: {
      [actorId]: { sharedFeedback: "" },
      [first]: { version: 1, profile: { ambitions: "Lead the first briefing" } },
      [second]: { version: 1, profile: { ambitions: privateDetail } },
    },
  };
  await page.route("**/api/team-seasons**", route => route.fulfill({ json: { ok: true, team: { id: teamId }, seasons: [] } }));
  await page.route("**/api/sdp**", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: data });
    const body = route.request().postDataJSON();
    requests.push(body);
    if (body.command.type !== "prepare") return route.fulfill({ status: 403, json: { ok: false } });
    await pending;
    return route.fulfill({ json: { ok: true, enabled: true,
      questions: [aiQuestion, "How did it go?", "What would you try again?"],
      probes: ["Where could you practise?", "Who could help?"] } });
  });
  await page.goto("/?workspace=sdp");
  await waitForStorageHealthApp(page);
  const root = page.locator("#sdpWorkspace");
  const dialog = root.locator("dialog");
  await expect(root.getByRole("heading", { name: "Who would you like to talk to first?" })).toBeVisible();
  const schedule = async () => {
    await root.getByRole("button", { name: "Schedule meeting", exact: true }).click();
    await expect(dialog.locator("[name=staffSelector]")).toHaveValue("");
    await dialog.locator("[name=staffSelector]").selectOption(first);
    await expect(dialog.locator("[name=staffSelector]")).toHaveValue(first);
  };
  async function revokeSecond() {
    data.staff = data.staff.filter(s => s.id !== second);
    delete data.plans[second];
    const response = page.waitForResponse(r => new URL(r.url()).pathname === "/api/sdp" && r.request().method() === "GET");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await response;
  }
  return { root, dialog, schedule, requests, release, revokeSecond };
}

test("An in-flight AI request locks the original staff selection and never carries questions into another draft", async ({ page }) => {
  const { dialog, schedule, requests, release } = await open(page);
  await schedule();
  const selector = dialog.locator("[name=staffSelector]");
  await dialog.getByText("Prepare Conversation", { exact: true }).click();
  await dialog.getByText("Optional AI questions", { exact: true }).click();
  await dialog.getByRole("button", { name: "Request AI questions" }).click();
  try {
    await expect.poll(() => requests.map(r => r.staffId)).toEqual([first]);
    // Native keyboard interaction cannot focus an inert or disabled selector.
    await selector.focus();
    await expect(selector).not.toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(selector).toHaveValue(first);
  } finally {
    release();
  }
  await expect(dialog.getByText(aiQuestion)).toBeVisible();
  await selector.selectOption(second);
  await expect(dialog.locator("[name=preparation]")).toHaveValue(new RegExp(privateDetail));
  await expect(dialog.locator("[name=preparation]")).not.toHaveValue(/first briefing/);
  await expect(dialog).not.toContainText(aiQuestion);
  expect(requests).toHaveLength(1);
});

test("Refresh removes a revoked staff member even when the editor is showing someone else", async ({ page }) => {
  const { root, dialog, schedule, revokeSecond } = await open(page);
  await schedule();
  await expect(dialog.locator("[name=staffSelector] option:not([value=\"\"])")).toHaveCount(2);
  await revokeSecond();
  await expect(root).not.toContainText("QA Second");
  if (await dialog.count()) await dialog.getByRole("button", { name: "Close" }).click();
  await schedule();
  await expect(dialog.locator("[name=staffSelector] option:not([value=\"\"])")).toHaveCount(1);
  await expect(dialog.locator("[name=staffSelector]")).toHaveValue(first);
});

test("Losing delegation clears an open profile and its confidential draft immediately on refresh", async ({ page }) => {
  const { root, dialog, revokeSecond } = await open(page);
  await root.getByRole("button", { name: "Staff", exact: true }).click();
  await root.getByRole("button", { name: /QA Second/ }).click();
  await root.getByLabel("More options", { exact: true }).click();
  await root.getByRole("button", { name: "Prepare conversation" }).click();
  await expect(dialog.locator("[name=preparation]")).toHaveValue(new RegExp(privateDetail));
  await dialog.getByText("Private guide & notes", { exact: true }).click();
  await dialog.locator("[name=preparation]").fill("Unsaved confidential draft");
  await revokeSecond();
  await expect(dialog).toHaveCount(0);
  await expect(root).not.toContainText("QA Second");
  await expect(root).not.toContainText(privateDetail);
  await root.getByRole("searchbox", { name: "Find staff" }).fill("QA");
  await expect(root.getByRole("button", { name: "Open profile for QA First" })).toBeVisible();
  await expect(root.getByRole("button", { name: /QA Second/ })).toHaveCount(0);
  expect(await page.evaluate(() => [localStorage, sessionStorage].some(storage =>
    Object.values(storage).some(value => value.includes("Unsaved confidential draft"))))).toBe(false);
});
