import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const folders = ["output", "outputs", ".codex/worktrees"];
const generated = ["output/pdf/report.pdf", "outputs/run/analysis.csv", ".codex/worktrees/job/src/preview.mjs"];
const source = ["src/outputs/example.mjs", "src/output/result.mjs", "src/worker.mjs", "index.html"];

// A developer's local info/exclude must never make a missing repository rule pass.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
function git(cwd, args, input) {
  return execFileSync("git", args, { cwd, env, input, encoding: "utf8" }).trim();
}

test("generated reports and nested worktrees cannot silently become tracked files", () => {
  // The Actions container runs as a different uid from the checkout owner.
  // Scope trust to this one command and the runner's own workspace only.
  const checkout = resolve(root);
  const runnerCheckout = env.GITHUB_ACTIONS === "true" && env.GITHUB_WORKSPACE &&
    resolve(env.GITHUB_WORKSPACE) === checkout;
  const args = runnerCheckout ? ["-c", "safe.directory=" + checkout] : [];
  expect(git(root, [...args, "ls-files", "--", ...folders])).toBe("");
});

for (const name of [".gitignore", ".vercelignore"]) {
  test(`${name} excludes only root result directories and nested checkouts for these samples`, () => {
    const rules = readFileSync(join(root, name), "utf8");
    for (const folder of folders) expect(rules.split(/\r?\n/)).toContain(`/${folder}/`);

    // Exercise the shared, root-anchored pattern syntax with real Git in an empty repo.
    const dir = mkdtempSync(join(tmpdir(), "fs-output-policy-"));
    try {
      git(dir, ["init", "--quiet", "--template="]);
      writeFileSync(join(dir, ".gitignore"), rules);
      const paths = [...generated, ...source].join("\n") + "\n";
      const ignored = git(dir, ["-c", "core.excludesFile=", "check-ignore", "--no-index", "--stdin"], paths);
      expect(ignored.split(/\r?\n/)).toEqual(generated);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
