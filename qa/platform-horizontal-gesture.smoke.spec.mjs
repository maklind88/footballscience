import { expect, test } from "@playwright/test";

async function readWheelCancellation(page, deltaX, deltaY) {
  await page.evaluate(() => {
    window.qaWheelCancellation = new Promise((resolve) => {
      document.addEventListener("wheel", (event) => {
        setTimeout(() => resolve(event.defaultPrevented), 0);
      }, { capture: true, once: true, passive: true });
    });
  });
  await page.mouse.wheel(deltaX, deltaY);
  return page.evaluate(() => window.qaWheelCancellation);
}

test("platform cancels horizontal wheel overscroll and preserves scrolling and history controls", async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(() => {
    localStorage.setItem("football-workspace-hub-v3", JSON.stringify({
      activeWorkspaceId: "home",
      workspaceAccess: {
        home: { view: ["guest"], edit: ["guest"] },
        schedule: { view: ["guest"], edit: ["guest"] },
      },
    }));
  });
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady && !document.getElementById("hubShell").hidden);
  await page.evaluate(() => document.querySelector(
    "#dashboardModalRoot:not([hidden]) :is([data-dashboard-news-dismiss], [data-dashboard-tutorial-never], [data-dashboard-modal-close])",
  )?.click());
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-active-workspace", "home");
  await page.getByRole("navigation", { name: "Platform sections" }).getByRole("button", { name: "Schedule", exact: true }).click();
  await expect(body).toHaveAttribute("data-active-workspace", "schedule");

  await test.step("Block horizontal wheel input on plain content and at horizontal scroll limits", async () => {
    const root = page.locator("html");
    await expect(root).toHaveCSS("overscroll-behavior-x", "none");
    await expect(root).toHaveCSS("overscroll-behavior-y", "auto");

    await page.evaluate(() => {
      document.getElementById("hubShell").insertAdjacentHTML("beforeend", `
        <section data-testid="gesture-surfaces" style="position:fixed;top:100px;left:210px;z-index:999999;background:white">
          <div data-testid="plain-surface" style="width:180px;height:64px">Plain surface</div>
          <div data-testid="horizontal-scroll" style="width:180px;height:64px;overflow-x:auto;overflow-y:hidden">
            <div style="width:560px;height:46px">Horizontal scroll surface</div>
          </div>
          <div data-testid="vertical-scroll" style="width:180px;height:100px;overflow-x:hidden;overflow-y:auto">
            <div style="height:460px">Vertical scroll surface</div>
          </div>
        </section>
      `);
    });

    await page.getByTestId("plain-surface").hover();
    expect(await readWheelCancellation(page, 120, 0)).toBe(true);
    expect(await readWheelCancellation(page, -120, 0)).toBe(true);

    const horizontal = page.getByTestId("horizontal-scroll");
    await horizontal.hover();
    expect(await readWheelCancellation(page, -120, 0)).toBe(true);
    expect(await readWheelCancellation(page, 120, 0)).toBe(false);
    await expect.poll(() => horizontal.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    await horizontal.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
    expect(await readWheelCancellation(page, 120, 0)).toBe(true);
  });

  await test.step("Scroll vertically and preserve explicit navigation and browser history", async () => {
    const vertical = page.getByTestId("vertical-scroll");
    await vertical.hover();
    expect(await readWheelCancellation(page, 0, 120)).toBe(false);
    await expect.poll(() => vertical.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await page.getByTestId("gesture-surfaces").evaluate((element) => element.remove());

    await expect(body).toHaveAttribute("data-active-workspace", "schedule");
    await page.goBack();
    await expect(body).toHaveAttribute("data-active-workspace", "home");
    await page.goForward();
    await expect(body).toHaveAttribute("data-active-workspace", "schedule");
  });
});
