import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { formatScheduleDateValue } from "../src/modules/schedule/events.mjs";
import { later } from "../src/modules/sdp/retention.mjs";

test.use({ timezoneId: "UTC" });
const today = formatScheduleDateValue(new Date());
const at = time => new Date(today + "T" + time + ":00Z");

async function openList(page, populate) {
  await page.clock.setFixedTime(at("13:20"));
  const ui = await setup(page);
  if (populate) {
    populate(ui.data);
    const old = await ui.root.locator(".sd-content").elementHandle();
    await ui.click("Refresh");
    await old.waitForElementState("hidden");
  }
  await ui.click("Conversations");
  const list = ui.root.getByRole("region", { name: "Conversations" });
  return { ...ui, list, search: list.getByRole("searchbox", { name: "Find staff" }) };
}

async function checkWidths(page, root) {
  for (const width of [1470, 1024, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    await expect.poll(() => root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const clipped = await root.locator(".sd-conversations button:visible").evaluateAll(nodes =>
      nodes.filter(n => n.scrollWidth - n.clientWidth > 1).map(n => n.innerText));
    expect(clipped, String(width)).toEqual([]);
  }
}

test("Empty Conversations offers an immediate start and a booking without empty lists or filters", async ({page}) => {
  const { root, click, list, search, field, dialog, data, errors } = await openList(page, data => {
    data.staff.push({ ...data.staff[0], id:"limited", name:"Shared example", canManage:false });
  });
  await expect(list.getByRole("heading")).toHaveText(["Your first conversation"]);
  await expect(search).toHaveCount(0);
  await expect(list.getByRole("combobox")).toHaveCount(0);
  await expect(list.getByRole("button")).toHaveText(["Start now", "Schedule meeting", "Meeting templates"]);
  await checkWidths(page, root);
  await click("Schedule meeting");
  await expect(field("staffSelector")).toHaveValue("");
  await field("staffSelector").selectOption(staffId);
  await expect(field("date")).toHaveValue(today);
  await click("Close", dialog);
  await click("Start now");
  await expect(search).toBeFocused();
  await expect(list).not.toContainText("Shared example");
  await search.fill("Assistant");
  await expect(list.locator("[data-action=conversation]")).toHaveCount(1);
  await click("Start conversation with QA Assistant");
  await expect(dialog.locator(".sd-live-question")).toBeVisible();
  await expect(field("time")).toHaveValue("13:20");
  expect(data.plans[staffId].version).toBe(0);
  await click("Pause", dialog);
  await click("Conversations");
  await expect(list.getByRole("button")).toHaveText(["Meeting templates"]);
  await click("Resume conversation");
  await expect(dialog.locator(".sd-live-question")).toBeVisible();
  expect(errors).toEqual([]);
});

function records(data) {
  const slot = (id, days, time, status, templateId="monthly") => ({
    id, date:later(today,days), time, status, templateId, duration:25, notes:"Private meeting notes",
  });
  data.plans[staffId] = { version:1, meetings:[
    slot("later",4,"16:30","scheduled"), slot("old",-10,"10:00","completed"),
    slot("today",0,"13:45","scheduled"), slot("yesterday",-1,"13:15","cancelled","initial"),
  ]};
  data.plans[data.actorId] = { version:2, meetings:[
    slot("missed",-2,"09:15","scheduled","quarterly"), slot("soon",1,"11:30","scheduled","initial"),
  ]};
}

test("Conversations keeps dates ordered, notes private and Start tied to today's exact booking", async ({page}) => {
  const { root, list, dialog, field, click, data, errors } = await openList(page, records);
  await expect(list.getByRole("heading")).toHaveText(["Scheduled","Overdue conversations","Past conversations"]);
  await expect(list).not.toContainText("Private meeting notes");
  const order = await list.locator(".sd-meeting-link").evaluateAll(rows => rows.map(r => r.dataset.ref));
  expect(order).toEqual(["today","soon","later","missed","yesterday","old"]);
  const start = list.locator("[data-action=conversation]");
  await expect(start).toHaveCount(1);
  await expect(start).toHaveAttribute("data-person", staffId);
  await expect(start).toHaveAttribute("data-ref","today");
  await checkWidths(page, root);
  await click("Meeting templates");
  await expect(list.locator("[data-action=template]:visible")).toHaveCount(4);
  await click("Meeting templates");
  await expect(list.locator("[data-action=template]:visible")).toHaveCount(0);
  await list.locator('[data-ref="soon"]').click();
  await expect(dialog).toContainText("QA Manager");
  await expect(field("date")).toHaveValue(later(today,1));
  await click("Close", dialog);
  await start.click();
  await expect(dialog.locator(".sd-live-question")).toBeVisible();
  await expect(field("time")).toHaveValue("13:45");
  await expect(field("date")).toHaveValue(today);
  expect(data.plans[staffId].version).toBe(1);
  expect(errors).toEqual([]);
});

test("Conversations combines name, type and status, keeps filters across the picker and clears in one step", async ({page}) => {
  const { list, search, click, errors } = await openList(page, records);
  await search.fill("Assistant");
  await click("Filters");
  await list.getByRole("combobox", {name:"Meeting type"}).selectOption("monthly");
  await list.getByRole("combobox", {name:"Status"}).selectOption("completed");
  await expect(list.getByRole("heading")).toHaveText(["Past conversations"]);
  await expect(list.locator(".sd-meeting-link")).toHaveAttribute("data-ref","old");
  await click("Start now");
  await expect(search).toHaveValue("");
  await search.fill("Manager");
  await click("Back to conversations");
  await expect(search).toHaveValue("Assistant");
  await expect(list.getByRole("combobox", {name:"Status"})).toHaveValue("completed");
  await expect(list.getByText("1 of 6 conversations")).toBeVisible();
  await search.fill("Nobody");
  await expect(list.getByText(/No matching conversations/)).toBeVisible();
  await expect(list.getByRole("heading")).toHaveCount(0);
  await click("Clear all");
  await expect(search).toBeFocused();
  await search.fill("quarterly");
  await expect(list.getByRole("heading")).toHaveText(["Overdue conversations"]);
  await click("Clear all");
  await expect(list.locator(".sd-meeting-link")).toHaveCount(6);
  expect(errors).toEqual([]);
});
