import { test, expect } from "@playwright/test";

const date = "2027-01-03";
const themeMenu = page => page.getByLabel("Open slide theme picker", { exact: true });
const stage = page => page.locator("[data-presentation-stage] > .presentation-slide");
const button = (page, name) => page.getByRole("button", { name, exact: true });

function sample() {
  const text = (id, value, x, y, width, height, fontSize, textColor) =>
    ({ id, kind: "text", text: value, x, y, width, height, fontSize, textColor });
  const shape = (id, x, y, width, height, fillColor, type = "rect", opacity = 100) =>
    ({ id, type, x, y, width, height, opacity, fillColor, strokeColor: fillColor, strokeWidth: 0 });
  const explicit = textColor => ({ textColor, textColorExplicit: true });
  return {
    slideOrder: ["cover", "agenda", "review"],
    infoSlides: [
      { id: "agenda", layout: "bullets", title: "Agenda", body: "Staff meeting" },
      { id: "review", layout: "blank", canvasOnly: true, precisionCanvas: true, title: "Review" },
    ],
    textFieldStyles: {
      cover: { "cover.title": explicit("#10283f") },
      agenda: { "info.title": explicit("#ffffff"), "info.body": {
        ...explicit("#111827"), runs: [{ start: 0, end: 5, textColor: "#066857", fontWeight: "700" }],
      } },
      review: {
        "textbox.title.text": { ...explicit("#10283f"), fontWeight: "700" },
        "textbox.left.text": { ...explicit("#076857"), fontWeight: "700" },
        "textbox.right.text": { ...explicit("#1c52ae"), fontWeight: "700" },
        "textbox.point.text": { ...explicit("#10283f"), fontWeight: "500",
          motion: [{ effect: "fade-in", duration: 500, trigger: "click" }],
          runs: [{ start: 0, end: 5, textColor: "#10283f", fontWeight: "800" },
            { start: 23, end: 28, textColor: "#dc2626", fontWeight: "700" }] },
      },
    },
    textBoxes: { review: [
      text("title", "Staff feedback", 5, 9, 80, 14, 52, "#10283f"),
      text("left", "What worked well", 7, 32, 38, 9, 29, "#076857"),
      text("right", "What can improve", 54, 32, 38, 9, 29, "#1c52ae"),
      text("point", "Share decisions before lunch", 9, 48, 38, 9, 23, "#10283f"),
      text("body", "Confirm the next step", 54, 48, 38, 9, 23, "#ffffff"),
      text("note", "Follow up", 7, 69, 80, 9, 24, "#0c6549"),
    ] },
    shapes: { review: [
      shape("paper", 5, 29, 43, 33, "#ffffff"),
      shape("right", 52, 29, 43, 33, "#f7faff", "rect", 90),
      shape("line", 7, 44, 38, .16, "#cbd5e1"),
      shape("bullet", 7, 52, .65, 1.15, "#076857"),
      shape("strip", 5, 68, 90, 11, "#dbeee9"),
    ] },
  };
}

async function open(page) {
  await page.setViewportSize({ width: 1470, height: 763 });
  await page.route("**/contrast-test", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><link rel="stylesheet" href="/platform-team-logo.css"><body></body>',
  }));
  await page.goto("/contrast-test");
  await page.evaluate(async ({ date, deck }) => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey: key } =
      await import("/src/modules/presentation-mode/index.mjs");
    const renderer = window.slideRenderer = createPresentationModeRenderer();
    const draw = renderer.renderActiveSlide;
    renderer.renderActiveSlide = model => {
      const html = draw(model);
      if (model.weekThumbnail && model.slides[0].id === "review") window.previewHTML = html;
      return html;
    };
    let saved = { meetingDecks: { technical: { [date]: deck } } };
    const controller = window.testMeeting = createPresentationModeController({
      documentRef: document, win: window, renderer, getTodayValue: () => date,
      getTeamName: () => "North Carolina Courage",
      getTeamLogoUrl: () => "/assets/team-logos/north-carolina-courage.svg",
      readJson: (name, fallback) => name === key ? structuredClone(saved) : fallback,
      writeJson: (name, value) => { if (name === key) saved = structuredClone(value); },
    });
    controller.bindInteractions();
    controller.open(date, "technical", { slideId: "review" });
  }, { date, deck: sample() });
  await expect(stage(page)).toHaveAttribute("data-presentation-slide-id", "review");
}

function ratio(a, b) {
  const luminance = rgb => rgb.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    .reduce((acc, v, i) => acc + v * [.2126, .7152, .0722][i], .05);
  const relative = luminance(a) / luminance(b);
  return Math.max(relative, 1 / relative);
}

// Measure the colors used by the browser, not just the theme's advertised tokens.
async function measure(slide) {
  return slide.evaluate(el => {
    const toRgb = css => css.match(/\d+/g).map(Number).slice(0, 3);
    const token = name => getComputedStyle(el).getPropertyValue("--presentation-" + name).trim()
      .slice(1).match(/../g).map(c => parseInt(c, 16));
    const ink = field => toRgb(getComputedStyle(field).color);
    const backdrop = (id, canvas) => {
      if (!id) return canvas;
      const style = getComputedStyle(el.querySelector('[data-presentation-shape-id="' + id + '"]'));
      return toRgb(style.backgroundColor).map((v, i) => v * style.opacity + canvas[i] * (1 - style.opacity));
    };
    const fields = {};
    for (const [id, panel] of Object.entries({ title: "", left: "paper", right: "right", point: "paper", body: "right", note: "strip" })) {
      const box = el.querySelector('.presentation-free-text-box[data-presentation-text-box-id="' + id + '"]');
      fields[id] = { text: ink(box), runs: [...box.querySelectorAll("[data-presentation-run]")].map(ink),
        surfaces: ["slide-bg", "slide-tint"].map(t => backdrop(panel, token(t))) };
    }
    return { fields, foreground: token("slide-text"), tone: el.dataset.themeTone,
      bullet: backdrop("bullet", token("slide-bg")) };
  });
}

function verify({ fields, foreground, tone, bullet }, name) {
  expect(fields.title.text, name).toEqual(foreground);
  expect(fields.left.text, name).not.toEqual(fields.right.text);
  expect(bullet).toEqual(fields.left.text);
  expect(fields.point.runs, name).toHaveLength(2);
  const [r, g, b] = fields.point.runs[1];
  expect(r, name).toBeGreaterThan(Math.max(g, b) + 40);
  for (const [key, { text, runs, surfaces }] of Object.entries(fields)) {
    for (const bg of surfaces) {
      if (tone === "dark") expect(Math.max(...bg), name).toBeLessThan(145);
      for (const ink of [text, ...runs]) expect(ratio(ink, bg), name + " " + key).toBeGreaterThanOrEqual(4.5);
    }
  }
}

test("All fourteen themes adapt canvas panels, manual and inline colors identically in preview, editor and audience", async ({ page }) => {
  await open(page);
  const saved = () => page.evaluate(() => window.testMeeting.getDeckForDate());
  const original = await saved();
  const preview = page.locator(".presentation-theme-preview[data-ready]");
  await themeMenu(page).click();
  await page.locator('[data-theme-scope="all"]').click();
  for (const family of ["Featured", "Dark", "Light"]) {
    await button(page, family).click();
    const cards = page.locator("[data-presentation-theme-preset]:visible");
    const ids = await cards.evaluateAll(nodes => nodes.map(el => el.dataset.presentationThemePreset));
    expect(ids).toHaveLength(family === "Dark" ? 6 : 4);
    for (const name of ids) {
      const card = page.locator('[data-presentation-theme-preset="' + name + '"]');
      await card.hover();
      await expect(preview).toHaveAttribute("data-preview-theme", name);
      const shown = await page.evaluate(() => window.previewHTML);
      if (family === "Featured" || ["classic", "blueprint", "clean", "recovery"].includes(name)) {
        const path = test.info().outputPath(name + ".png");
        await preview.screenshot({ path });
        await test.info().attach(name, { path, contentType: "image/png" });
      }
      await card.click();
      await expect(stage(page)).toHaveClass(new RegExp("is-theme-" + name));
      const editor = await measure(stage(page));
      verify(editor, name);
      const featuredTone = ["graphite", "club-dark"].includes(name) ? "dark" : "light";
      expect(editor.tone).toBe(family === "Featured" ? featuredTone : family.toLowerCase());
      const html = await page.evaluate(() => window.slideRenderer.renderActiveSlide({
        ...window.testMeeting.buildModel(), presenting: true,
      }));
      expect(html).toBe(shown);
      await page.evaluate(html => {
        const node = document.createElement("div");
        node.className = "presentation-mode-shell is-presenting";
        node.id = "audience";
        node.innerHTML = '<div class="presentation-stage">' + html + '</div>';
        document.body.append(node);
      }, html);
      expect(await measure(page.locator("#audience .presentation-slide"))).toEqual(editor);
      await page.locator("#audience").evaluate(el => el.remove());
    }
  }
  const final = await saved();
  expect(final.textFieldStyles).toEqual(original.textFieldStyles);
  expect(final.shapes).toEqual(original.shapes);
  expect(final.textBoxes).toEqual(original.textBoxes);
  await page.keyboard.press("Escape");
  await button(page, "Undo").click();
  expect((await saved()).slideStyles.review.theme).toBe("recovery");
  await page.getByLabel("Go to Agenda", { exact: true }).click();
  const native = stage(page).locator(".presentation-info-title");
  await expect(native).toHaveCSS("color", "rgb(52, 39, 40)");
  await expect(stage(page).locator(".presentation-info-body [data-presentation-run]")).toHaveCSS("color", "rgb(145, 67, 51)");
  await page.getByLabel("Go to Cover", { exact: true }).click();
  await expect(page.getByLabel("Cover title", { exact: true })).toHaveCSS("color", "rgb(52, 39, 40)");
});

test("A readable manual word color stays exact in its palette and adapts again when themes change", async ({ page }) => {
  await open(page);
  const field = stage(page).locator('[data-presentation-text-field="textbox.title.text"]');
  const word = field.locator("[data-presentation-run]");
  async function choose(family, name) {
    await themeMenu(page).click();
    await button(page, family).click();
    await button(page, "Use " + name + " theme").click();
    await page.keyboard.press("Escape");
  }
  await choose("Light", "Clean Light");
  await field.focus();
  await field.evaluate(el => getSelection().setBaseAndExtent(el.firstChild, 0, el.firstChild, 5));
  await button(page, "Blue text").click();
  await expect(word).toHaveText("Staff");
  await expect(word).toHaveCSS("color", "rgb(37, 99, 235)");
  await expect(field).toHaveCSS("color", "rgb(32, 35, 34)");
  await choose("Dark", "Film Room");
  await expect(word).toHaveCSS("color", "rgb(169, 217, 207)");
  await expect(field).toHaveCSS("color", "rgb(252, 246, 231)");
  await button(page, "Undo").click();
  await expect(word).toHaveCSS("color", "rgb(37, 99, 235)");
  await expect(field).toHaveText("Staff feedback");
  await choose("Dark", "Club Dark");
  await field.focus();
  await field.evaluate(el => getSelection().setBaseAndExtent(el.firstChild.firstChild, 0, el.firstChild.firstChild, 5));
  await page.getByLabel("Color", { exact: true }).click();
  const color = page.locator(".presentation-color-library");
  await expect(color.locator("[data-color-hex]")).toHaveValue("#9DC9F6");
  await color.getByRole("button", { name: "Black #000000", exact: true }).click();
  await expect(color.getByRole("status")).toContainText("adjusted for contrast");
  const actual = await word.evaluate(el => getComputedStyle(el).color.match(/\d+/g).map(Number));
  expect(ratio(actual, [16, 36, 33])).toBeGreaterThanOrEqual(4.5);
  await expect(color.locator("[data-color-hex]")).toHaveValue("#" + actual.map(n => n.toString(16).padStart(2, "0")).join("").toUpperCase());
});

test("Legacy dark and custom themes respect solid colored shapes and translucent overlays", async ({ page }) => {
  await open(page);
  const result = await page.evaluate(async () => {
    const { presentationThemeStyle } = await import("/src/modules/presentation-mode/presentation-mode-themes.mjs");
    const { slideForDisplay } = await import("/src/modules/presentation-mode/presentation-theme-contrast.mjs");
    const model = window.testMeeting.buildModel();
    const rgb = hex => hex.slice(1).match(/../g).map(s => parseInt(s, 16));
    const box = { id: "heading", kind: "text", text: "Review", x: 15, y: 25, width: 30, height: 9, textColor: "#10283f" };
    const frame = { id: "panel", type: "rect", x: 10, y: 20, width: 40, height: 20 };
    return [{ theme: "classic" }, presentationThemeStyle({ backgroundColor: "#f2f4f7", textColor: "#ffffff" }),
      presentationThemeStyle({ backgroundColor: "#111524", textColor: "#10283f" })].map(style => {
      const slide = {
        id: "review", type: "info", infoSlide: { layout: "blank", canvasOnly: true }, style,
        shapes: [{ ...frame, fillColor: "#ffd11a", opacity: 100 },
          { ...frame, id: "overlay", fillColor: "#000000", opacity: 15 }],
        textBoxes: [box, { ...box, id: "outside", x: 58 }],
        textFieldStyles: { "textbox.heading.text": { textColor: "#ffffff", textColorExplicit: true,
          runs: [{ start: 0, end: 3, textColor: "#fff777" }] } },
      };
      const display = slideForDisplay(slide);
      const inner = display.textFieldStyles["textbox.heading.text"];
      const single = window.slideRenderer.renderInfoSlide(model, slide);
      const whole = window.slideRenderer.renderActiveSlide({ ...model, slides: [slide], slideIndex: 0 });
      return { equal: single === whole, unmodified: slide.textFieldStyles["textbox.heading.text"].textColor,
        panel: display.shapes[0].fillColor, text: rgb(inner.textColor), run: rgb(inner.runs[0].textColor),
        outer: rgb(display.textFieldStyles["textbox.outside.text"].textColor), bg: rgb(display.style.backgroundColor) };
    });
  });
  for (const { equal, unmodified, panel, text, run, outer, bg } of result) {
    expect(equal).toBe(true);
    expect(unmodified).toBe("#ffffff");
    expect(panel).toBe("#ffd11a");
    for (const color of [text, run]) expect(ratio(color, [217, 178, 22])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(outer, bg)).toBeGreaterThanOrEqual(4.5);
  }
});
