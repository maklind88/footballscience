import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, posix } from "node:path";

const modulePath = /^\/src\/(?:[\w-]+\/)*[\w.-]+\.m?js$/;
const noStore = /^\/src\/modules\/(?:leaderboard|presentation-mode)\//;

// Follow only static relative imports used on every start. An unrecognised
// import stays on the ordinary revalidating URL, as do lazy workspaces.
export async function buildStartupModules(directory, buildId) {
  const pending = new Set(["/app-runtime.js"]);
  const files = {};
  for (const specifier of pending) {
    const [path] = specifier.split("?");
    if (path !== "/app-runtime.js" && !modulePath.test(path)) continue;
    const source = await readFile(join(directory, path));
    const references = source.toString("utf8").matchAll(/\b(?:from|import)\s*["'](\.\.?\/[^"'\r\n]+\.m?js(?:\?[^"'\r\n]+)?)["']/g);
    for (const [, reference] of references) {
      pending.add(posix.resolve(posix.dirname(path), reference));
    }
    if (!modulePath.test(specifier) || noStore.test(path)) continue;
    const hash = createHash("sha256").update(source).digest("hex");
    // Keep the original directory so relative imports, workers and asset URLs
    // still resolve against the same paths. Originals stay available too.
    const alias = path.replace(/(\.m?js)$/, ".fs-" + hash + "$1");
    await writeFile(join(directory, alias), source, { flag: "wx" });
    files[path] = hash;
  }
  const manifest = { buildId, files };
  await writeFile(join(directory, "platform-module-map.json"), JSON.stringify(manifest), { flag: "wx" });
  return manifest;
}
