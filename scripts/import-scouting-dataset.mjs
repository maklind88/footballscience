import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";
import {
  buildServerScoutingDatabase,
  importScoutingDataset,
  loadBundledScoutingDatabase,
  sha256File,
  validateBundledScoutingDatabase,
} from "./lib/scouting-dataset-import.mjs";

const require = createRequire(import.meta.url);

function parseArgs(argv) {
  return Object.fromEntries(argv.map((argument) => {
    const [key, ...parts] = argument.replace(/^--/, "").split("=");
    return [key, parts.length ? parts.join("=") : true];
  }));
}

function projectRefFromUrl(value = "") {
  try {
    return new URL(value).hostname.split(".")[0] || "";
  } catch {
    return "";
  }
}

function assertRemoteGuard(args, config) {
  const target = String(args.target || "").toLowerCase();
  const expectedProjectRef = String(args["expected-project-ref"] || "").trim();
  const actualProjectRef = String(process.env.SUPABASE_PROJECT_REF || projectRefFromUrl(config.url)).trim();
  if (!args.stage && !args.publish) return;
  if (!target || !["staging", "production"].includes(target)) {
    throw new Error("Remote imports require --target=staging or --target=production.");
  }
  if (!expectedProjectRef || expectedProjectRef !== actualProjectRef) {
    throw new Error("Remote imports require an exact --expected-project-ref match.");
  }
  if (target === "production" && String(args["confirm-production"] || "") !== actualProjectRef) {
    throw new Error("Production imports require --confirm-production=<project-ref>.");
  }
}

const args = parseArgs(process.argv.slice(2));
const root = process.cwd();
const dataPath = path.resolve(root, String(args.data || "scouting-import-data.js"));
const sourcePath = path.resolve(String(args.source || "/Users/maklind/Desktop/Womens Football (Stats).xlsx"));
const bundled = await loadBundledScoutingDatabase(dataPath);
const localValidation = validateBundledScoutingDatabase(bundled);
const sourceChecksumSha256 = await sha256File(sourcePath);
const sourceFileName = path.basename(sourcePath);
const database = buildServerScoutingDatabase(bundled, { sourceFileName, sourceChecksumSha256 });

console.log(JSON.stringify({
  mode: args.publish ? "publish" : args.stage ? "stage" : "check",
  version: localValidation.version,
  rowCount: localValidation.rowCount,
  metricCount: localValidation.metricCount,
  sourceFileName,
  sourceChecksumSha256,
}, null, 2));

if (!args.stage && !args.publish) process.exit(0);

process.env.SCOUTING_STORAGE_MODE = "database";
const { readConfig } = require("../api/_lib/supabase-admin.js");
const { _private: scoutingDatabase } = require("../api/_lib/scouting-database.js");
const config = readConfig();
assertRemoteGuard(args, config);
const actorId = String(args["actor-id"] || process.env.SCOUTING_IMPORT_ACTOR_ID || "").trim();
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(actorId)) {
  throw new Error("A valid --actor-id or SCOUTING_IMPORT_ACTOR_ID is required.");
}
if (!config.url || !config.serviceRoleKey) {
  throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY/SUPABASE_SERVICE_ROLE_KEY are required.");
}

const sourceBytes = await fs.readFile(sourcePath);
const result = await importScoutingDataset({
  actor: { id: actorId, role: "admin" },
  database,
  sourceFile: sourceFileName,
  sourceBytes,
  sourceChecksumSha256,
  service: scoutingDatabase.getScoutingDatasetImportService(),
  storageConfig: config,
  publish: Boolean(args.publish),
  onProgress: ({ completed, total }) => {
    if (completed === total || completed === 1 || completed % 25 === 0) {
      console.log(`Staged ${completed}/${total} chunks.`);
    }
  },
});

console.log(JSON.stringify(result, null, 2));

