import { test, expect } from "@playwright/test";
import { installSetPiecesCentralFixture, manifestKey } from "./helpers/set-pieces-central-fixture.mjs";

const squad = "football-player-profiles-v1";
const record = JSON.stringify({ players: [], archivedPlayers: [], payload: "v".repeat(160 * 1024) });

test("Squad releases an exact old duplicate only after its IndexedDB row is readable, preserves export and cold reload", async ({ page }) => {
  await installSetPiecesCentralFixture(page);
  const writes = [];
  await page.route("**/api/app-state**", async route => {
    const req = route.request();
    if (req.method() !== "GET") {
      writes.push(req.postDataJSON()?.key || "batch");
      return route.fulfill({ json: { ok: true } });
    }
    const requested = new URL(req.url()).searchParams.get("keys").split(",");
    const found = requested.includes(squad);
    return route.fulfill({ json: { ok: true,
      entries: found ? { [squad]: record } : {},
      metadata: found ? { [squad]: { revision: 17 } } : {},
      absentKeys: requested.filter(name => name !== squad),
    } });
  });
  const ready = () => page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
  await page.goto("/?workspace=player-profiles");
  await ready();
  const originals = await page.evaluate(async ({ key, manifestKey, record }) => {
    const scope = window.footballScienceCentralState.getReadScope();
    const manifest = JSON.parse(localStorage.getItem(manifestKey));
    manifest.entries[key] = { principalScope: scope, serverRevision: 17, pendingCentralSync: false, writes: 3 };
    localStorage.setItem(manifestKey, JSON.stringify(manifest));
    // Simulate a previous application version by installing the native copy
    // via an unwrapped Storage prototype, without issuing an edit.
    const frame = document.createElement("iframe");
    document.body.append(frame);
    frame.contentWindow.Storage.prototype.setItem.call(localStorage, key, record);
    frame.remove();
    return [scope, window.__setPiecesNativeGet.call(localStorage, key) === record];
  }, { key: squad, manifestKey, record });
  expect(originals[1]).toBe(true);
  // A profile-refresh event during startup invalidates an in-flight snapshot.
  // Wait for a settled write and its own backing row before restarting.
  await expect.poll(() => page.evaluate(async ({ scope, key, value }) => {
    const safety = window.footballScienceDataSafety;
    if (!await safety.saveSnapshot("startup")) return [];
    return safety.verifyReadHistory(scope, [{ key, value, revision: 17 }]);
  }, { scope: originals[0], key: squad, value: record })).toEqual([squad]);
  const inspect = () => page.evaluate(({ key, record }) => {
    const bridge = window.footballScienceCentralState;
    return [window.__setPiecesNativeGet.call(localStorage, key) === null,
      localStorage.getItem(key) === record, bridge.getCachedValueInfo(key).source,
      window.footballScienceDataSafety.createBackup("manual-export").storage[key] === record];
  }, { key: squad, record });
  await page.reload();
  await ready();
  await expect.poll(inspect, { timeout: 16000 }).toEqual([true, true, "central-read-budget", true]);
  await page.reload();
  await ready();
  expect(await inspect()).toEqual([true, true, "central-read-budget", true]);
  expect(writes).not.toContain(squad);
});

test("never release a draft, another scope, an unverified copy or a generation that changes during read-back", async ({ page }) => {
  await page.route("**/qa-recovery", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Recovery</title>" }));
  await page.goto("/qa-recovery");
  const result = await page.evaluate(async ({ key, value }) => {
    const { releaseVerifiedReads } = await import("/src/core/verified-read-maintenance.mjs");
    const released = [];
    for (const reason of ["pendingCentralSync", "localWritePrepared", "foreign", "replaced", "revision", "tab", "unknown",
      "issue", "readonly", "no-lock", "scope", "changed", "unverified", "eligible"]) {
      let current = true, native = value;
      const entry = { principalScope: reason === "foreign" ? "other" : "qa", pendingCentralSync: false,
        serverRevision: reason === "revision" ? 11 : 12, writes: 1 };
      if (reason === "pendingCentralSync" || reason === "localWritePrepared") entry[reason] = true;
      if (reason === "unknown") delete entry.principalScope;
      const manifest = { entries: { [key]: entry }, localSaveIssues: reason === "issue" ? [{ key }] : [] };
      const metadata = { [key]: { revision: 12 } };
      await releaseVerifiedReads({
        win: { navigator: { locks: { request: (_, __, fn) => fn(reason !== "no-lock") } },
          footballScienceCentralState: {
            getCachedValueInfo: () => ({ durable: true, serverBacked: true, readScope: "qa", value, source: "central-hydration" }),
            canAutoSyncKey: () => reason !== "readonly", getStatus: () => ({ metadata }),
          } },
        scope: "qa", entries: { [key]: value }, metadata,
        isCurrent: () => current, read: name => name === key ? native : JSON.stringify(manifest),
        release: () => released.push(reason), exclusive: async () => reason !== "tab",
        verify: async () => {
          if (reason === "scope") current = false;
          if (reason === "replaced") native = "edited";
          if (reason === "changed") entry.writes++;
          return reason === "unverified" ? [] : [key];
        },
      });
    }
    return released;
  }, { key: squad, value: record });
  expect(result).toEqual(["eligible"]);
});
