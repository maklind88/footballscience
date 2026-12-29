import { test, expect } from "@playwright/test";
import { useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";
import { qaCoach } from "./helpers/set-pieces-central-fixture.mjs";

const squad = "football-player-profiles-v1";
const hub = "football-workspace-hub-v3";
const date = "2027-01-07";
const guest = { id: "guest", name: "Existing Guest", rosterType: "guest", countsInSquad: false };
const days = { [date]: { status: "scheduled", reason: "" } };
const academy = { members: [{ playerId: guest.id, from: date, days }] };
const shared = { schemaVersion: 3, rosterVersion: "qa-academy", players: [guest], removedPlayerIds: [] };

function projection(store, level) {
  store[squad] = JSON.stringify({ ...shared, ...(level === "none" ? { academyRestricted: true } : { academy }) });
  store[hub] = JSON.stringify({ workspaceAccess: {
    academy: { version: 1, view: ["coach", "scout"], edit: ["coach", "scout"], users: { [qaCoach.id]: level } },
  } });
}

test("Academy waits for late Schedule dates without moving a manually selected week", async ({ page }) => {
  const key = "football-schedule-v1";
  const store = { [key]: JSON.stringify({ selectedDate: date, events: [] }) };
  projection(store, "edit");
  const server = await useSessionsCentralFixture(page, {}, store);
  await page.clock.setFixedTime(new Date("2026-12-29T16:00:00Z"));
  await page.goto("/?workspace=academy", { waitUntil: "domcontentloaded" });
  const workspace = page.locator("#academyWorkspace");
  const dateChoice = workspace.locator("[data-academy-date]");
  await expect(dateChoice).toHaveValue("2026-12-29", { timeout: 20000 });
  const refresh = async time => {
    server.updateSupportingEntry(key, JSON.stringify({ selectedDate: date, events: [
      { id: "day", date, time, type: "training", title: "Training" },
    ] }));
    expect(await page.evaluate(key => window.footballScienceCentralState.hydrate({ fresh: true, keys: [key] }), key)).toBe(true);
  };
  await refresh("10:00");
  await expect(dateChoice).toHaveValue(date);
  await workspace.locator('[data-academy="previous"]').click();
  await expect(dateChoice).toHaveValue("2026-12-31");
  await refresh("11:00");
  await expect(dateChoice).toHaveValue("2026-12-31");
});

test("Academy permission changes update a signed-in tab even if central revisions stay the same", async ({ page }) => {
  const store = { "football-schedule-v1": JSON.stringify({
    selectedDate: date, events: [{ id: "day", date, type: "training", title: "Training" }],
  }) };
  projection(store, "edit");
  await useSessionsCentralFixture(page, {}, store);
  await page.clock.setFixedTime(new Date(date + "T16:00:00Z"));
  await page.goto("/?workspace=academy", { waitUntil: "domcontentloaded" });
  const workspace = page.locator("#academyWorkspace");
  const link = page.locator('#workspaceList > [data-open-workspace="academy"]');
  const planned = workspace.locator(".academy-scheduled[aria-label]");
  await expect(planned).toHaveCount(1, { timeout: 20000 });

  const refresh = async (level, forced = false) => {
    // Mutate only the returned projections. The fixture keeps both revisions at ten.
    projection(store, level);
    const result = await page.evaluate(async ({ squad, hub, forced }) => {
      const bridge = window.footballScienceCentralState;
      const ok = await bridge.hydrate({ keys: [squad, hub], forceApply: forced, fresh: true });
      const profile = JSON.parse(localStorage.getItem(squad));
      const meta = bridge.getStatus().metadata;
      return { ok, restricted: profile.academyRestricted === true, visible: !!profile.academy,
        revisions: [meta[squad]?.revision, meta[hub]?.revision] };
    }, { squad, hub, forced });
    expect(result).toEqual({ ok: true, restricted: level === "none", visible: level !== "none", revisions: [10, 10] });
  };
  await refresh("none");
  await expect(link).toHaveCount(0);
  await expect(workspace).toBeEmpty();
  await refresh("view", true);
  await expect(link).toBeVisible();
  await link.click();
  await expect(planned).toHaveCount(1);
  await expect(workspace.locator("[data-academy=edit]")).toHaveCount(0);
  await refresh("edit");
  await expect(workspace.locator("[data-academy=edit].academy-scheduled")).toBeEnabled();
});
