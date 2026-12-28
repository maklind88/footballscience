import { expect, test } from "@playwright/test";
import { sessionPlannerPlayerBoardColorOptions } from "../src/modules/session-planner/session-planner-options.mjs";
import { getTwoTeam433Position } from "../src/modules/session-planner/session-planner-player-board-formation-layout-helpers.mjs";

const date = "2027-01-05";
const sessionKey = "football-session-planner-v3";
const roles = ["GK", "LB", "CB", "CB", "RB", "6", "8", "8", "LW", "ST", "RW"];
const players = [...roles, ...roles, "ST", "GK"].map((position, i) => ({
  id: `qa-duplex-${i}`, name: `${String.fromCharCode(65 + i)} Morgan`, primaryRole: position, position,
  rosterType: "squad", countsInSquad: true, status: "available",
}));

function buildBlock(title, index) {
  // Manual positions deliberately include a high striker and a reserve gap tighter than auto-spacing.
  const left = [[25, 84], [8, 63], [19, 63], [31, 63], [42, 63], [25, 45],
    [15, 34], [35, 34], [10, 15], [25, 7], [40, 15]];
  const points = [...left, ...left.map(([x, y]) => [x + 50, y]), [75, 13], [75, 90]];
  const block = {
    id: index ? `drill-${index}` : "warm-up", title, label: index ? `Block ${index}` : "Warm Up", minutes: [10, 15, 15, 25, 25][index],
    diagram: "empty", tacticalElements: [{ id: `ball-${index}`, type: "ball", x: 35, y: 40 }],
    organization: "Play to goal.", principles: "Scan before receiving.",
    playerBoardLayoutMode: "manual", playerBoardPositions: {}, playerBoardColors: {},
  };
  players.forEach(({ id }, i) => {
    const [x, y] = points[i];
    block.playerBoardPositions[id] = { x: x + index * 0.5, y };
    block.playerBoardColors[id] = (x < 50) !== Boolean(index % 2) ? "#0066cc" : "#cc3322";
  });
  return block;
}

const blocks = ["Activation", "Technical passing", "Finishing", "Game 11v10", "Mid sized games"].map(buildBlock);

const printedBlocks = blocks.slice(1);
const readSession = page => page.evaluate(({ sessionKey, date }) =>
  JSON.parse(localStorage.getItem(sessionKey)).sessions[date], { sessionKey, date });

async function openSheet(page, drills, squad = players) {
  await page.setViewportSize({ width: 1470, height: 763 });
  await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
  await page.addInitScript(({ date, blocks, players, sessionKey }) => {
    window.print = () => {};
    const session = { id: "duplex", date, title: "Training", selectedBlockId: blocks[0].id, blocks };
    localStorage.setItem(sessionKey, JSON.stringify({ selectedDate: date, sessions: { [date]: session } }));
    const roster = { players, rosterVersion: "duplex-qa" };
    localStorage.setItem("football-player-profiles-v1", JSON.stringify({ ...roster, schemaVersion: 3, removedPlayerIds: [] }));
    localStorage.setItem("football-medical-team-v1", JSON.stringify({
      ...roster, selectedDate: date, injuryPlans: [], records: players.map(({ id }) => ({
        id: `medical-${id}`, playerId: id, date, status: "available", participation: 100, createdAt: `${date}T08:00:00Z`,
      })),
    }));
  }, { date, blocks: drills, players: squad, sessionKey });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.appReady === "true");
  await page.locator("[data-session-open-player-board]").click();
  const tokens = page.locator("[data-session-player-board-token]");
  await expect(tokens).toHaveCount(squad.length);
  const positions = await tokens.evaluateAll(nodes => Object.fromEntries(nodes.map(node => [
    node.dataset.sessionPlayerBoardToken, { x: parseFloat(node.style.left), y: parseFloat(node.style.top) },
  ])));
  expect(positions).toEqual(drills[0].playerBoardPositions);
  await page.getByRole("button", { name: "Close Player Board", exact: true }).click();
  const saved = await readSession(page);
  await page.locator("[data-session-open-print]").click();
  return { dialog: page.getByRole("dialog", { name: "Print session", exact: true }), saved };
}

async function checkBoards(sheet, sides) {
  const pages = sheet.locator(".session-print-page");
  await expect(pages).toHaveCount(sides);
  await expect(sheet).not.toContainText(/Warm Up|Activation|90 min/i);
  for (let i = 0; i < sides; i++) {
    const side = pages.nth(i);
    await expect(side.locator(".sheet-head")).toContainText("80 min");
    await expect(side.locator(".session-print-feature-block")).toHaveCount(printedBlocks.length / sides);
    await expect(side.locator(".sheet-flow .is-current")).toHaveCount(printedBlocks.length / sides);
  }
  const cards = sheet.locator(".session-print-feature-block");
  await expect(cards).toHaveCount(printedBlocks.length);
  for (const [i, block] of printedBlocks.entries()) {
    const card = cards.nth(i);
    await expect(card).toContainText(block.title);
    const board = card.locator(".session-print-player-board-mini");
    await expect(board).toBeVisible();
    const rendered = await board.evaluate(element => {
      const page = element.closest(".session-print-page").getBoundingClientRect();
      const pitch = element.getBoundingClientRect();
      return [...element.querySelectorAll(".session-print-player-token")].map(token => {
        const rect = token.getBoundingClientRect();
        const initials = token.querySelector("b").getBoundingClientRect();
        const inside = [page, pitch].every(bounds => [rect, initials].every(box =>
          box.left >= bounds.left - 1 && box.top >= bounds.top - 1 &&
          box.right <= bounds.right + 1 && box.bottom <= bounds.bottom + 1));
        const anchored = Math.abs(rect.left + rect.width / 2 - pitch.left - pitch.width * parseFloat(token.style.left) / 100) < 1 &&
          Math.abs(rect.top + rect.height / 2 - pitch.top - pitch.height * parseFloat(token.style.top) / 100) < 1;
        return {
          title: token.title, text: token.textContent.trim(), x: parseFloat(token.style.left), y: parseFloat(token.style.top),
          color: token.style.getPropertyValue("--session-print-player-color").trim().toLowerCase(),
          visible: inside && anchored && rect.width > 0 && rect.height > 0 && initials.height > 4,
        };
      });
    });
    expect(rendered).toHaveLength(players.length);
    for (const { id, name } of players) {
      const token = rendered.find(item => item.title.startsWith(name));
      expect(token, `${block.title} · ${name}`).toMatchObject({
        ...block.playerBoardPositions[id], color: block.playerBoardColors[id], text: expect.stringContaining(name[0] + "M"), visible: true,
      });
    }
  }
}

const detailed = blocks.map(block => ({
  ...block,
  phase: "In Possession", subPhase: "Finishing Phase",
  focus: "Create advantage, break the backline and attack the box.",
  objective: "Develop behaviours to recognise advantages in the final third and finish with purpose.",
  why: "Recognise when to circulate the ball and when to attack the space behind the opponent.",
  material: "Two goals, cones and balls. 36 × 32 m.",
  principles: "Scan early before receiving. Adjust the angle to support the first pass. ".repeat(5) + "Finish the sequence.",
}));

for (const [layout, sides, paper] of [["duplex", 2, "letter"], ["single", 1, "letter"], ["duplex", 2, "a4"], ["single", 1, "a4"]]) {
  test(`Coach sheet ${paper} ${layout} omits warm-up and keeps four manual boards and their reserves on ${sides} printed side(s)`, async ({ page }, testInfo) => {
    const { dialog, saved } = await openSheet(page, paper === "a4" ? detailed : blocks);
    if (paper === "a4") await dialog.locator("select[data-session-print-paper]").selectOption(paper);
    const picker = dialog.locator("select[data-session-print-layout]");
    await expect(picker).toHaveValue("duplex");
    await expect(dialog.locator('[data-session-print-section="players"]')).toBeChecked();
    if (layout === "single") await picker.selectOption(layout);
    await checkBoards(dialog.locator(".session-print-document"), sides);
    if (layout === "duplex") {
      const enlarge = dialog.getByRole("button", { name: "Enlarge player boards" });
      await enlarge.click();
      await expect(enlarge).toHaveAttribute("aria-pressed", "true");
      await expect(dialog.locator(".session-print-visual").first()).toBeHidden();
    }
    await dialog.getByRole("button", { name: "Print", exact: true }).click();
    const printed = page.locator("body > [data-session-print-root] .session-print-document");
    await expect(printed).toBeAttached();
    await page.emulateMedia({ media: "print" });
    await checkBoards(printed, sides);
    await expect(printed.locator(".session-print-visual").first()).toBeVisible();
    const overflow = await printed.locator("[data-sheet-fit]").evaluateAll(cells =>
      cells.filter(cell => cell.scrollHeight > cell.clientHeight + 1 || cell.scrollWidth > cell.clientWidth + 1)
        .map(cell => [cell.className, cell.clientHeight, cell.scrollHeight, cell.clientWidth, cell.scrollWidth]));
    expect(overflow).toEqual([]);
    const pdf = await page.pdf({ path: testInfo.outputPath(`coach-${layout}${paper === "a4" ? "-a4" : ""}.pdf`), preferCSSPageSize: true, printBackground: true });
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = getDocument({ data: new Uint8Array(pdf) });
    try {
      const document = await task.promise;
      expect(document.numPages).toBe(sides);
      // CSS clipping can hide a reserve in the PDF even when the preview still has its DOM node.
      const text = [];
      for (let i = 1; i <= document.numPages; i++) {
        const side = await document.getPage(i);
        const content = await side.getTextContent();
        text.push(content.items.map(item => item.str).join(""));
      }
      expect(text.join(" ")).not.toMatch(/Warm\s*Up|Activation/i);
      if (paper === "a4") expect(text.join("").replaceAll(" ", "").split("Finishthesequence.")).toHaveLength(printedBlocks.length + 1);
      for (const initials of ["WM", "XM"]) {
        expect(text.join(" ").split(initials).length - 1, `Printed reserve ${initials}`).toBe(printedBlocks.length);
      }
    } finally {
      await task.destroy();
    }
    const after = await readSession(page);
    expect(after).toEqual(saved);
    expect(after.blocks.map(block => block.playerBoardPositions)).toEqual(blocks.map(block => block.playerBoardPositions));
  });
}

test("Coach sheet shows both starting elevens, formations and coaching points for every drill", async ({ page }) => {
  const eleven = ["gk", "lb", "lcb", "rcb", "rb", "6", "l8", "r8", "lw", "st", "rw"];
  const squad = players.slice(0, 22);
  const drills = blocks.map((block, index) => {
    const playerBoardPositions = {};
    const playerBoardColors = {};
    squad.forEach(({ id }, i) => {
      const teamIndex = Math.floor(i / eleven.length);
      playerBoardPositions[id] = getTwoTeam433Position({ positionKeys: [eleven[i % eleven.length]], teamIndex });
      playerBoardColors[id] = sessionPlannerPlayerBoardColorOptions[(teamIndex + index) % 2].value;
    });
    return { ...block, title: index === 3 ? "Switch play" : block.title, playerBoardPositions, playerBoardColors };
  });
  const { dialog } = await openSheet(page, drills, squad);
  const pages = dialog.locator(".session-print-page");
  await expect(pages).toHaveCount(2);
  for (const side of await pages.all()) {
    await expect(side).toContainText("11v11");
    const cards = side.locator(".session-print-feature-block");
    await expect(cards).toHaveCount(2);
    for (const card of await cards.all()) {
      await expect(card.locator(".session-print-player-token")).toHaveCount(22);
      await expect(card.locator(".sheet-teams b")).toHaveText(["4-3-3", "4-3-3"]);
      await expect(card).toContainText("Scan before receiving.");
    }
  }
});
