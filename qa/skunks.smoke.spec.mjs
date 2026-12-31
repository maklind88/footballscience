import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import store from "../api/_lib/skunks-store.js";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";

test("Skunks: private mobile rehearsal, live count, review, follow-up and final decision", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { server } = await installSdpAppFixture(page);
  const rows = new Map();
  const id = randomUUID();
  const ctx = { team: { id: randomUUID(), organizationId: randomUUID() }, role: "admin", actor: { id, firstName: "Coach" },
    deps: { readRecord: async key => ({ ok: true, entry: rows.get(key) }) } };
  const fromDatabase = data => JSON.parse(JSON.stringify(data).replaceAll(id, server.actor.id));
  await page.route("**/api/skunks**", async route => {
    const req = route.request();
    const query = new URL(req.url()).searchParams;
    expect(query.get("actorId")).toBe(server.actor.id);
    expect(query.get("teamId")).toBeTruthy();
    expect(req.headers().authorization).toMatch(/^Bearer /);
    if (query.has("setup")) return route.fulfill({ json: { ok: true, staff: [], blocks: [{ title: "Build Up", time: "10:12" }] } });
    if (req.method() === "GET") return route.fulfill({ json: fromDatabase({ ok: true, canAssign: true, today: "2026-11-10",
      items: [...rows.values()].map(r => ({ ...JSON.parse(r.value), revision: r.revision })) }) });
    const body = JSON.parse(req.postData().replaceAll(server.actor.id, id));
    ctx.now = Date.now();
    const item = await store.save(ctx, body, async (record, revision) => {
      expect(rows.get(record.key)?.revision || 0).toBe(revision);
      rows.set(record.key, record);
      return { ok: true, entry: record };
    });
    return route.fulfill({ json: fromDatabase({ ok: true, item }) });
  });
  await page.goto("/?workspace=skunks");
  await waitForStorageHealthApp(page);
  const root = page.locator("#skunksWorkspace");
  const act = name => root.getByRole("button", { name, exact: true }).click({ timeout: 7000 });
  const check = async name => {
    await expect(root).toBeVisible();
    expect(await root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath(name + ".png") });
  };
  await act("Testa båda rollerna privat");
  await check("create");
  await act("Starta privat test");
  await act("Jag tar uppdraget");
  await act("Ja");
  await act("Nej");
  await act("Ångra");
  await act("Markera senaste");
  await expect(root).toContainText("1 av 1");
  await root.getByText("Till nästa paus").click();
  await root.getByLabel("Notering").fill("Prova centralt.");
  await act("Dela med Coach");
  await act("Huvudtränare");
  await expect(root).toContainText("Prova centralt.");
  await expect(root.getByRole("button", { name: "Ja", exact: true })).toHaveCount(0);
  await check("coach");
  await act("Analytiker");
  await page.setViewportSize({ width: 320, height: 680 });
  await check("analyst");
  await act("Avsluta och sammanfatta");
  await root.getByLabel("Din slutsats").fill("Testa en första touch inåt.");
  await act("Skicka slutsats");
  await act("Följ upp");
  await root.getByLabel("Vad vill du veta?").fill("Hittar vi sexan?");
  await act("Skicka uppföljning");
  await act("Jag tar uppdraget");
  await act("Nej");
  await act("Avsluta och sammanfatta");
  await root.getByLabel("Din slutsats").fill("Fortsätt träna.");
  await act("Skicka slutsats");
  await act("Klar");
  await page.reload();
  await expect(root.locator(".sk-state")).toHaveText("Klart");
  await expect(root).toContainText("Tidigare");
  await page.setViewportSize({ width: 1440, height: 900 });
  await check("done");
  await act("Nytt uppdrag");
  await expect(root.locator('[name="exercise"]')).toHaveValue("Build Up");
  await expect(root.locator('[name="time"]')).toHaveValue("10:12");
});

test("Skunks: a coach and analyst on separate mobile sessions share only their assignment", async ({ browser, page }) => {
  const team = { id: randomUUID(), organizationId: randomUUID() };
  const users = { analyst: randomUUID(), coach: randomUUID() };
  const rows = new Map();
  async function phone(tab, role) {
    await tab.setViewportSize({ width: 375, height: 812 });
    const { server } = await installSdpAppFixture(tab, { role });
    const actor = { id: users[role], firstName: role === "analyst" ? "Alex" : "Charlie" };
    const ctx = { actor, team, role, deps: { readRecord: async key => ({ ok: true, entry: rows.get(key) }) } };
    await tab.route("**/api/skunks**", async route => {
      const req = route.request();
      const respond = data => route.fulfill({ json: JSON.parse(JSON.stringify({ ok:true, ...data }).replaceAll(actor.id, server.actor.id)) });
      if (new URL(req.url()).searchParams.has("setup"))
        return respond({ staff:[{ id:users.analyst, name:"Alex", role:"analyst" }], blocks:[{ title:"Build Up", time:"10:12" }] });
      if (req.method() === "GET") return respond({ canAssign: role === "coach", today:"2026-11-10",
        items: await store.list(ctx, async () => ({ ok:true, rows:[...rows.values()].map(r => ({ ...r, state_key:r.key })) })) });
      ctx.now = Date.now();
      const body = JSON.parse(req.postData().replaceAll(server.actor.id,actor.id));
      const item = await store.save(ctx,body, async entry => {
        rows.set(entry.key, entry);
        return { ok:true, entry };
      }, async () => [{ id:users.analyst, name:"Alex" }]);
      return respond({ item });
    });
    await tab.goto("/?workspace=skunks");
    await waitForStorageHealthApp(tab);
    return tab.locator("#skunksWorkspace");
  }
  const other = await browser.newPage();
  try {
    const coach = await phone(page,"coach");
    const analyst = await phone(other,"analyst");
    await expect(analyst).toContainText("Inga uppdrag ännu.");
    await coach.getByRole("button",{ name:"Nytt uppdrag" }).click({ timeout:6000 });
    await coach.getByLabel("Vad vill du veta?").fill("Spelar vi genom pressen?");
    await coach.getByLabel("Ansvarig").selectOption(users.analyst);
    await coach.getByRole("button",{ name:"Skicka uppdrag" }).click();
    await expect(analyst).toContainText("Från Charlie");
    await expect(analyst.getByText("Privat test")).toHaveCount(0);
    await analyst.getByText("Jag tar uppdraget").click();
    await analyst.getByRole("button",{ name:"Ja", exact:true }).click();
    await expect(coach).toContainText("1 av 1");
    await expect(coach.getByRole("button",{ name:"Ja", exact:true })).toHaveCount(0);
    await analyst.getByText("Avsluta och sammanfatta").click();
    await analyst.getByLabel("Din slutsats").fill("Fortsätt så.");
    await analyst.getByRole("button",{ name:"Skicka slutsats" }).click();
    await expect(coach).toContainText("Fortsätt så.");
    await coach.getByRole("button",{name:"Klar"}).click();
    await expect(analyst.locator(".sk-state")).toHaveText("Klart");
  } finally {
    await other.close();
  }
});
