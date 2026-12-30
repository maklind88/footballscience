import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../../", import.meta.url));
const output = join(here, ".vercel/output");
const staticPath = join(output, "static");
const functions = ["session", "checkins", "account", "photo", "nutrition"];
const source = "src/modules/performance/";

await rm(output, { force: true, recursive: true });
await mkdir(join(staticPath, "assets"), { recursive: true });
const html = await readFile(join(root, source, "rpe-response.html"), "utf8");
await writeFile(join(staticPath, "index.html"), html.replace('<html lang="en">', '<html lang="en" data-player-app="standalone">')
  .replaceAll(`/${source}rpe-response.`, "/player.")
  .replace("/player.mjs", "/player.js"));
await cp(join(root, source, "rpe-response.css"), join(staticPath, "player.css"));
await cp(join(root, source, "player-nutrition.css"), join(staticPath, "player-nutrition.css"));
await cp(join(root, "assets/football-science-mark.png"), join(staticPath, "assets/football-science-mark.png"));
await build({
  entryPoints: [join(root, source, "rpe-response.mjs")],
  outfile: join(staticPath, "player.js"),
  bundle: true,
  format: "esm",
  target: "es2023",
});

for (const name of functions) {
  const dir = join(output, "functions/api", `${name}.func`);
  await mkdir(dir, { recursive: true });
  await build({
    entryPoints: [join(here, "server", `${name}.cjs`)],
    outfile: join(dir, "index.cjs"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node24",
  });
  await writeFile(join(dir, ".vc-config.json"), JSON.stringify({
    runtime: "nodejs24.x", handler: "index.cjs", launcherType: "Nodejs", maxDuration: 40,
  }));
}

await writeFile(join(output, "config.json"), JSON.stringify({
  version: 3,
  routes: [
    { src: "/(.*)", continue: true, headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    } },
    { src: "/", dest: "/index.html" },
    ...functions.map((name) => ({ src: `/api/${name}`, dest: `/api/${name}` })),
    { handle: "filesystem" },
  ],
}, null, 2) + "\n");
console.log("Built the standalone player app.");
