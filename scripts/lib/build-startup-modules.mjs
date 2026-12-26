import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { groupStartupModules, staticReferences } from "./build-startup-groups.mjs";

const modulePath = /^\/src\/(?:[\w-]+\/)*[\w.-]+\.m?js$/;
const noStore = /^\/src\/modules\/leaderboard\//;

// Keep the existing public cache aliases for tools that left the startup
// graph. Do not fetch them on unrelated pages or follow arbitrary imports.
const onDemand = [
  ["/src/modules/squad/squad-idp-status-feed.mjs", "/src/modules/idp/idp-actions.mjs"],
  ["/src/modules/medical/medical-runtime-bindings.mjs", "/src/modules/medical/medical-field-editor.mjs"],
];

async function collectStaticImports(directory, sources, pending) {
  for (const specifier of pending) {
    if (sources.has(specifier)) continue;
    const [path] = specifier.split("?");
    if (path !== "/app-runtime.js" && !modulePath.test(path)) continue;
    const source = await readFile(join(directory, path));
    for (const reference of staticReferences(source)) {
      pending.add(posix.resolve(posix.dirname(path), reference));
    }
    if (!modulePath.test(specifier) || noStore.test(path)) continue;
    sources.set(path, source);
  }
}

export async function buildStartupModules(directory, buildId) {
  const files = {};
  const sources = new Map();
  await collectStaticImports(directory, sources, new Set(["/app-runtime.js"]));
  const startup = new Set(sources.keys());
  const tools = onDemand.filter(([owner]) => startup.has(owner)).map(([, tool]) => tool);
  await collectStaticImports(directory, sources, new Set(tools));
  await groupStartupModules(directory, sources);
  const branches = [];
  for (const [path, source] of sources) {
    const children = staticReferences(source);
    // Reuse static presentation imports without promoting them ahead of the active workspace.
    if (startup.has(path) && children.size >= 4 && !path.startsWith("/src/modules/presentation-mode/")) {
      branches.push({ path, count: children.size, bytes: source.length });
    }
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
