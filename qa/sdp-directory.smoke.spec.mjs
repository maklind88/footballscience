import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { formatScheduleDateValue } from "../src/modules/schedule/events.mjs";
import { later } from "../src/modules/sdp/retention.mjs";

test.use({ timezoneId: "UTC" });
const today = formatScheduleDateValue(new Date());
const at = time => new Date(today + "T" + time + ":00Z");

test("Staff directory keeps a short roster readable, search and keyboard position survive profile visits", async ({page}) => {
  const { root, click, data, errors } = await setup(page);
  data.staff[0].role = "-";
  for (let i = 2; i < 20; i++) {
    data.staff.push({ ...data.staff[0], id: "person-" + i, name: "Staff " + i, role: "Analyst", department: "Analysis" });
  }
  await click("Refresh");
  await click("Staff");
  const list = root.getByRole("region", { name: "Staff directory" });
  const rows = list.getByRole("listitem");
  const search = list.getByRole("searchbox", { name: "Find staff" });
  await expect(rows).toHaveCount(20);
  await expect(rows.first().locator("[data-action=person]")).not.toContainText(/[-—]/);
  await expect(list.locator("[data-label]")).toHaveCount(0);
  await expect(rows.first().getByRole("button", { name: "Start conversation" })).toHaveAccessibleDescription("QA Assistant");
  for (const [width, height, columns] of [[1470,763,3], [980,820,2], [390,844,1], [320,640,1]]) {
    await page.setViewportSize({width, height});
    await expect.poll(() => rows.evaluateAll(els => new Set(els.map(el => el.getBoundingClientRect().left)).size)).toBe(columns);
    expect(await root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (columns === 3) await expect(rows.last()).toBeInViewport();
  }
  await search.fill("analyst");
  await click("Filters");
  await list.getByLabel("Department").selectOption("Analysis");
  await expect(list.getByText("18 of 20 staff")).toBeVisible();
  const profile = rows.last().locator("[data-action=person]");
  await profile.click();
  await click("‹ Staff");
  await expect(profile).toBeFocused();
  await expect(profile).toBeInViewport();
  await expect.poll(() => profile.evaluate(el => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  })).toBe(true);
  await expect(search).toHaveValue("analyst");
  await expect(list.getByLabel("Department")).toHaveValue("Analysis");
  await search.fill("nobody");
  await expect(list.getByText(/No matching staff/)).toBeVisible();
  await click("Clear all");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(rows).toHaveCount(20);
  await list.getByRole("button", {name: /Team summary/}).click();
  await expect(list.locator("dd").first()).toHaveText("20");
  expect(await list.locator("dd").first().evaluate(el => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))).toBeLessThan(1.1);
  expect(errors).toEqual([]);
});

test("Staff directory opens today's actual booking, blocks a second start while paused and respects shared access", async ({page}) => {
  await page.clock.setFixedTime(at("13:20"));
  const {root, click, data, dialog, field, errors} = await setup(page);
  const booking = {id:"today", date:today, time:"15:30", templateId:"monthly", duration:25, status:"scheduled"};
  data.plans[staffId] = {version:1, meetings:[{ ...booking, id:"before", time:"09:30" }, booking]};
  data.staff.push({ ...data.staff[0], id:"limited", name:"Shared example", canManage:false });
  await click("Refresh");
  await click("Staff");
  const row = root.getByRole("listitem").filter({hasText:"QA Assistant"});
  const limited = root.getByRole("listitem").filter({hasText:"Shared example"});
  await expect(limited).toContainText("Shared feedback only");
  await expect(limited.getByRole("button")).toHaveCount(1);
  await expect(row).toContainText("Today · 15:30");
  await click("Start conversation", row);
  await expect(dialog.locator(".sd-live-question")).toBeVisible();
  await expect(field("time")).toHaveValue("15:30");
  await click("Pause", dialog);
  await click("Staff");
  await expect(root.locator(".sd-directory [data-action=conversation]:visible")).toHaveCount(0);
  await expect(row.locator("[data-action=person]")).toBeVisible();
  await click("Resume conversation");
  await expect(field("time")).toHaveValue("15:30");
  expect(data.plans[staffId].version).toBe(1);
  expect(errors).toEqual([]);
});

test("Staff directory starts a spontaneous conversation without changing a future booking", async ({page}) => {
  await page.clock.setFixedTime(at("11:12"));
  const { root, click, dialog, field, save, data, errors } = await setup(page);
  const booking = {id:"future", date:later(today,5), time:"14:00", templateId:"monthly", duration:30, status:"scheduled"};
  data.plans[staffId] = {version:1, meetings:[booking]};
  await click("Refresh");
  await click("Staff");
  const row = root.getByRole("listitem").filter({hasText:"QA Assistant"});
  await expect(row).toContainText("14:00");
  await click("Start conversation", row);
  await expect(field("date")).toHaveValue(today);
  await expect(field("time")).toHaveValue("11:12");
  await page.clock.setFixedTime(at("11:21"));
  await click("Finish conversation", dialog);
  await save("Complete without booking");
  expect(data.plans[staffId].meetings).toHaveLength(2);
  expect(data.plans[staffId].meetings).toContainEqual(booking);
  expect(data.plans[staffId].meetings).toContainEqual(expect.objectContaining({date:today,time:"11:12",status:"completed"}));
  expect(errors).toEqual([]);
});
