import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Scouting preview proof is exact-SHA, staging-only, and legacy-payload-free", () => {
  const workflow = read(".github/workflows/staging-smoke.yml");
  const exporter = read("scripts/export-scouting-preview-qa-env.mjs");
  const config = read("qa/scouting-server-preview.playwright.config.mjs");
  const spec = read("qa/scouting-server.preview.spec.mjs");

  expect(workflow).toContain("verify_scouting_preview:");
  expect(workflow).toContain('test "$SCOUTING_PREVIEW_EXPECTED_SHA" = "$GITHUB_SHA"');
  expect(workflow).toContain("--git-branch=\"$GITHUB_REF_NAME\"");
  expect(workflow).toContain("node scripts/export-scouting-preview-qa-env.mjs");
  expect(workflow).toContain("qa/scouting-server-preview.playwright.config.mjs");
  expect(workflow).toContain("VERCEL_OIDC_TOKEN: ${{ inputs.verify_scouting_preview && env.SCOUTING_PREVIEW_OIDC_TOKEN || '' }}");
  expect(workflow).toContain("npm run qa:staging:required");

  expect(exporter).toContain('env.SUPABASE_PROJECT_REF !== "pokrksgempkuraueglpu"');
  expect(exporter).toContain('env.SCOUTING_STORAGE_MODE !== "database"');
  expect(exporter).toContain("SCOUTING_PREVIEW_OIDC_TOKEN<<");
  expect(config).toContain("scouting-server\\.preview\\.spec\\.mjs");

  expect(spec).toContain('"https://footballscience.xyz"');
  expect(spec).toContain('"https://bustidorxevacosqhkcz.supabase.co"');
  expect(spec).toContain('return route.abort("blockedbyclient")');
  expect(spec).toContain('readMode: "versioned", rowCount: 24_351, metricCount: 100');
  expect(spec).toContain("scouting-import-data\\.js");
  expect(spec).toContain('expect(proof.database.payload.source).toBe("api")');
  expect(spec).toContain("expect(proof.database.payload.records).toHaveLength(50)");
  expect(spec).toContain("expect(proof.database.bytes).toBeLessThan(2_000_000)");
});
