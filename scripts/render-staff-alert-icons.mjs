// Run node scripts/render-staff-alert-icons.mjs after changing the in-app mark.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { staffAlertBrand } from "../src/modules/platform/staff-alert-brand.mjs";

const output = new URL("../assets/staff-alerts/", import.meta.url);
const css = await readFile(new URL("../platform-feedback.css", import.meta.url), "utf8");
const logo = await readFile(new URL("../assets/football-science-mark.png", import.meta.url));
const kinds = ["schedule", "feedback", "task", "training", "idp", "chat", "reminder"];
const browser = await chromium.launch();
try {
  // Include the topic circle and its white rim beyond the 44px logo.
  const page = await browser.newPage({
    offline: true, viewport: { width: 54, height: 54 }, deviceScaleFactor: 4,
  });
  await page.route("**/*", route => route.request().url() === "https://staff.test/assets/football-science-mark.png"
    ? route.fulfill({ contentType: "image/png", body: logo }) : route.abort());
  await mkdir(output, { recursive: true });
  for (const kind of kinds) {
    await page.setContent(`<!doctype html><base href="https://staff.test/">
      <style>${css}
        body { margin: 1px; --alert-surface: white; }
        .staff-alert-mark { display: block; }
        body > :not(.staff-alert-mark) { display: none; }
      </style><body>${staffAlertBrand(kind)}</body>`);
    const mark = page.locator(`.staff-alert-mark[data-alert-kind="${kind}"]`);
    await mark.locator("img").evaluate(image => image.decode());
    await mark.locator("svg").waitFor({ state: "visible" });
    const png = await page.screenshot({ omitBackground: true });
    await writeFile(new URL(kind + ".png", output), png);
  }
} finally {
  await browser.close();
}
