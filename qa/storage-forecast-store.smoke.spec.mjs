import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function prepare(page) {
  await page.goto("/medical-merge.js");
  await page.evaluate(async () => {
    const { storageOutlook } = await import("/src/core/storage-forecast-store.mjs");
    const { openArchiveDatabase, readStore } = await import("/src/core/browser-archive-read.mjs");
    const name = "football-science-storage-forecast-v1";
    const time = Date.UTC(2027, 0, 1), size = 1048576;
    const sample = (day, used) => ({ time: time + day * 86400000, usage: used * size, quota: 1000 * size });
    const stored = async () => {
      const db = await openArchiveDatabase(indexedDB, name);
      try { return await readStore(db, "daily", store => store.get("browser")); }
      finally { db.close(); }
    };
    window.probe = { sample, stored, name,
      inspect: current => storageOutlook({ current, indexedDB }),
      save: current => storageOutlook({ current, indexedDB, record: () => true }) };
  });
}

test("manual inspection is read-only with and without a trend database", async ({ page }) => {
  await prepare(page);
  const result = await page.evaluate(async () => {
    const { inspect, save, stored, name, sample } = window.probe;
    const first = await inspect(sample(0, 820));
    const empty = !(await indexedDB.databases()).some(db => db.name === name);
    await save(sample(0, 500));
    const before = await stored();
    const later = await inspect(sample(1, 951));
    const after = await stored();
    return [first.level, empty, before.length, later.level, JSON.stringify(before) === JSON.stringify(after)];
  });
  expect(result).toEqual(["warning", true, 1, "critical", true]);
});

test("concurrent checks keep only 31 days of anonymous numbers, without touching other stores", async ({ page }) => {
  await prepare(page);
  const result = await page.evaluate(async () => {
    const { save, stored, name, sample } = window.probe;
    const previous = (await indexedDB.databases()).map(row => row.name);
    localStorage.setItem("qa-local-history", "keep");
    for (let day = 0; day < 34; day++) await save({ ...sample(day, day), unrelated: "excluded" });
    await Promise.all([save(sample(34, 500)), save(sample(34.5, 610)), save(sample(33, 120))]);
    const rows = await stored();
    const latest = rows.at(-1);
    const change = (await indexedDB.databases()).map(row => row.name).filter(key => !previous.includes(key));
    return [rows.length, rows[0].time === sample(4, 4).time, latest.usage === sample(34.5, 610).usage,
      rows.every(row => Object.keys(row).sort().join() === "quota,time,usage"),
      change.length === 1 && change[0] === name, localStorage.getItem("qa-local-history")];
  });
  expect(result).toEqual([31, true, true, true, true, "keep"]);
});

test("a disabled or full trend store still warns and preserves the previous series", async ({ page }) => {
  await prepare(page);
  const result = await page.evaluate(async () => {
    const { save, stored, sample } = window.probe;
    const { storageOutlook } = await import("/src/core/storage-forecast-store.mjs");
    await save(sample(0, 100));
    const before = await stored();
    const denied = await storageOutlook({ indexedDB: { open() { throw new Error("denied"); } },
      current: sample(1, 900), record: () => true });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () { this.transaction.abort(); };
    let full;
    try { full = await save(sample(1, 960)); }
    finally { IDBObjectStore.prototype.put = put; }
    const unknown = await save({ usage: 500, quota: 0, time: Date.now() });
    return [denied.level, denied.trendUnavailable, full.level, full.trendUnavailable, unknown.level,
      JSON.stringify(before) === JSON.stringify(await stored())];
  });
  expect(result).toEqual(["warning", true, "critical", true, "unknown", true]);
});
