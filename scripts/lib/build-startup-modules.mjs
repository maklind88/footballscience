import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { groupStartupModules, staticReferences } from "./build-startup-groups.mjs";

const modulePath = /^\/src\/(?:[\w-]+\/)*[\w.-]+\.m?js$/;
const noStore = /^\/src\/modules\/(?:leaderboard|presentation-mode)\//;

// Follow only static relative imports used on every start. An unrecognised
// import stays on the ordinary revalidating URL, as do lazy workspaces.
export async function buildStartupModules(directory, buildId) {
  const pending = new Set(["/app-runtime.js"]);
  const files = {};
  const sources = new Map();
  for (const specifier of pending) {
    const [path] = specifier.split("?");
    if (path !== "/app-runtime.js" && !modulePath.test(path)) continue;
    const source = await readFile(join(directory, path));
    for (const reference of staticReferences(source)) {
      pending.add(posix.resolve(posix.dirname(path), reference));
    }
    if (!modulePath.test(specifier) || noStore.test(path)) continue;
    sources.set(path, source);
  }
  await groupStartupModules(directory, sources);
  const branches = [];
  for (const [path, source] of sources) {
    const children = staticReferences(source);
    if (children.size >= 4) branches.push({ path, count: children.size, bytes: source.length });
    const hash = createHash("sha256").update(source).digest("hex");
    // Keep the original directory so relative imports, workers and asset URLs
    // still resolve against the same paths. Originals stay available too.
    const alias = path.replace(/(\.m?js)$/, ".fs-" + hash + "$1");
    await writeFile(join(directory, alias), source, { flag: "wx" });
    files[path] = hash;
  }
  // Discover high fan-out branches during profile validation. Bound the queue
  // so speculative work cannot consume the whole startup transfer budget.
  const preload = [];
  let remaining = 850_000;
  for (const branch of branches.sort((a, b) => b.count - a.count || a.bytes - b.bytes)) {
    if (branch.bytes > remaining) continue;
    preload.push(branch.path);
    remaining -= branch.bytes;
    if (preload.length === 36) break;
  }
  const manifest = { buildId, files, preload };
  await writeFile(join(directory, "platform-module-map.json"), JSON.stringify(manifest), { flag: "wx" });
  return manifest;
}
