import { expect, test } from "@playwright/test";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

test.use({ serviceWorkers: "block" });

async function openProfile(page, baseURL, theme) {
  // Allow only static assets to leave the test double, including on a deployed build.
  const origin = new URL(baseURL).origin;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin && route.request().method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const { server } = await installStorageHealthAppFixture(page);
  await page.addLocatorHandler(page.locator('#platformInstallPromptHost [data-install-app-action="later"]'),
    button => button.click());
  await page.addInitScript(mode => localStorage.setItem("football-platform-theme-mode-v1", mode), theme);
  await page.goto("/?workspace=my-profile", { waitUntil: "domcontentloaded" });
  await waitForStorageHealthApp(page);
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", theme);
  await expect(page.locator("#profileForm")).toBeVisible();
  return server;
}

for (const [width, height, theme] of [[1470, 753, "light"], [1180, 763, "dark"], [768, 1024, "light"], [320, 650, "dark"]]) {
  test(`My Profile fits the ${theme} workspace at ${width}px and manages personal tasks`, async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height });
    await openProfile(page, baseURL, theme);
    const view = page.locator("#profileWorkspace");
    await page.screenshot({ path: info.outputPath(`profile-${width}-${theme}.png`), fullPage: true });
    const profile = view.locator("#profileForm");
    const tasks = view.locator(".profile-todo-card");
    const card = await profile.boundingBox();
    const list = await tasks.boundingBox();
    if (width >= 1180) {
      expect(list.x).toBeGreaterThan(card.x + card.width);
      expect(Math.abs(list.y - card.y)).toBeLessThan(1);
    } else {
      expect(list.y).toBeGreaterThan(card.y + card.height);
    }
    const title = profile.locator('[name="title"]');
    const initialTitle = await title.inputValue();
    await title.fill("Assistant coach");
    const discard = profile.getByRole("button", { name: "Discard" });
    await expect(discard).toBeVisible();
    const todo = view.locator("#profileTodoForm");
    await todo.locator('input[name="title"]').fill("Review individual training goals");
    await todo.locator('button[type="submit"]').click();
    await expect(view.getByText("Review individual training goals", { exact: true })).toBeVisible();
    await expect(todo.locator('input[name="title"]')).toHaveValue("");
    await expect(view.getByRole("button", { name: "Complete task" })).toBeVisible();
    await expect(title).toHaveValue("Assistant coach");
    const overflow = await view.evaluate(root => [root, ...root.querySelectorAll('form, input, button, .dashboard-task-row')]
      .filter(el => el.offsetWidth && (el.getBoundingClientRect().left < -1 || el.getBoundingClientRect().right > innerWidth + 1))
      .map(el => el.id || el.name || el.className));
    expect(overflow).toEqual([]);
    await view.getByRole("button", { name: "Complete task" }).click();
    await expect(view.getByRole("button", { name: "Reopen task" })).toBeVisible();
    await expect(title).toHaveValue("Assistant coach");
    await expect(view.locator("#platformChatDock .dashboard-chat-launcher")).toBeVisible();
    await page.screenshot({ path: info.outputPath(`editing-${width}.png`), fullPage: true });
    await discard.click();
    await expect(discard).toBeHidden();
    await expect(title).toHaveValue(initialTitle);
  });
}

test("My Profile saves staff details and manages only the signed-in user's photo", async ({ page, baseURL }, info) => {
  await page.setViewportSize({ width: 1470, height: 753 });
  const { actor } = await openProfile(page, baseURL, "light");
  const { username } = actor.user_metadata;
  const updates = [];
  await page.route("**/api/admin-users?userId=*", route => {
    expect(route.request().method()).toBe("PUT");
    expect(new URL(route.request().url()).searchParams.get("userId")).toBe(actor.id);
    const values = route.request().postDataJSON();
    updates.push(values);
    Object.assign(actor.user_metadata, values);
    return route.fulfill({ json: { ok: true, user: actor } });
  });
  const form = page.locator("#profileForm");
  const newTask = page.locator("#profileTodoForm input");
  await newTask.fill("Discuss the training schedule");
  const details = { firstName: "Robin", lastName: "Tester", team: "First team", title: "Head Coach", department: "Coaching" };
  for (const [field, value] of Object.entries(details)) await form.locator(`[name="${field}"]`).fill(value);
  await form.locator('button[type="submit"]').click();
  await expect(page.locator("#profileWorkspace").getByText("Saved.", { exact: true })).toBeVisible();
  expect(updates).toHaveLength(1);
  expect(updates[0]).toMatchObject({ ...details, email: actor.email, username });
  expect(updates[0]).not.toHaveProperty("role");
  expect(updates[0]).not.toHaveProperty("status");
  await expect(form.locator('[name="firstName"]')).toHaveValue(details.firstName);
  await expect(form.getByRole("button", { name: "Discard" })).toBeHidden();
  await expect(newTask).toHaveValue("Discuss the training schedule");
  await newTask.fill("");
  const department = form.locator('[name="department"]');
  await department.fill("In progress");
  await expect(form.locator(".platform-inline-toast")).toHaveCount(0);
  await expect(department).toHaveValue("In progress");
  await expect(department).toBeFocused();
  await expect(page.locator("#profileWorkspace #platformChatDock .dashboard-chat-launcher")).toBeVisible();
  await form.getByRole("button", { name: "Discard" }).click();
  await expect(department).toHaveValue(details.department);
  await page.screenshot({ path: info.outputPath("profile-saved.png") });

  const image = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="16" fill="navy"/></svg>';
  const url = new URL("/qa-avatar.svg", baseURL).href;
  await page.route(url, route => route.fulfill({ contentType: "image/svg+xml", body: image }));
  await page.route("**/api/profile-image", route => {
    const payload = route.request().postDataJSON();
    expect(payload.userId).toBe(actor.id);
    const uploading = route.request().method() === "POST";
    if (uploading) expect(payload.imageDataUrl).toMatch(/^data:image\//);
    else expect(route.request().method()).toBe("DELETE");
    actor.user_metadata.profileImageUrl = uploading ? url : "";
    return route.fulfill({ json: { ok: true, user: actor } });
  });
  await page.locator("#profileImageUpload").setInputFiles({ name: "qa.svg", mimeType: "image/svg+xml", buffer: Buffer.from(image) });
  const remove = page.locator("[data-profile-remove-photo]");
  await expect(remove).toBeVisible();
  await remove.click();
  await expect(remove).toHaveCount(0);
  expect(actor.user_metadata.profileImageUrl).toBe("");
});
