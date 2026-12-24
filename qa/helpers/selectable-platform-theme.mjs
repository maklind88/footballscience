export async function enableSelectablePlatformTheme(page) {
  // Test the real document. Explicit Auto emulates a user following the OS.
  await page.addInitScript(() => {
    const key = "football-platform-theme-mode-v1";
    if (!localStorage.getItem(key)) localStorage.setItem(key, "auto");
  });
}
