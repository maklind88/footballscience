import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const load = name => readFile(new URL("../supabase/templates/" + name, import.meta.url), "utf8");
const site = "https://footballscience.xyz";
const sample = "01234567";
const player = "https://player.footballscience.xyz/?setup=1";

// Check both branches of the shared template without sending any mail.
// This intentionally rejects any new template syntax until it is reviewed.
function render(template, destination) {
  const marker = '{{ if eq .RedirectTo "' + player + '" }}';
  expect(template.startsWith(marker)).toBeTruthy();
  expect(template.trimEnd().endsWith("{{ end }}")).toBeTruthy();
  const variants = template.trimEnd().slice(marker.length, -"{{ end }}".length).split("{{ else }}");
  expect(variants).toHaveLength(2);
  return variants[destination === player ? 0 : 1];
}

test("Player setup keeps its own subject and original activation link", async () => {
  expect(render(await load("staff-recovery-subject.txt"), player)).toBe("Reset Your Password");
  const body = render(await load("staff-recovery.html"), player);
  expect(body).toBe("<h2>Reset Password</h2>\n\n<p>Follow this link to reset the password for your user:</p>\n<p><a href=\"{{ .ConfirmationURL }}\">Reset Password</a></p>");
  const registration = await readFile(new URL("../apps/player/server/registration.cjs", import.meta.url), "utf8");
  expect(registration).toContain('"' + player + '"');
});

test("Staff email is readable without remote images, with only a code-free canonical destination", async ({ page }) => {
  const url = site + "/?recovery=code";
  const subject = render(await load("staff-recovery-subject.txt"), url);
  expect(subject).toBe("Your Football Science reset code");
  const html = render(await load("staff-recovery.html"), url);
  expect(html.match(/{{[^}]+}}/g)).toEqual(["{{ .Token }}"]);
  expect(html).not.toMatch(/vercel|supabase|<script|<form/i);
  await page.route("**/*", route => route.abort());
  await page.setContent(html.replace("{{ .Token }}", sample));
  expect(await page.locator("a").evaluateAll(elements => elements.map(a => a.href))).toEqual([url]);
  expect(await page.locator("img").getAttribute("src")).toBe(site + "/assets/pwa/icon-192.png");
  await expect(page.getByText("Football Science", { exact: true })).toBeVisible();
  await expect(page.getByText("Valid in Staff for 15 minutes")).toBeVisible();
  for (const width of [320, 390, 1024]) {
    await page.setViewportSize({ width, height: 750 });
    await expect(page.getByText(sample)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
