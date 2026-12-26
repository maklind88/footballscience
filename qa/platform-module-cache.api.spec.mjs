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

test("early hints are bounded, static, reusable branches of the current build only", async ({}, testInfo) => {
  const root = testInfo.outputPath("branches");
  await mkdir(join(root, "src/core"), { recursive: true });
  await mkdir(join(root, "src/modules/presentation-mode"), { recursive: true });
  const paths = Array.from({ length: 40 }, (_, i) => "/src/core/branch-" + i + ".mjs");
  const leaves = ["a", "b", "c", "d", "e"];
  for (const leaf of leaves) await writeFile(join(root, "src/core", leaf + ".mjs"), "export {};");
  const branch = leaves.map(leaf => 'import "./' + leaf + '.mjs";').join(" ");
  for (const path of paths) await writeFile(join(root, path), branch);
  const presentation = "/src/modules/presentation-mode/index.mjs";
  await writeFile(join(root, presentation), branch.replaceAll("./", "../../core/"));
  await writeFile(join(root, "src/core/large.mjs"), branch + " ".repeat(850001));
  await writeFile(join(root, "app-runtime.js"), [
    'import ".' + presentation + '";',
    'import "./src/core/large.mjs";', 'import("./src/core/later.mjs");',
    ...paths.map(path => 'import ".' + path + '";'),
  ].join(" "));
  const { files, preload } = await buildStartupModules(root, "test");
  expect(files[presentation]).toMatch(/^[a-f0-9]{64}$/);
  expect(preload).not.toContain(presentation);
  expect(preload).toEqual(paths.slice(0, 36));
  expect(preload.every(path => Object.hasOwn(files, path))).toBe(true);
});

test("only content-addressed presentation programs receive immutable caching", async () => {
  const { headers } = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  const policies = path => headers.filter(rule => new RegExp("^" + rule.source + "$").test(path))
    .flatMap(rule => rule.headers.filter(header => header.key === "Cache-Control").map(header => header.value));
  const folder = "/src/modules/presentation-mode/";
  const hash = "a".repeat(64);
  for (const name of ["index.mjs", "presentation-audience.html", "slide.css", "index.fs-1234.mjs",
    "index.fs-" + hash + ".json", "index.fs-" + hash + ".mjs.map", "slide.fs-" + hash + ".css"]) {
    expect(policies(folder + name), name).toEqual([expect.stringContaining("no-store")]);
  }
  for (const suffix of [".mjs", ".js"]) {
    expect(policies(folder + "index.fs-" + hash + suffix)).toEqual(["public, max-age=31536000, immutable"]);
  }
});

test("only private code is combined, with shared imports, original files and invalidation preserved", async ({}, testInfo) => {
  const entry = "/src/modules/admin/index.mjs";
  const build = async (id, value, dynamic = false) => {
    const root = testInfo.outputPath(id);
    const folder = join(root, "src/modules/admin");
    await mkdir(folder, { recursive: true });
    await writeFile(join(root, "app-runtime.js"), 'import "./src/modules/admin/index.mjs";');
    const original = 'export { item } from "./private.mjs"; export { shared } from "./shared.mjs";';
    await writeFile(join(folder, "index.mjs"), original);
    await writeFile(join(folder, "private.mjs"), "export const item = " + (dynamic ? "import.meta.url" : value) + ";");
    await writeFile(join(folder, "shared.mjs"), "export const shared = {};");
    await writeFile(join(folder, "consumer.mjs"), 'export const open = () => import("./shared.mjs");');
    const { files } = await buildStartupModules(root, id);
    const alias = join(folder, "index.fs-" + files[entry] + ".mjs");
    const bytes = await readFile(alias);
    expect(files[entry]).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(await readFile(join(folder, "index.mjs"), "utf8")).toBe(original);
    expect(files["/src/modules/admin/shared.mjs"]).toBeTruthy();
    if (dynamic) {
      expect(bytes.toString()).toBe(original);
      expect(files["/src/modules/admin/private.mjs"]).toBeTruthy();
    } else {
      expect(bytes.toString()).toContain("./shared.mjs");
      expect(files["/src/modules/admin/private.mjs"]).toBeUndefined();
      expect((await import(alias)).item).toBe(value);
      expect((await import(alias)).shared).toBe((await import(join(folder, "shared.mjs"))).shared);
    }
    return files[entry];
  };
  expect(await build("first", 1)).not.toBe(await build("updated", 2));
  await build("url-sensitive", 3, true);
});
