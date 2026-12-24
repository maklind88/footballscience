import { expect, test } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

const seasons = ["2026", "2027"].map(id => ({ id, label: id, startsOn: id + "-01-01", endsOn: id + "-12-31" }));
const topics = [
  "Check whether both fullbacks can reach the far post in time after a turnover",
  "Review the first five minutes with the captains",
  "Compare the two build-up exercises",
  "Watch how we react when we lose the ball in midfield",
];
const followUps = Array.from({ length: 13 }, (_, i) => ({
  id: "review-" + i, seasonId: "2027", sourceSeasonId: "2026", blockIds: ["b" + (i + 2)],
  agreement: topics[i % topics.length] + " · Group " + (i + 1), history: [], status: "open",
  cadence: "monthly", dueDate: "2027-03-" + String(i + 1).padStart(2, "0"),
}));
const notes = [
  { date: "2027-03-02", text: "Our wingers recognised the trigger and pressed together.", direction: "Keep" },
  { date: "2027-02-28", text: "Too many stoppages in the final exercise.", direction: "Improve", decision: "Use one cue." },
  { date: "2027-02-19", text: "We moved the conversation to the end of training.", lesson: "Give players time to reflect." },
].map((note, index) => ({ ...note, id: "note-" + index, seasonId: "2027" }));

async function mount(page, populated, theme) {
  await page.clock.setFixedTime(new Date("2027-03-02T12:00:00"));
  const { server } = await installSdpAppFixture(page);
  const scope = { ok: true, actorId: server.actor.id, teamId: "layout-team", clubId: "layout-club" };
  if (theme === "dark") await enableSelectablePlatformTheme(page);
  await page.addInitScript(theme => localStorage.setItem("football-platform-theme-mode-v1", theme), theme);
  await page.route("**/api/season-review**", route => {
    const request = route.request();
    expect(request.method()).toBe("GET");
    if (new URL(request.url()).searchParams.has("reminders")) return route.fulfill({ json: { ...scope, reminders: [] } });
    return route.fulfill({ json: {
      ...scope, version: 1, teamName: "Example FC", clubName: "Example FC", seasons,
      reflections: populated ? notes : [], followUps, additionalOriginals: [],
      document: { seasonId: "2026", createdAt: "2026-12-31",
        text: ["# Training diary", ...followUps.map(item => item.agreement)].join("\n") },
    } });
  });
  await page.goto("/?workspace=season-review");
  await waitForStorageHealthApp(page);
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", theme);
  const root = page.locator("#seasonReviewWorkspace");
  await expect(root.locator(".sr-heading")).toContainText("Only you");
  return root;
}

async function checkLayout(page, root, info, label) {
  const add = root.getByRole("button", { name: "Add Reflection", exact: true });
  await expect(add).toHaveCount(1);
  await expect(add).toBeInViewport({ ratio: .95 });
  const record = root.getByRole("button", { name: "Record", exact: true });
  await expect(record).toHaveCount(1);
  await expect(record).toBeInViewport({ ratio: .95 });
  await expect(root.locator(".sr-original")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath(label + ".png"), animations: "disabled" });
  const layout = await root.evaluate(host => {
    const nav = host.querySelector(".sr-navigation");
    const content = host.querySelector(".sr-content");
    const nodes = [document.documentElement, host, nav, content, content.firstElementChild];
    return {
      overflow: Math.max(...nodes.map(el => el.scrollWidth - el.clientWidth)),
      nav: nav.clientWidth / host.clientWidth,
      content: content.firstElementChild.clientWidth / host.clientWidth,
    };
  });
  expect.soft(layout.overflow, label + " overflow").toBeLessThanOrEqual(1);
  expect.soft(layout.nav, label + " tab width").toBeGreaterThanOrEqual(.92);
  expect.soft(layout.content, label + " content width").toBeGreaterThanOrEqual(.92);
}

for (const [width, populated, theme] of [
  [1470, false, "light"], [1180, true, "light"], [820, false, "light"], [390, false, "light"], [320, true, "dark"],
]) {
  test(`Season Review fits all tabs at ${width}px in ${theme} mode`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width > 600 ? 763 : 844 });
    const root = await mount(page, populated, theme);
    const button = name => root.getByRole("button", { name, exact: true });
    await expect(root.locator('[aria-current="page"]')).toHaveText("Reflections");
    await expect(root.locator(".sr-journal-note")).toHaveCount(populated ? notes.length : 0);
    await expect(root.locator(".sr-journal-art")).toHaveCount(populated ? 0 : 1);
    await checkLayout(page, root, info, "reflections");
    if (populated) {
      const entry = root.locator(".sr-journal-note").first();
      await entry.locator("summary").click();
      await expect(entry.getByRole("button", { name: "Edit" })).toBeVisible();
    }
    await button("Add Reflection").click();
    await expect(root.getByRole("dialog").locator("textarea:visible")).toHaveCount(1);
    await button("Cancel").click();

    await button("Follow-up").click();
    const rows = root.locator("[data-sr-item]");
    await expect(rows).toHaveCount(13);
    await expect(rows.first().locator("summary")).toContainText("Monthly");
    if (width <= 390) {
      const row = rows.first();
      const label = await row.locator("summary").boundingBox();
      const actions = await row.locator(".sr-follow-actions").boundingBox();
      expect(actions.y).toBeGreaterThanOrEqual(label.y + label.height - 1);
    }
    await checkLayout(page, root, info, "follow-up");
    await rows.first().locator(".sr-follow-detail > summary").click();
    const title = rows.first().locator(".sr-follow-title");
    await expect(title).toHaveText(followUps[0].agreement);
    expect(await title.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await expect(rows.first().getByRole("button", { name: "Check in" })).toBeVisible();
    await expect(rows.first().getByRole("button", { name: "Reschedule" })).toBeVisible();

    await button("Summary").click();
    await expect(root.locator(".sr-digest")).toHaveCount(populated ? 1 : 0);
    await checkLayout(page, root, info, "summary");
    const panels = await root.locator(".sr-summary-layout > *").evaluateAll(elements =>
      elements.map(el => el.getBoundingClientRect().toJSON()));
    if (width >= 1180) expect(panels[1].left).toBeGreaterThan(panels[0].right);
    else expect(panels[1].top).toBeGreaterThan(panels[0].bottom);
    await button("Open 2026").click();
    await expect(root.locator(".sr-original")).toHaveCount(0);
    await button("Open document").click();
    await expect(root.locator(".sr-original")).toContainText("Training diary");
  });
}
