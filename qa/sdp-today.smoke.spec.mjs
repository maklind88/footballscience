import { test, expect } from "@playwright/test";
import { midnatt } from "./helpers/midnatt-colors.mjs";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { formatScheduleDateValue } from "../src/modules/schedule/events.mjs";
import { later } from "../src/modules/sdp/retention.mjs";

const midnightPaper = "#" + midnatt.surface.map(channel => channel.toString(16).padStart(2, "0")).join("");
const team = [
  ["Maya Ellis", "Assistant coach"], ["Jonas Reed", "Analyst"], ["Elin Berg", "Goalkeeper coach"],
  ["Kris Adams", "Team manager"], ["Myles Parker", "Fitness coach"], ["Nora Bell", "Physiotherapist"],
];

async function shot(page, root, label) {
  expect(await root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const heading = root.locator(".workspace-top-card__title");
  if (await heading.count()) expect(await heading.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({ path: "/private/tmp/fs-sdp-day-" + label + ".png" });
}

test("First conversation, personal brief and recap use only the selected person's records", async ({ page }) => {
  const { root, click, dialog, field, save, data, errors } = await setup(page);
  data.staff = team.map(([name, role], index) => ({
    id: index ? "assistant-" + index : staffId, name, role, canManage: true,
  })).concat(data.staff[1]);
  await click("Refresh");
  const search = root.getByLabel("Find staff");
  await expect(search).toBeVisible();
  await expect(root.getByRole("searchbox")).toHaveCount(1);
  await expect(root.locator(".sd-choice:visible")).toHaveCount(team.length + 1);
  await shot(page, root, "welcome");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, root, "first");
  await expect(root.getByRole("button", { name: "Open profile for Nora Bell" })).toBeVisible();
  await search.fill("physio");
  const choice = root.locator(".sd-welcome .sd-choice");
  await expect(choice.getByRole("button", { name: "Open profile for Nora Bell" })).toBeVisible();
  await expect(choice).toHaveCount(1);
  await click("Start conversation with Nora Bell");
  await expect(dialog.locator("#sd-live-title")).toContainText("Nora Bell");
  await click("Back to preparation", dialog);
  await click("Close", dialog);
  await expect(dialog).toHaveCount(0);
  expect(data.plans["assistant-5"]).toBeUndefined();

  const today = formatScheduleDateValue(new Date());
  const booking = { templateId: "monthly", status: "scheduled", duration: 20, date: today };
  const focus = { id: "focus", slot: "primary", name: "Let players lead the debrief", reviewDate: later(today, 45) };
  const voice = "I want to give them time to find an answer before I step in.";
  const observation = "Maya waited after the first question. Two players explained how they would adjust the press.";
  const promise = "Bring a clip of the high press.";
  data.plans[staffId] = { version: 1, areas: [focus], meetings: [
    { ...booking, id: "prior", date: later(today, -14), status: "completed", areaId: focus.id, time: "11:00", voiceNext: voice },
    { ...booking, id: "today", areaId: focus.id, time: "10:00" },
  ], observations: [{ date: later(today, -2), areaId: focus.id, observation, reflection: "Private interpretation" }],
  commitments: [{ id: "promise", owner: "manager", managerId: data.actorId, areaId: focus.id, status: "open",
    action: promise, dueDate: later(today, 1) }] };
  data.plans["assistant-1"] = { version: 1, meetings: [{ ...booking, id: "other", time: "14:30" }] };
  data.plans["assistant-2"] = { version: 1, commitments: [{ id: "late", owner: "staff", status: "open",
    action: "Send clips", dueDate: later(today, -1) }] };
  await click("Refresh");
  const card = root.locator(".sd-day-card");
  for (const text of [voice, observation, promise, focus.name]) await expect(card).toContainText(text);
  await expect(card).not.toContainText("Private interpretation");
  const start = card.getByRole("button", { name: "Start conversation" });
  await expect(start).toBeInViewport({ ratio: 1 });
  await shot(page, root, "mobile");
  await click("Today (3)");
  const list = root.locator('.sd-day [data-action="selectDay"]');
  await list.filter({ hasText: "Jonas Reed" }).click();
  await expect(card).toContainText("Jonas Reed");
  for (const text of [voice, observation, promise, focus.name]) await expect(card).not.toContainText(text);
  await page.setViewportSize({ width: 1280, height: 720 });
  await list.filter({ hasText: "Maya Ellis" }).click();
  await expect(start).toBeInViewport({ ratio: 1 });
  await shot(page, root, "full");
  await search.fill("Jonas");
  const scheduled = root.getByRole("button", { name: "Start conversation with Jonas Reed" });
  await expect(scheduled).toContainText("14:30");
  await expect(scheduled).toHaveAttribute("data-ref", "other");
  await scheduled.getByText("Jonas Reed").click();
  await expect(dialog.locator("#sd-live-title")).toContainText("Jonas Reed");
  await click("Back to preparation", dialog);
  await click("Close", dialog);
  await search.fill("");
  await page.setViewportSize({ width: 835, height: 800 });
  await shot(page, root, "tablet");
  await page.evaluate(() => {
    document.body.classList.add("is-dark-mode");
    document.body.dataset.themeMode = "dark";
  });
  // A theme switch can replace transitions. Observe the currently rendered subtree.
  await expect(root.locator(".sdp")).toHaveCSS("--sd-paper", midnightPaper);
  await expect.poll(() => root.evaluate(el =>
    el.getAnimations({ subtree: true }).filter(animation => animation instanceof CSSTransition).length
  )).toBe(0);
  await shot(page, root, "dark");
  await page.evaluate(() => {
    document.body.classList.remove("is-dark-mode");
    document.body.dataset.themeMode = "light";
  });
  await page.setViewportSize({ width: 1280, height: 780 });
  await click("Start conversation");
  await expect(dialog.locator("#sd-live-title")).toContainText("Maya Ellis");
  await click("Finish conversation", dialog);
  await field("theirStep").fill("Lead the next review.");
  await field("myStep").fill("Bring the match video.");
  await dialog.locator("[data-book-next]").check();
  await expect(field("nextTime")).toHaveValue("10:00");
  await field("nextTime").fill("14:05");
  await shot(page, dialog, "slot");
  await save("Complete conversation");
  await expect(root.locator(".sd-recap-facts")).toContainText("Next conversation");
  await expect(root.locator(".sd-recap-facts")).toContainText("14:05");
  await expect(root.locator(".sd-recap-facts")).toContainText("Maya’s next step");
  for (const text of [voice, observation, promise, "Jonas Reed", "Elin Berg"]) await expect(root).not.toContainText(text);
  await shot(page, root, "recap");
  expect(data.plans[staffId].meetings.find(m => m.id === "today")).toMatchObject({ status: "completed", time: "10:00" });
  expect(data.plans["assistant-1"].meetings[0].status).toBe("scheduled");
  expect(errors).toEqual([]);
});

test("First visit shows the whole staff, keeps profile access and starts directly from a name", async ({ page }) => {
  const { root, data, click, dialog, field, errors } = await setup(page);
  const names = ["Amie Clark", "Ben Rivera", "Cam Diaz", "Cora Gomez", "David Lincoln", "Elly Blake", "Erin Smith",
    "Fran Martin", "Gabe Watson", "Helen Foster", "Hugo Kelly", "Jack Ford", "Jason Pierce", "Kate Davis",
    "Lucas Morgan", "Miles Quinn", "Nora Stone", "Peter Chan", "Theo Harris"];
  const roles = ["-", "Coach", "Head of Scouting", "Sporting Director", "Assistant Coach", "Performance Analyst", "Head of Medical"];
  data.staff = [data.staff[1], ...names.map((name, i) => ({
    id: i ? "staff-" + i : staffId, name, role: roles[i % roles.length], canManage: true,
  }))];
  await page.setViewportSize({ width: 1470, height: 763 });
  await click("Refresh");
  const roster = root.locator(".sd-welcome");
  const choices = roster.locator(".sd-choice");
  await expect(choices).toHaveCount(20);
  await expect(choices.last()).toContainText("You");
  await expect(choices.first().locator("small")).toHaveCount(0);
  await shot(page, root, "team");
  const last = choices.last().getByRole("button", { name: /Start conversation/ });
  await expect(last).toBeInViewport({ ratio: 1 });
  for (const width of [1024, 835, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await shot(page, root, "team-" + width);
    await expect(choices.first().getByRole("button", { name: "Start conversation with Amie Clark" })).toBeInViewport({ ratio: 1 });
    await expect(choices.first().getByRole("button", { name: "Open profile for Amie Clark" })).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 1470, height: 763 });
  await page.evaluate(() => {
    document.body.classList.add("is-dark-mode");
    document.body.dataset.themeMode = "dark";
  });
  await expect(root.locator(".sdp")).toHaveCSS("--sd-paper", midnightPaper);
  await shot(page, root, "team-dark");
  await page.evaluate(() => {
    document.body.classList.remove("is-dark-mode");
    document.body.dataset.themeMode = "light";
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const find = roster.getByRole("searchbox");
  await find.fill("xyz missing");
  await expect(roster.getByText("No staff match your search.")).toBeVisible();
  await find.fill("Coach");
  await expect(choices.last()).toContainText("QA Manager");
  await expect(choices.last()).toBeVisible();
  await find.fill("Amie");
  await roster.getByRole("button", { name: "Start conversation with Amie Clark" })
    .getByText("Amie Clark", { exact: true }).click();
  await expect(dialog.locator("#sd-live-title")).toContainText("Amie Clark");
  await field("notes").fill("Private draft");
  await click("Pause", dialog);
  await expect(roster.getByRole("button", { name: /Start conversation/ })).toHaveCount(0);
  await click("Open profile for Amie Clark");
  await expect(root.locator(".sd-welcome")).toHaveCount(0);
  await click("Resume conversation");
  await expect(field("notes")).toHaveValue("Private draft");
  expect(data.plans[staffId].version).toBe(0);
  expect(errors).toEqual([]);
});

test("A paused conversation cannot overwrite a newer plan or survive loss of access", async ({ page }) => {
  const { root, click, dialog, field, data, errors } = await setup(page);
  await click("Start conversation with QA Assistant");
  await field("notes").fill("Unsaved draft");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  data.plans[staffId] = { version: 1, profile: { ambitions: "Updated while paused" } };
  await click("Refresh");
  await expect(root.locator(".sd-message")).toBeEmpty();
  await click("Resume conversation");
  await click("Finish conversation", dialog);
  await click("Complete without booking", dialog);
  await expect(dialog.getByRole("alert")).toContainText("plan changed while paused");
  expect(data.plans[staffId].version).toBe(1);
  await click("Back to notes", dialog);
  await expect(field("notes")).toHaveValue("Unsaved draft");
  await click("Pause", dialog);
  data.staff = data.staff.filter(s => s.id !== staffId);
  delete data.plans[staffId];
  await click("Refresh");
  await expect(root.locator(".sd-message")).toContainText("access changed");
  await expect(root.getByRole("button", { name: "Resume conversation" })).toHaveCount(0);
  await expect(root).not.toContainText("QA Assistant");
  expect(errors).toEqual([]);
});

test("An observation follows an explicit selection and can switch people without carrying over a draft", async ({ page }) => {
  const { root, click, dialog, field, data, save, errors } = await setup(page);
  const date = formatScheduleDateValue(new Date());
  const appointment = (id, time) => ({ id, time, date, templateId: "monthly", status: "scheduled", duration: 15 });
  data.plans[data.actorId] = { version: 1, meetings: [appointment("early", "09:00")] };
  data.plans[staffId] = { version: 1, meetings: [appointment("late", "14:00")] };
  await click("Refresh");
  const rows = root.locator('.sd-day [data-action="selectDay"]');
  await expect(rows).toHaveCount(2);
  const selector = field("staffSelector");
  await click("Add observation");
  await expect(selector).toHaveValue("");
  await expect(field("observation")).toHaveCount(0);
  await click("Close", dialog);

  await rows.filter({ hasText: "QA Assistant" }).click();
  await click("Add observation");
  await expect(selector).toHaveValue(staffId);
  await expect(field("observation")).toBeFocused();
  const draft = "The assistant invited the group to reflect.";
  await field("observation").fill(draft);
  await selector.selectOption(data.actorId);
  await click("Cancel", page);
  await expect(selector).toHaveValue(staffId);
  await expect(field("observation")).toHaveValue(draft);
  await selector.selectOption(data.actorId);
  await click("Discard changes", page);
  await expect(selector).toHaveValue(data.actorId);
  await expect(field("observation")).toHaveValue("");
  await expect(field("observation")).toBeFocused();
  await field("observation").fill("I left time for a response.");
  await save("Save observation");
  expect(data.plans[data.actorId].observations[0].observation).toBe("I left time for a response.");
  expect(data.plans[staffId].version).toBe(1);
  expect(JSON.stringify(data.plans)).not.toContain(draft);

  await root.getByLabel("Filter agenda").selectOption("meeting");
  await click("Add observation");
  await expect(selector).toHaveValue("");
  await click("Close", dialog);
  await rows.filter({ hasText: "QA Assistant" }).click();
  data.staff = data.staff.filter(s => s.id !== staffId);
  delete data.plans[staffId];
  await click("Refresh");
  await expect(root.locator(".sd-message")).toContainText("access changed");
  await click("Add observation");
  await expect(selector).toHaveValue("");
  await expect(selector).not.toContainText("QA Assistant");
  expect(errors).toEqual([]);
});

test("Mobile search opens a profile with the correct editable observation recipient", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { root, click, field, save, data, errors } = await setup(page);
  await root.getByRole("searchbox", { name: "Find staff" }).fill("Assistant");
  await click("Open profile for QA Assistant");
  await click("Add observation");
  await expect(field("staffSelector")).toHaveValue(staffId);
  await expect(field("observation")).toBeFocused();
  await shot(page, root, "observation");
  await field("observation").fill("Waited for the captain.");
  await save("Save observation");
  expect(data.plans[staffId].observations[0].observation).toBe("Waited for the captain.");
  expect(data.plans[data.actorId].version).toBe(0);
  expect(errors).toEqual([]);
});

test("An overdue meeting stays separate from the next conversation in Staff, preparation and Conversations", async ({page}) => {
  const {root, dialog, data, click, field} = await setup(page);
  const today = formatScheduleDateValue(new Date());
  const booked = (id, offset) => ({id,date:later(today, offset),time:offset < 0 ? "10:00" : "14:15",
    templateId:"monthly",status:"scheduled",duration:25});
  data.plans[staffId] = {version:1,meetings:[booked("missed",-5),booked("next",6)]};
  await click("Refresh");
  await expect(root.locator(".sd-day")).toBeVisible();
  await click("Staff");
  const row = root.locator('.sd-directory [data-action=person]').filter({hasText:"QA Assistant"});
  await expect(row.locator('[data-label="Next conversation"]')).toContainText("14:15");
  await row.click();
  await expect(root.locator(".sd-next .primary")).toHaveAttribute("data-ref","missed");
  await root.getByLabel("More options", {exact:true}).click();
  await click("Prepare conversation");
  await expect(field("date")).toHaveValue(later(today,6));
  await click("Close",dialog);
  await click("Conversations");
  for (const [name,id] of [["Scheduled","next"],["Overdue conversations","missed"]]) {
    const section = root.locator("section.sd-panel").filter({has:page.getByRole("heading",{name,exact:true})});
    await expect(section.locator("[data-action=meeting]")).toHaveAttribute("data-ref",id);
  }
});
