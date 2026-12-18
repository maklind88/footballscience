import { expect } from "@playwright/test";

export async function openMedicalReportSection(page, name) {
  await page.getByRole("button", { name: "Reports", exact: true }).click();
  const sections = page.getByRole("navigation", { name: "Medical sections" });
  const section = sections.getByRole("button", { name, exact: true });
  await section.click();
  await expect(section).toHaveAttribute("aria-pressed", "true");
}
