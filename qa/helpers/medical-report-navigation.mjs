import { expect } from "@playwright/test";

export async function openMedicalReportSection(page, name) {
  const menu = page.getByRole("navigation", { name: "Medical operations tabs" });
  const history = menu.getByRole("button", { name: "History", exact: true });
  await history.click();
  if (name === "Recovery") {
    await page.getByRole("region", { name: "Medical history", exact: true })
      .getByRole("button", { name, exact: true }).click();
    await expect(page.locator('[data-medical-recovery-mode="full"]')).toBeVisible();
  }
  await expect(history).toHaveAttribute("aria-pressed", "true");
}
