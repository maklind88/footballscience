import { test, expect } from "@playwright/test";
import contract from "../api/_lib/nutrition-contract.js";
import { savePersonal, personalAction, reuseOptions } from "../src/modules/nutrition/nutrition-personal.mjs";
import { conversationSubject, getContext, newWeek, planKey, record } from "../src/modules/nutrition/nutrition-state.mjs";
import { plansPage } from "../src/modules/nutrition/nutrition-plans.mjs";

import { conversations } from "../src/modules/nutrition/nutrition-inbox.mjs";

const first = "2027-01-11";
const second = "2027-01-18";
const third = "2027-01-25";
const player = { id: "p-4", name: "Test <Four>" };
const lunch = ["12:00", "Canteen", "Lunch", "Note", "One bowl", ""];
const fields = { ptime: "12:30", pplace: "Club", ptitle: "Special", pnote: "Private", repeat: "on" };
const create = { kit: "-1", from: "2027-01-13", to: "2027-01-31" };
const fixture = () => ({ d: {}, p: {}, plans: {}, t: {}, saved: [], foods: [], b: null });
const current = (data, day=first) => record(data, player.id, day);

test("Answering and resolving Tuesday's request leaves Monday's question in the inbox", () => {
  const data = fixture();
  const question = { type: "Question", n: first, text: "Where is lunch?" };
  const reply = { type: "Reply", n: "2027-01-12", text: "Changed." };
  const plan = { resolved: [1], chat: [question, { type: "Adjustment", n: reply.n, text: "Earlier?" }, reply] };
  data.plans[planKey(player.id, first)] = plan;
  const thread = () => conversations({ data, roster: [player] })[0];
  expect(thread()).toMatchObject({ waiting: true, subject: question, open: [] });
  expect(conversationSubject(plan)).toMatchObject(question);
  plan.chat.push({ ...reply, n: first, text: "At the club." });
  expect(thread().waiting).toBe(false);
});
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

test("Applying a meal to selected days respects plan bounds and keeps future weekday repeats separate", () => {
  const date = "2027-01-13";
  const created = save(fixture(), "build", create);
  const prior = save(created, "savePersonal", { ...fields, ptitle:"Existing", repeat:"" }, "2027-01-15");
  const editor = plansPage(context(prior, date, { view:"meal" }));
  expect(editor).toContain('name="also:2027-01-15"');
  expect(editor).not.toContain('name="also:2027-01-12"');
  expect(editor).toContain("Replace Existing");
  for (const other of [date, first, "2027-01-12", second, "not-a-date"]) {
    expect(() => save(prior, "savePersonal", { ...fields, ["also:" + other]:"on" }, date)).toThrow(/period/);
  }
  const edited = save(prior, "savePersonal", { ...fields, "also:2027-01-15":"on", "also:2027-01-17":"on" }, date);
  for (const i of [2,4,6]) expect(current(edited).draft[i][1][2]).toBe("Special");
  for (const i of [0,1,3,5]) expect(current(edited).draft[i]).toEqual({});
  expect(current(edited, second).draft[2][1][2]).toBe("Special");
  expect(current(edited, second).draft[4]).toEqual({});
  expect(current(edited).live).toBeUndefined();
  const live = save(edited, "confirmShare", {}, date);
  const updated = save(live, "savePersonal", { ...fields, repeat:"", ptitle:"New", "also:2027-01-15":"on" }, date);
  expect(current(updated).live[4][1][2]).toBe("Special");
  expect(current(updated).draft[4][1][2]).toBe("New");
  expect(current(updated).draft[6][1][2]).toBe("Special");
});
