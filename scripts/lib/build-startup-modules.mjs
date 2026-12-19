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
  const branches = [];
  for (const specifier of pending) {
    const [path] = specifier.split("?");
    if (path !== "/app-runtime.js" && !modulePath.test(path)) continue;
    const source = await readFile(join(directory, path));
    const references = source.toString("utf8").matchAll(/\b(?:from|import)\s*["'](\.\.?\/[^"'\r\n]+\.m?js(?:\?[^"'\r\n]+)?)["']/g);
    const children = new Set();
    for (const [, reference] of references) {
      children.add(reference);
      pending.add(posix.resolve(posix.dirname(path), reference));
    }
    if (!modulePath.test(specifier) || noStore.test(path)) continue;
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
