import { test, expect } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { formatScheduleDateValue } from "../src/modules/schedule/events.mjs";

test("Season Story prints only reviewed entries from the chosen person and period", async ({ page }) => {
  const { root, dialog, click, data, errors } = await setup(page);
  const date = formatScheduleDateValue(new Date());
  data.privateNotes[staffId].notes = [{ kind: "reflection", body: "SECRET manager", createdAt: date },
    { kind:"preparation", body:"SECRET guide", questions:["SECRET question"], createdAt:date }];
  data.plans[staffId] = { version:1, profile: { ambitions:"Support players’ decisions", strengths:"A clear voice" },
    areas: [{ id:"a", slot:"primary", name:"Communication", status:"Progressing", startDate:date, reviewDate:date }],
    history: [
      { date, type:"Area", title:"Focus identified", areaId:"a", startingPoint:"I answered the questions myself." },
      { date, type:"Milestone", title:"Players now lead the debrief", areaId:"a" },
      { date, type:"Observation", areaId:"a", details:"Målvakten föreslog nästa steg." },
      { date:"2019-01-01", type:"Observation", areaId:"a", details:"SECRET other year" },
      { date, type:"Reflection", areaId:"a", details:"SECRET observer" },
    ],
    meetings:[{ id:"m", areaId:"a", date, status:"completed", templateId:"monthly", time:"09:00",
      notes:"SECRET raw notes", preparation:"SECRET draft", discovery:"The second reply changed the plan.", voiceChange:"I waited & listened.",
      voiceSupport:"OMIT this reply", actions:"Invite a second player to speak." }],
    experiments:[{ id:"x", title:"Leave room to answer", behaviour:"Wait five seconds.", status:"completed",
      areaId:"a", reviewedAt:date, learned:"One clear question gave players time.", happened:"Two players suggested a solution." }],
  };
  await click("Refresh");
  await expect(root.getByText("Communication",{ exact:false }).first()).toBeVisible();
  await click("Staff");
  await root.getByRole("button",{ name:/QA Assistant/ }).click();
  await root.getByText(/^Development Passport & history/).first().click();
  await click("Season summary");
  await click("Review PDF", dialog);
  const picks = dialog.locator("[data-entry]");
  await expect(picks.first()).toBeVisible();
  const quote = dialog.getByLabel(/I waited & listened/);
  await expect(quote).not.toBeChecked();
  await expect(dialog.getByLabel(/OMIT this reply/)).not.toBeChecked();
  await expect(dialog.getByLabel(/A clear voice/)).not.toBeChecked();
  for (const label of [/Målvakten/, /I waited & listened/, /Support players/, /A clear voice/]) {
    await dialog.getByLabel(label).check();
  }
  await click("Preview selection", dialog);
  const frame = dialog.locator("iframe");
  await expect(dialog.getByRole("button", {name:"Print / Save PDF"})).toBeEnabled();
  const html = await frame.getAttribute("srcdoc");
  expect(html).toContain("Målvakten");
  expect(html).toContain("I waited &amp; listened.");
  expect(html).not.toMatch(/SECRET|OMIT|<img|<script/);
  if (process.env.SDP_VISUAL_CHECK === "1") {
    const verify = await page.context().newPage();
    await verify.setContent(html);
    await verify.pdf({ path:"/private/tmp/fs-sdp-story.pdf", preferCSSPageSize:true, printBackground:true });
    await verify.close();
  }
  await click("Edit selection",dialog);
  await quote.uncheck();
  await click("Preview selection",dialog);
  await expect(dialog.getByRole("button", {name:"Print / Save PDF"})).toBeEnabled();
  expect(await frame.getAttribute("srcdoc")).not.toContain("I waited");
  await click("Close",dialog);
  await expect(root.locator("iframe")).toHaveCount(0);
  expect(errors).toEqual([]);
});
