import { expect, test } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";
import contract from "../api/_lib/nutrition-contract.js";

const roster = [
  { id: "club/77", name: "QA Player", number: "77" },
  { id: "player-2", name: "Test <Player>", number: "12", linked: false },
];
const key = "club/77/2026-12-28";

async function setup(page) {
  const { server } = await installSdpAppFixture(page, { role: "admin" });
  const state = {
    data: { d: {}, p: {}, plans: {}, b: null, t: {}, saved: [], foods: [] },
    version: 0, conflict: false, errors: [], writes: 0,
  };
  const scope = { ok: true, actorId: server.actor.id, teamId: "22222222-3333-4444-8555-666666666666" };
  await page.route("**/api/nutrition**", async route => {
    const request = route.request();
    if (new URL(request.url()).searchParams.get("view") === "access") return route.fulfill({ json: scope });
    if (request.method() === "POST") {
      state.writes++;
      const { version, data } = request.postDataJSON();
      if (state.conflict || version !== state.version) return route.fulfill({ status: 409, json: { ok: false } });
      if (!contract.validDocument(data) || !contract.validChanges(state.data, data, roster)) {
        state.errors.push(data);
        return route.fulfill({ status: 422, json: { ok: false } });
      }
      state.version++;
      state.data = data;
    }
    return route.fulfill({ json: { ...scope, today: "2026-12-30", version: state.version, roster, data: state.data } });
  });
  await page.goto("/?workspace=nutrition");
  await waitForStorageHealthApp(page);
  const pane = page.locator("#fs-nutrition-suite");
  await expect(pane).toBeVisible();
  const b = name => pane.getByRole("button", { name, exact: typeof name === "string" });
  const field = name => pane.locator(`[name="${name}"]`);
  const click = async name => {
    await b(name).click();
    await expect(pane).not.toHaveAttribute("aria-busy", "true");
    expect(state.errors).toEqual([]);
  };
  return { state, pane, click, b, field };
}

test("Nutrition staff calendar separates ordering and sharing, reviews edits and preserves saved menus", async ({ page }) => {
  const { pane, state, click, field, b } = await setup(page);
  await expect(pane.locator(".menurow")).toHaveCount(0);
  await click("Next period");
  await expect(pane.locator(".period")).toHaveText("January 2027");
  await click("Today");
  await click("Week");
  await expect(pane.locator(".date")).toHaveCount(7);
  await click("Month");
  await click(/Add meal/);
  await field("title").fill("Test <eggs>");
  await field("place").fill("Kitchen");
  await field("regular").check();
  await click("Save meal");
  await click("Breakfast · To order");
  expect(state.data.p).toEqual({});
  await click("Education");
  await field("shortText").fill("Team education");
  await click("Save message");
  await click("Review day in calendar");
  await click("Green");
  await field("one").fill("Check pickup time");
  await field("long").fill("Collect your meal at the club");
  await click("Save day");
  await click(/Learn more/);
  await expect(pane.locator(".long")).toBeVisible();
  await click("Preview");
  await expect(pane.locator(".phone")).toContainText("Test <eggs>");
  await click("Share day");
  expect(state.data.p["2026-12-30"].m[0]).toEqual(["07:30", "Kitchen", "Test <eggs>", ""]);
  await click("Edit Breakfast");
  await field("title").fill("New breakfast");
  await click("Save meal");
  await click("Breakfast · Review order");
  await click("Mark ordered");
  expect(state.data.p["2026-12-30"].m[0][2]).toBe("Test <eggs>");
  await click(/Tools/);
  await click("Copy breakfast");
  await click("Add to drafts");
  expect(state.data.d["2026-12-30"].m[0][2]).toBe("New breakfast");
  expect(state.data.d["2026-12-31"].m[0][4]).toBe(0);
  await click(/Tools/);
  await click("Paste catering menu");
  await field("table").fill("2026-12-31 | Pasta\n2026-12-31 | Duplicate\n2027-01-01 | Soup");
  await field("place").fill("Club");
  await click("Add to drafts");
  expect(state.data.d["2026-12-31"].m[1][2]).toBe("Pasta");
  await click(/Tools/);
  await click("Share week");
  await field("publish2026-12-30").uncheck();
  await click("Share selected");
  expect(state.data.p["2026-12-30"].m[0][2]).toBe("Test <eggs>");
  expect(state.data.p["2027-01-01"].m[1][2]).toBe("Soup");
  await click("Templates");
  await click("Club meals");
  await click(/New meal template/);
  await field("foodTitle").fill("Club meal");
  await field("foodPlace").fill("Hotel");
  await click("Save meal template");
  await click(/Use meal/);
  await click("Add to calendar");
  await expect(pane.locator(".error")).toContainText("already exists");
  await field("target").fill("2027-01-02");
  await click("Add to calendar");
  await expect(b("Edit Lunch")).toBeVisible();
});

test("Nutrition staff shares optional private weeks and preserves changes and feedback on plan end", async ({ page }) => {
  const { pane, state, click, field } = await setup(page);
  await click(/Add meal/);
  await field("kind").selectOption("1");
  await field("title").fill("Team main");
  await field("place").fill("Buffet");
  await click("Save meal");
  await click("Share day");
  await click("Player Plans");
  expect(state.data.plans).toEqual({});
  await click(/Create plan/);
  await click("Create draft");
  await click("Adapt");
  await field("ptitle").fill("Private meal");
  await field("pnote").fill("For one player only");
  await click("Save to draft");
  await click("Save as template");
  await field("tplName").fill("Custom week");
  await click("Save template");
  expect(state.data.saved[0].week[2][1][3]).toBe("");
  await click("Preview");
  await click("Day");
  await expect(pane.locator(".phone")).toContainText("For one player only");
  await click(/Review & share with/);
  expect(state.data.plans[key].live).toBeUndefined();
  await click("Share with QA Player");
  expect(state.data.plans[key].live[2][1][2]).toBe("Private meal");
  await click(/Test <Player>/);
  await expect(pane.locator(".pbody")).toContainText("No linked FS Player account");
  await expect(pane.locator(".pbody")).not.toContainText("Private meal");
  await expect(pane.locator(".pbody")).toContainText("Team main");
  await click("Meal Calendar");
  await click("Edit Lunch");
  await field("time").fill("14:00");
  await click("Save meal");
  await click("Share day");
  expect(state.data.plans[key].alerts).toEqual(["2026-12-30"]);
  await click(/Review player updates/);
  await click("Review");
  await click("Keep personal entries");
  Object.assign(state.data.plans[key], { pending: true, ack: true, chat: [{ type: "Question", text: "Where?", n: "2026-12-30" }] });
  state.version++;
  await click("Refresh");
  await click(/Messages/);
  await field("msg").fill("Lobby");
  await click("Send");
  await click("Cancel");
  await click("End plan");
  await click("End plan");
  expect(state.data.plans[key].live).toBeUndefined();
  expect(state.data.plans[key].chat.map(m => m.text)).toEqual(["Where?", "Lobby"]);
  await expect(pane.locator(".pbody")).toContainText("Team main");
  await click("Templates");
  await pane.locator(".librarycards section").filter({ hasText: "Custom week" }).getByRole("button").click();
  await field("recipient").selectOption("player-2");
  await click("Review in Player Plans");
  await click("Create draft");
  expect(state.data.plans["player-2/2026-12-28"].draft[2][1][3]).toBe("");
  await page.setViewportSize({ width: 390, height: 850 });
  await expect.poll(() => pane.evaluate(root => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
});

test("Nutrition conflicts keep unsaved form fields without silently replacing another save", async ({ page }) => {
  const { state, pane, click, field, b } = await setup(page);
  await click(/Add meal/);
  await field("title").fill("Changed");
  await field("place").fill("Restaurant");
  state.conflict = true;
  await click("Save meal");
  await expect(field("title")).toHaveValue("Changed");
  await expect(b("Save meal")).toBeDisabled();
  await expect(pane.locator(".nflash")).toContainText("refresh Nutrition");
  expect(state.writes).toBe(1);
  page.once("dialog", dialog => dialog.accept());
  state.conflict = false;
  await click("Refresh");
  await expect(pane.locator(".menurow")).toHaveCount(0);
});

test("A staff member can create and reuse a private day before sharing any player plans", async ({ page }) => {
  const { click, state, pane, field } = await setup(page);
  await click("Templates");
  await expect(pane.locator(".librarycards section")).toHaveCount(0);
  await click(/Open Player Plans/);
  await click(/Create plan/);
  await click("Create draft");
  await click(/Add meal/);
  await field("personalSlot").selectOption("3");
  await field("ptitle").fill("Collection box");
  await field("pplace").fill("Reception");
  await field("pnote").fill("This stays private");
  await click("Save to draft");
  await click("Save as template");
  await field("tplName").fill("Travel");
  await click("Save template");
  await click("Templates");
  await click(/Use template/);
  await field("recipient").selectOption("player-2");
  await click("Review in Player Plans");
  await field("sourceDay").selectOption("2");
  await field("targetDay").selectOption("2027-01-02");
  await click("Create draft");
  const recipient = state.data.plans["player-2/2026-12-28"];
  expect(recipient.draft[5][3]).toEqual(["18:30", "Reception", "Collection box", "", "", ""]);
  expect(recipient.draft[2]).toEqual({});
  expect(recipient.live).toBeUndefined();
  expect(state.data.plans[key].live).toBeUndefined();
  expect(state.data.p).toEqual({});
  await click("Use template");
  await field("sourceDay").selectOption("2");
  await click("Add to draft");
  await expect(pane.locator(".error")).toContainText("No new slots");
  await click("Cancel");
  await click("Discard draft");
  await click("Discard draft");
  expect(state.data.plans["player-2/2026-12-28"]).toBeUndefined();
  expect(state.data.plans[key].draft[2][3][3]).toBe("This stays private");
});
