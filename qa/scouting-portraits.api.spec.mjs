import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { scoutingPortraits } from "../src/modules/scouting/scouting-portrait-catalog.mjs";
import { scoutingPortrait, renderPortraitCredit } from "../src/modules/scouting/scouting-portraits.mjs";

test("Scouting portrait catalog has a local thumbnail, source, author and open license for every reviewed player", () => {
  const context = { window: {} };
  vm.runInNewContext(readFileSync(new URL("../scouting-import-data.js", import.meta.url), "utf8"), context);
  const records = context.window.__footballScienceBundledScoutingDatabase.records;
  const courage = new Set(records.filter(r => /courage/i.test(r[2] + " " + r[3])).map(r => r[1]));
  const byId = new Map(records.map(r => [r[0], r]));
  const ids = new Set();
  const players = new Set();
  for (const [file, author, license, title, rows] of scoutingPortraits) {
    expect(file).toMatch(/^Q\d+-[a-f0-9]{10}\.jpg$/);
    const id = file.split("-")[0];
    expect(players.has(id)).toBe(false);
    players.add(id);
    const image = readFileSync(new URL("../assets/scouting/portraits/" + file, import.meta.url));
    const checksum = createHash("sha256").update(image).digest("hex").slice(0, 10);
    expect(file).toBe(id + "-" + checksum + ".jpg");
    expect(image.subarray(0, 3).toString("hex")).toBe("ffd8ff");
    expect(image.byteLength).toBeLessThan(16000);
    expect(author.trim()).not.toBe("");
    expect(license).toMatch(/^CC BY(-SA)? [234]\.0$/);
    expect(title).toMatch(/\.jpe?g$/i);
    for (const [rowId] of rows) {
      expect(ids.has(rowId)).toBe(false);
      ids.add(rowId);
      const row = byId.get(rowId);
      expect(courage.has(row[1])).toBe(false);
      expect(scoutingPortrait(row)?.file).toBe(file);
      const server = [...row];
      server[0] = server[17] = "scouting-excel::" + rowId;
      server[15] = "scouting-excel";
      expect(scoutingPortrait(server)?.file).toBe(file);
    }
  }
  expect(records.filter(r => scoutingPortrait(r)).length).toBe(ids.size);
});

test("Scouting never substitutes a different player, source, club, season or existing image", () => {
  const row = ["scouting-excel::a-russo--arsenal--wsl-england--2025-2026--2207", "A. Russo",
    "Arsenal", "Arsenal", "WSL - England", "2025/2026", "CF", "27", "", "", "England", "England"];
  const photo = scoutingPortrait(row);
  expect(photo.file).toContain("Q27450000-");
  const credit = renderPortraitCredit(photo, String);
  expect(credit).toContain("https://creativecommons.org/licenses/by/2.0/");
  expect(credit).toContain("https://commons.wikimedia.org/wiki/File:Alessia_Russo_2023.jpg");
  expect(credit).toContain("James Boyes");
  for (const i of [0, 1, 2, 3, 4, 5, 7, 10, 11, 15, 17, 18]) {
    const copy = [...row];
    copy[i] = i === 2 || i === 3 ? "North Carolina Courage" : "other";
    expect(scoutingPortrait(copy)).toBeNull();
  }
  expect(scoutingPortrait(null)).toBeNull();
  row[20] = { generatedDatasetVersion: "replacement-dataset" };
  expect(scoutingPortrait(row)).toBeNull();
});
