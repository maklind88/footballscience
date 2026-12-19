import { readFile, readdir } from "node:fs/promises";
import { join, posix, sep } from "node:path";
import { rollup } from "@rollup/wasm-node";

// Only the hashed aliases of these public entry points may be combined.
// Shared dependencies must keep their own URL and module instance.
const entries = [
  "admin/index.mjs",
  "exercise-library/index.mjs",
  "platform/coach-tools.mjs",
  "session-planner/session-planner-tactical-controller.mjs",
  "set-pieces-room/index.mjs",
].map(file => "/src/modules/" + file);

export function staticReferences(source) {
  const references = source.toString().matchAll(/\b(?:from|import)\s*["'](\.\.?\/[^"'\r\n]+\.m?js(?:\?[^"'\r\n]+)?)["']/g);
  return new Set(Array.from(references, match => match[1]));
}

function privateBranch(entry, sources) {
  const group = new Set([entry]);
  const folder = posix.dirname(entry);
  for (const path of group) {
    const source = sources.get(path).toString();
    if (/\bimport\s*[.(]/.test(source)) return new Set();
    for (const reference of staticReferences(source)) {
      const child = posix.resolve(folder, reference);
      if (posix.dirname(child) === folder && sources.has(child)) group.add(child);
    }
  }
  return group;
}

// Include lazy consumers in the check. If any file is also requested from
// outside its group, keep that file and its own imports as native modules.
async function sharedConsumers(directory, sources, candidates) {
  const consumers = new Map();
  const paths = await readdir(join(directory, "src"), { recursive: true });
  const roots = (await readdir(directory)).filter(name => /\.m?js$/.test(name));
  for (const path of [...roots.map(name => "/" + name), ...paths.map(name => "/src/" + name.split(sep).join("/"))]) {
    if (!/\.m?js$/.test(path) || path.startsWith("/src/vendor/")) continue;
    const text = (sources.get(path) ?? await readFile(join(directory, path))).toString();
    const refs = text.matchAll(/["'\x60]((?:\.{0,2}\/|src\/)[\w./-]+\.m?js)(?:[?#][^"'\x60]*)?["'\x60]/g);
    for (const [, specifier] of refs) {
      const child = posix.resolve(posix.dirname(path), specifier);
      if (!candidates.has(child)) continue;
      if (!consumers.has(child)) consumers.set(child, new Set());
      consumers.get(child).add(path);
    }
  }
  return consumers;
}

async function combine(entry, group, sources) {
  // Use an in-memory graph. Do not resolve packages, read new files or
  // transform lazy imports. All group members share the entry's directory.
  let warning;
  const bundle = await rollup({
    input: entry,
    treeshake: false,
    onwarn(issue) { warning = issue.code; },
    plugins: [{
      name: "startup-sources",
      resolveId(reference, importer) {
        if (!importer) return entry;
        const path = posix.resolve(posix.dirname(importer), reference);
        return group.has(path) ? path : { id: reference, external: true };
      },
      load(path) { return sources.get(path).toString(); },
    }],
  });
  try {
    const { output } = await bundle.generate({ format: "es" });
    if (warning) {
      console.warn("Keeping native modules for", entry, warning);
      return;
    }
    const [chunk] = output;
    if (output.length !== 1 || chunk.type !== "chunk" || chunk.dynamicImports.length) return;
    sources.set(entry, Buffer.from(chunk.code));
    for (const child of Object.keys(chunk.modules)) {
      if (child !== entry) sources.delete(child);
    }
  } finally {
    await bundle.close();
  }
}

export async function groupStartupModules(directory, sources) {
  const roots = entries.filter(entry => sources.has(entry));
  if (!roots.length) return;
  const groups = roots.map(entry => privateBranch(entry, sources));
  const consumers = await sharedConsumers(directory, sources, new Set(groups.flatMap(group => [...group])));
  for (const [index, group] of groups.entries()) {
    const entry = roots[index];
    let previousSize;
    do {
      previousSize = group.size;
      for (const path of group) {
        if (path === entry) continue;
        const parents = consumers.get(path);
        if (!parents || [...parents].some(parent => !group.has(parent))) group.delete(path);
      }
    } while (group.size !== previousSize);
    if (group.size > 1) await combine(entry, group, sources);
  }
}
