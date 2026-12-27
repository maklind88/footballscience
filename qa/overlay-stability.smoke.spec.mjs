import { expect, test } from "@playwright/test";

async function waitForPlatform(page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator("#loginScreen")).toBeHidden();
  await page.waitForFunction(() => Boolean(window.footballScienceOverlayStability), null, { timeout: 15_000 });
}

test("nested dialogs, gestures and unsaved fields protect the shell until the last editor closes", async ({ page }) => {
  await waitForPlatform(page);
  const renders = () => page.evaluate(() => window.qaWorkspaceRenders);
  const simulateRead = () => page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", { detail: { readKeys: [] } }));
  });
  await page.evaluate(() => {
    window.qaWorkspaceRenders = 0;
    new MutationObserver(records => { window.qaWorkspaceRenders += records.length; })
      .observe(document.body, { attributeFilter: ["data-active-workspace"] });
    const el = document.createElement("section");
    el.id = "qa-wrapper";
    el.innerHTML = '<form><textarea aria-label="Draft"></textarea><button type="button">Preview</button></form>' +
      '<aside role="dialog"><button>Options</button><dialog><input aria-label="Inner"></dialog></aside>';
    document.body.append(el);
    el.querySelector("dialog").showModal();
  });
  const inner = page.getByLabel("Inner", { exact: true });
  await inner.fill("Keep focus");
  await inner.evaluate(el => el.setSelectionRange(2, 6));
  await simulateRead();
  await expect(inner).toBeFocused();
  expect(await inner.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toEqual("ep f");
  await page.evaluate(() => document.querySelector("#qa-wrapper dialog").close());
  await page.locator("#qa-wrapper aside button").focus();
  await simulateRead();
  expect(await renders()).toBe(0);
  const draft = page.locator("#qa-wrapper textarea");
  await draft.fill("Unsaved");
  await page.locator("#qa-wrapper form button").focus();
  await page.locator("#qa-wrapper aside").evaluate(el => el.remove());
  await simulateRead();
  await expect(draft).toHaveValue("Unsaved");
  expect(await renders()).toBe(0);
  await page.mouse.down();
  try {
    await page.locator("#qa-wrapper form").evaluate(el => el.reset());
    await simulateRead();
    expect(await renders()).toBe(0);
  } finally {
    await page.mouse.up();
  }
  expect(await page.evaluate(() => window.footballScienceOverlayStability.hasActiveWork())).toBe(false);
  await expect.poll(renders).toBe(1);
});

test("platform overlays keep their scroll position across rerenders", async ({ page }) => {
  await waitForPlatform(page);

  const result = await page.evaluate(async () => {
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const platformContent = document.querySelector(".platform-content");
    if (!platformContent || !window.footballScienceOverlayStability) {
      return { ok: false, reason: "platform stability hook missing" };
    }

    const spacer = document.createElement("div");
    spacer.setAttribute("data-qa-platform-scroll-spacer", "1");
    spacer.style.cssText = "height: 1400px; width: 1px;";
    platformContent.appendChild(spacer);
    await nextFrame();
    const backgroundScroller = window.footballScienceOverlayStability.getBackgroundScroller();
    const originalScrollTop = backgroundScroller.scrollTop;
    const originalScrollLeft = backgroundScroller.scrollLeft;

    const makeOverlayMarkup = () => `
      <section
        class="qa-overlay-dialog"
        data-qa-overlay-dialog
        role="dialog"
        aria-modal="true"
        aria-label="QA overlay stability"
        style="position: fixed; inset: 24px; overflow: auto; background: white; z-index: 10000;"
      >
        <button type="button">Close</button>
        <div style="height: 1600px;">
          <label>QA field <input value="focus target" /></label>
        </div>
      </section>
    `;

    try {
      backgroundScroller.scrollTop = 420;
      const lockedScrollTop = backgroundScroller.scrollTop;
      const host = document.createElement("div");
      host.setAttribute("data-qa-overlay-host", "1");
      host.innerHTML = makeOverlayMarkup();
      document.body.appendChild(host);
      window.footballScienceOverlayStability.sync();
      await nextFrame();

      const firstDialog = host.querySelector("[data-qa-overlay-dialog]");
      firstDialog.scrollTop = 640;
      firstDialog.dispatchEvent(new Event("scroll", { bubbles: true }));

      backgroundScroller.scrollTop = 0;
      window.footballScienceOverlayStability.sync();
      await nextFrame();
      const backgroundAfterForcedScroll = backgroundScroller.scrollTop;

      host.innerHTML = makeOverlayMarkup();
      await nextFrame();
      window.footballScienceOverlayStability.restore();
      const secondDialog = host.querySelector("[data-qa-overlay-dialog]");
      const dialogAfterRerender = secondDialog.scrollTop;

      host.remove();
      spacer.remove();
      window.footballScienceOverlayStability.sync();
      await nextFrame();

      backgroundScroller.scrollTop = originalScrollTop;
      backgroundScroller.scrollLeft = originalScrollLeft;
      return {
        ok: lockedScrollTop >= 300 && backgroundAfterForcedScroll === lockedScrollTop && dialogAfterRerender >= 620,
        backgroundAfterForcedScroll,
        lockedScrollTop,
        dialogAfterRerender,
      };
    } catch (error) {
      spacer.remove();
      return { ok: false, reason: error?.message || String(error) };
    }
  });

  expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
});

test("platform restores workspace scroll position when returning between workspaces", async ({ page }) => {
  await waitForPlatform(page);

  const result = await page.evaluate(async () => {
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const stability = window.footballScienceOverlayStability;
    const platformContent = document.querySelector(".platform-content");
    const triggers = Array.from(document.querySelectorAll("[data-open-workspace]"));
    const workspaceIds = Array.from(new Set(triggers.map((trigger) => trigger.dataset.openWorkspace).filter(Boolean)));
    const startWorkspaceId = workspaceIds.includes("schedule") ? "schedule" : workspaceIds.find((workspaceId) => workspaceId !== "home");
    const returnWorkspaceId = workspaceIds.find((workspaceId) => workspaceId !== startWorkspaceId) || "home";
    const openWorkspace = async (workspaceId) => {
      window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId } }));
      await nextFrame();
    };
    if (!platformContent || !stability || !startWorkspaceId || !returnWorkspaceId) {
      return { ok: false, reason: "workspace navigation test prerequisites missing" };
    }

    const originalScrollTop = stability.getBackgroundScroller()?.scrollTop || 0;
    const originalScrollLeft = stability.getBackgroundScroller()?.scrollLeft || 0;
    const spacer = document.createElement("div");
    spacer.setAttribute("data-qa-workspace-return-spacer", "1");
    spacer.style.cssText = "height: 1800px; width: 1px;";
    platformContent.appendChild(spacer);

    try {
      await openWorkspace(startWorkspaceId);
      const scroller = stability.getBackgroundScroller();
      scroller.scrollTop = 680;
      scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
      await nextFrame();

      await openWorkspace(returnWorkspaceId);
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
      await nextFrame();

      await openWorkspace(startWorkspaceId);
      await nextFrame();
      const restoredScrollTop = scroller.scrollTop;

      scroller.scrollTop = originalScrollTop;
      scroller.scrollLeft = originalScrollLeft;
      spacer.remove();
      return {
        ok: document.body.dataset.activeWorkspace === startWorkspaceId && restoredScrollTop >= 640,
        restoredScrollTop,
        startWorkspaceId,
        activeWorkspaceId: document.body.dataset.activeWorkspace,
      };
    } catch (error) {
      spacer.remove();
      return { ok: false, reason: error?.message || String(error) };
    }
  });

  expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
});
