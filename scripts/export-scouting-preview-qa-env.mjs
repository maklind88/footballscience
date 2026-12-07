import fs from "node:fs";

const envFile = ".vercel/.env.scouting-preview.local";
const outputFile = process.env.GITHUB_ENV;

function parseEnv(source = "") {
  const result = {};
  for (const line of String(source).split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;
    try {
      result[match[1]] = JSON.parse(match[2]);
    } catch {
      result[match[1]] = match[2];
    }
  }
  return result;
}

if (!outputFile || !fs.existsSync(envFile)) {
  throw new Error("Scouting preview QA requires a pulled Vercel preview environment.");
}

const env = parseEnv(fs.readFileSync(envFile, "utf8"));
if (env.SUPABASE_PROJECT_REF !== "pokrksgempkuraueglpu"
  || env.SCOUTING_STORAGE_MODE !== "database"
  || !env.VERCEL_OIDC_TOKEN) {
  throw new Error("Scouting preview QA requires the isolated staging database and versioned read mode.");
}

const marker = `SCOUTING_PREVIEW_OIDC_${Date.now()}`;
fs.appendFileSync(outputFile, `SCOUTING_PREVIEW_OIDC_TOKEN<<${marker}\n${env.VERCEL_OIDC_TOKEN}\n${marker}\n`);
console.log("Scouting preview QA environment: isolated and database-backed.");
