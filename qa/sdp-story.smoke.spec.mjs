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

test("Filtered Season Story keeps the focus and both parts of the agreement through preview and period changes",async({page})=>{
  const {root,dialog,click,data,errors}=await setup(page);
  const date=formatScheduleDateValue(new Date());
  const area={id:"a",slot:"primary",name:"Feedback",status:"Progressing",startDate:date,reviewDate:date};
  const meeting={id:"m",areaId:"a",date,status:"completed",templateId:"monthly",time:"09:00",
    decisions:"Keep the same warm-up.",actions:"Bring the clips.",voiceSupport:"Listen & wait."};
  data.plans[staffId]={version:1,areas:[area,{...area,id:"b",slot:"secondary",name:"Other area"}],
    history:[
      {date,type:"Area",title:"Focus identified",areaId:"a",startingPoint:"Ask the players."},
      {date,type:"Area",title:"Focus identified",areaId:"b",startingPoint:"Other baseline"},
      {date,type:"Milestone",areaId:"b",title:"Other milestone"},
    ], observations:[{areaId:"b",date,observation:"Other observation"}],
    meetings:[meeting,{...meeting,id:"q",areaId:"b",actions:"Other action",voiceSupport:"Other quote"}]};
  await click("Refresh");
  await expect(root.locator(".sd-dashboard")).toBeVisible();
  await click("Staff");
  await root.getByRole("button",{name:/QA Assistant/}).click();
  await root.getByText(/^Development Passport & history/).first().click();
  await root.getByText("Filter development journey").click();
  await root.locator("select[name=focus]").selectOption("a");
  await expect(root.locator(".sd-passport")).not.toContainText("Other baseline");
  await click("Season summary");
  for (const period of ["season",date.slice(0,4)]) {
    const select=dialog.locator("[name=passportSeason]");
    if (period!=="season") {
      await expect(select).toBeDisabled();
      await click("Edit selection",dialog);
      await click("Back",dialog);
      await select.selectOption(period);
    }
    await expect(select).toHaveValue(period);
    await expect(dialog).toContainText("Focus · Feedback");
    await expect(dialog).toContainText(/Completed conversations · 1.*Observations · 0/);
    await expect(dialog).not.toContainText(/Other (baseline|quote|area|milestone|action)/);
    await click("Review PDF",dialog);
    await expect(dialog.getByLabel(/Listen & wait/)).not.toBeChecked();
    await expect(dialog.getByLabel(/Ask the players/)).toBeChecked();
    await click("Preview selection",dialog);
    const preview=dialog.locator("iframe");
    await expect(preview).toBeVisible();
    const html=await preview.getAttribute("srcdoc");
    expect(html).toContain("Feedback");
    expect(html).toContain("Ask the players.");
    expect(html).toContain("Decision · Keep the same warm-up.");
    expect(html).toContain("Action · Bring the clips.");
    expect(html).not.toMatch(/Other (baseline|quote|area|milestone|action)|Listen &amp; wait/);
  }
  await click("Close",dialog);
  await expect(root.locator("select[name=focus]")).toHaveValue("a");
  expect(errors).toEqual([]);
});
