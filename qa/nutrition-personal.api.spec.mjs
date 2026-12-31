import { test, expect } from "@playwright/test";
import contract from "../api/_lib/nutrition-contract.js";
import { savePersonal, personalAction, reuseOptions } from "../src/modules/nutrition/nutrition-personal.mjs";
import { getContext, newWeek, planKey, record } from "../src/modules/nutrition/nutrition-state.mjs";
import { plansPage } from "../src/modules/nutrition/nutrition-plans.mjs";

const first = "2027-01-11";
const second = "2027-01-18";
const third = "2027-01-25";
const player = { id: "p-4", name: "Test <Four>" };
const lunch = ["12:00", "Canteen", "Lunch", "Note", "One bowl", ""];
const fields = { ptime: "12:30", pplace: "Club", ptitle: "Special", pnote: "Private", repeat: "on" };
const create = { kit: "-1", from: "2027-01-13", to: "2027-01-31" };
const fixture = () => ({ d: {}, p: {}, plans: {}, t: {}, saved: [], foods: [], b: null });
const current = (data, day=first) => record(data, player.id, day);
const context = (data, date=first, extra={}) => getContext({
  data, player, roster:[player], date, today:first, schedule:()=>({}), tab:"plans", temp:{ slot:1 }, ...extra,
});
function save(data, op, values={}, date=first, extra={}) {
  const next = structuredClone(data);
  const ui = savePersonal(context(data, date, extra), op, values, next);
  expect(ui).toBeTruthy();
  expect(contract.validDocument(next)).toBe(true);
  expect(contract.validChanges(data, next, [player])).toBe(true);
  return next;
}

test("Profile source, review and allergy confirmation stay outside shared meals and previews", () => {
  const details = { diet:"Diet", allergy:"<private>", source:"Consultation", review:first, notes:"Sensitive" };
  const before = fixture();
  expect(() => save(before, "saveProfile", details)).toThrow(/confirm/);
  expect(() => save(before, "saveProfile", {...details, verified:"on", source:""})).toThrow(/source/);
  const profiled = save(before, "saveProfile", {...details, verified:"on"});
  expect(profiled.plans).toEqual({});
  const created = save(profiled, "build", create);
  const draft = save(created, "savePersonal", fields, "2027-01-13");
  expect(() => save(draft, "confirmShare")).toThrow(/profile/);
  const review = plansPage(context(draft, first, {view:"reviewShare"}));
  expect(review).toContain("&lt;private&gt;");
  expect(review).not.toContain("Sensitive");
  const shared = save(draft,"confirmShare",{reviewed:"on"});
  expect(JSON.stringify(shared.plans)).not.toMatch(/Consultation|Sensitive|<private>/);
  const preview = plansPage(context(shared, "2027-01-13", {view:"livePreview"}));
  expect(preview).toContain("Special");
  expect(preview).not.toMatch(/Consultation|Sensitive|private&gt;/);
});

test("Multiweek dates are bounded and each Monday stores real meals with separate edits", () => {
  expect(() => save(fixture(), "build", {...create,to:"2027-08-11"})).toThrow(/12 weeks/);
  const created = save(fixture(), "build", create);
  expect(Object.keys(created.plans)).toHaveLength(3);
  expect(() => save(created, "savePersonal", fields)).toThrow(/period/);
  const drafted = save(created, "savePersonal", fields, "2027-01-13");
  expect(current(drafted,second).draft[2][1][2]).toBe("Special");
  const changed = save(drafted, "savePersonal", {...fields,repeat:"",ptitle:"Travel"}, "2027-01-20");
  const blocked = structuredClone(changed);
  current(blocked,third).alerts = [third];
  expect(() => save(blocked,"confirmShare")).toThrow(/club menu/);
  const shared = save(changed,"confirmShare");
  for (const date of [first,second,third]) {
    expect(current(shared,date).range).toEqual([create.from,create.to]);
    expect(current(shared,date).live[2][1][2]).toBe(date === second ? "Travel" : "Special");
    expect(current(shared,date).draftRange).toBeUndefined();
    expect(current(drafted,date).live).toBeUndefined();
  }
  const revised = save(shared,"savePersonal",{...fields,ptitle:"Edited"},"2027-01-13");
  expect(current(revised,second).live[2][1][2]).toBe("Travel");
  expect(current(revised,second).draft).toBeUndefined();
  const discarded = save(revised,"discardYes");
  expect(discarded).toEqual(shared);
  const remove = save(shared, "removeYes", {}, "2027-01-20");
  expect(current(remove, second).live[2][1][2]).toBe("Travel");
  const restored = save(remove, "confirmShare", {}, second);
  expect(current(restored, second)).toBeUndefined();
  expect(current(restored, first)).toEqual(current(shared, first));
  expect(current(restored, third)).toEqual(current(shared, third));
});

test("Changing dates previews a draft, preserves questions and never replaces another plan", () => {
  const data = fixture();
  const live = newWeek();
  live[0][1] = lunch;
  const chat = [{ type:"Question", n:third, text:"Where?" }];
  data.plans[planKey(player.id, first)] = { live, ack:true };
  data.plans[planKey(player.id, third)] = { live, chat, pending:true };
  const bounds = {from:first, to:"2027-01-31", repeat:"on"};
  const edit = personalAction(context(data),"checkDates","",bounds);
  expect(() => save(data,"applyDates",{},first,edit)).toThrow(/Another plan/);
  delete current(data,third).live;
  const modified = save(data,"applyDates",{},first,edit);
  expect(current(modified).ack).toBe(true);
  expect(current(modified,third).live).toBeUndefined();
  const shared = save(modified,"confirmShare");
  expect(current(shared,third).live[0][1]).toEqual(lunch);
  expect(current(shared,third).chat).toEqual(chat);
  const shorten = personalAction(context(shared),"checkDates","",{from:first,to:second});
  const pending = save(shared,"applyDates",{},first,shorten);
  expect(current(pending,third).live[0][1]).toEqual(lunch);
  const after = save(pending,"confirmShare");
  expect(current(after,third).live).toBeUndefined();
  expect(current(after,third).chat).toEqual(chat);
  expect(current(after,third).pending).toBe(true);
  expect(current(save(after,"endYes"),second)).toBeUndefined();
});

test("Week reuse fills empty slots without copying private notes, other players or club data", () => {
  const data = fixture();
  const live = newWeek();
  live[0][1] = lunch;
  live[2][7] = lunch;
  data.plans[planKey(player.id,first)] = { live };
  const draft = newWeek();
  draft[0][1] = [...lunch.slice(0,2), "Keep me", "", "", ""];
  data.plans[planKey(player.id,second)] = { draft };
  const options = reuseOptions(context(data,second));
  expect(options[0].available).toEqual([{iso:"2027-01-20",k:"7",title:"Lunch"}]);
  const reused = save(data,"reuseWeek",{},second,{temp:{source:first}});
  expect(current(reused,second).draft[0][1][2]).toBe("Keep me");
  expect(current(reused,second).draft[2][7][3]).toBe("");
  expect(current(reused).live[2][7][3]).toBe("Note");
  expect(reused.p).toEqual({});
});
