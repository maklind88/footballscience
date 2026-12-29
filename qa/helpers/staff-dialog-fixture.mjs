import { expect } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./sdp-app-fixture.mjs";

// Keep production asset checks read-only as well. Never use a real account, roster or endpoint.
export async function openDialogWorkspace(page, baseURL, workspace, { roster = false, duplex = false } = {}) {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin && route.request().method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  await page.routeWebSocket("**/*", socket => socket.close());
  const { server } = await installSdpAppFixture(page);
  const sessionKey = "football-session-planner-v3";
  const profile = { playerId: "p1", playerName: "QA Player" };
  const date = await page.evaluate(() => new Date().toLocaleDateString("sv-SE"));
  const data = {
    "football-player-profiles-v1": { schemaVersion: 3, rosterVersion: "qa-focus", players: [
      { id: profile.playerId, name: profile.playerName, position: "Midfielder", rosterType: "squad", countsInSquad: true },
    ] },
    "football-session-exercise-library-v1": [{ id: "drill", title: "QA exercise" }, { id: "other", title: "QA second" }],
    "football-session-planner-v3": { selectedDate: date, sessions: {
      [date]: { id: "test", date, title: "QA Training", selectedBlockId: "a",
        blocks: [{ id: "a", label: "Block 1", title: "Test exercise" }] },
    } },
  };
  // A single landscape page fits entirely on a narrow phone. Use an
  // actual two-sided session for the scroll preservation assertion.
  if (duplex) data[sessionKey].sessions[date].blocks.push(
    { id: "b", label: "Block 2", title: "Second exercise" },
    { id: "c", label: "Block 3", title: "Final exercise" },
  );
  if (roster) {
    const players = data["football-player-profiles-v1"].players;
    players.push({ ...players[0], id: "p2", name: "QA Second", birthDate: "2001" + date.slice(4) });
    data["football-medical-team-v1"] = {
      selectedDate: date, rosterVersion: "qa-focus", players, injuryPlans: [],
      records: players.map(({ id }) => ({
        id: "available-" + id, playerId: id, date, participation: 100, createdAt: date + "T08:00:00Z",
      })),
    };
  }
  await page.route("**/api/app-state**", route => {
    if (route.request().method() !== "GET") return route.abort();
    const params = new URL(route.request().url()).searchParams;
    // Meeting access has a dedicated authenticated response, not a state envelope.
    if (params.get("presentationGate") === "1") {
      if (route.request().headers().authorization !== `Bearer qa-set-pieces-token-${server.actor.id}` ||
          params.get("date") !== date || params.get("meetingType") !== "team") {
        return route.fulfill({ status: 403, json: { ok: false } });
      }
      // No deck exists in this fixture. Its revision is independent of the session revision.
      return route.fulfill({ json: { ok: true, userId: server.actor.id, mode: "open", version: "", revision: 0 } });
    }
    const keys = (params.get("keys") || "").split(",").filter(Boolean);
    const present = Object.keys(data).filter(key => !keys.length || keys.includes(key));
    return route.fulfill({ json: {
      ok: true, entries: Object.fromEntries(present.map(key => [key, JSON.stringify(data[key])])),
      metadata: Object.fromEntries(present.map(key => [key, { revision: server.revision, organizationId: server.actor.app_metadata.organizationId }])),
      absentKeys: keys.filter(key => !present.includes(key)),
    } });
  });
  await page.route("**/api/idp**", route => route.request().method() === "GET"
    ? route.fulfill({ json: { ok: true, players: [{ profile }], profile, interventions: [] } }) : route.abort());
  await page.goto("/?workspace=" + workspace, { waitUntil: "domcontentloaded" });
  await waitForStorageHealthApp(page);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", workspace);
  return async () => {
    server.revision++;
    data[sessionKey].sessions[date].title = "Training revision " + server.revision;
    const revision = await page.evaluate(async key => {
      const bridge = window.footballScienceCentralState;
      if (!await bridge.hydrate({ keys: [key], fresh: true })) return null;
      return bridge.getStatus().metadata[key]?.revision;
    }, sessionKey);
    expect(revision).toBe(server.revision);
  };
}
