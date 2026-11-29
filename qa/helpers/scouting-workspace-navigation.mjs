export async function clickScoutingWorkspace(page) {
  const navigation = page.getByRole("navigation", { name: "Platform sections" });
  const scouting = navigation.locator('[data-open-workspace="scouting"]');
  if (!(await scouting.isVisible())) {
    await navigation.locator(".platform-nav-more-trigger").click();
  }
  await scouting.click();
}
