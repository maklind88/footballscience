export async function enableSelectablePlatformTheme(page) {
  // Exercise the retained theme implementation without enabling a Live override.
  await page.route((url) => url.pathname === "/" || url.pathname === "/index.html", async (route) => {
    if (!route.request().isNavigationRequest()) return route.continue();
    const response = await route.fetch();
    const original = await response.text();
    const body = original.replace('data-platform-theme-policy="light-only"', 'data-platform-theme-policy="selectable"');
    if (body === original) throw new Error("The platform theme policy is missing from the QA document.");
    await route.fulfill({ response, body });
  });
}
