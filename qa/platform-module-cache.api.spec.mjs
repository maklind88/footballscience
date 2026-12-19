import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildStartupModules } from "../scripts/lib/build-startup-modules.mjs";

test("startup aliases follow public static imports and invalidate only changed files", async ({}, testInfo) => {
  const first = "/src/core/first.mjs", child = "/src/core/child.js";
  const build = async (id, body) => {
    const root = testInfo.outputPath(id);
    await mkdir(join(root, "src/core"), { recursive: true });
    await mkdir(join(root, "src/modules/leaderboard"), { recursive: true });
    const files = {
      "/app-runtime.js": 'import "./src/core/first.mjs"; import("./src/core/later.js"); import "./src/modules/leaderboard/ui.mjs";',
      [first]: 'export { value } from "./child.js";',
      [child]: body,
      "/src/modules/leaderboard/ui.mjs": 'import "../../core/first.mjs";',
    };
    for (const [path, text] of Object.entries(files)) await writeFile(join(root, path), text);
    const result = await buildStartupModules(root, id);
    expect(result.buildId).toBe(id);
    expect(Object.keys(result.files).sort()).toEqual([child, first]);
    for (const [path, hash] of Object.entries(result.files)) {
      expect(hash).toBe(createHash("sha256").update(files[path]).digest("hex"));
      const alias = path.replace(/(\.m?js)$/, ".fs-" + hash + "$1");
      for (const file of [path, alias]) expect(await readFile(join(root, file), "utf8")).toBe(files[path]);
    }
    return result.files;
  };
  const a = await build("one", "export const value = 1;");
  const b = await build("two", "export const value = 2;");
  expect(a[first]).toBe(b[first]);
  expect(a[child]).not.toBe(b[child]);
});
