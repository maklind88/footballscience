import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createSeasonReviewHandler } from "../api/season-review.js";
import { rateLimitBuckets } from "../api/_lib/platform-security.js";
import { applyReviewCommand } from "../src/modules/season-review/domain.mjs";
import { parseDocument } from "../src/modules/season-review/document.mjs";
import { hasModulePermission } from "../src/core/permission-matrix.cjs";

beforeEach(() => rateLimitBuckets.clear());
const uuid = n => "80000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [actorId, clubId, teamId, first, next, focusId] = [1, 2, 3, 4, 5, 6].map(uuid);
const owner = { id: actorId, organizationId: uuid(8), teamId, status: "active", role: "admin", appMetadataRole: "admin", canPreviewWorkspaces: true };
const seasons = [first,next].map((id,i) => ({ id, startsOn: (2026+i)+"-01-01", endsOn: (2026+i)+"-12-31" }));
const state = { actorId, clubId, teamId, version: 0, seasons, reflections: [], followUps: [], document: null,
  idpScope: { organizationId: owner.organizationId, teamId }, idpEnabled: true, importSeasonId: first };
const idp = { playerId: "sample-player", focusId };
const note = { type: "reflection", text: "Sample", date: "2026-12-01", seasonId: first, idp };
const source = ["# Del B – Fictional 2026", ...Array.from({length: 6}, (_, i) => "## "+(i+1)+". Sample"),
  ...Array.from({length: 78}, (_, i) => "### Sample "+i),
  ...Array(20).fill("| A | B |\n|---|---|\n| X | Y |\n"),
  ...Array(22).fill("- [ ] Example. Se 1.")].join("\n");
const addFile = { type: "import", seasonId: first, confirmed: true, text: source };
function mock(actor = owner, data = state, failWrite = false) {
  const calls = [];
  const handler = createSeasonReviewHandler({
    readActor: async () => actor,
    call: async (id, input) => {
      calls.push({ id, input });
      if (!input) return data;
      if (failWrite) throw Object.assign(new Error("PRIVATE ERROR"), { status: 409 });
      return input.action === "resolve" ? { ok: true } : { ...data, version: data.version+1 };
    },
  });
  const request = async (options = {}) => {
    const headers = {};
    const req = { method: "GET", headers: { "content-type": "application/json" }, ...options };
    let payload;
    const res = { setHeader(key,value) { headers[key] = value; }, end(body) { payload = JSON.parse(body); } };
    await handler(req,res);
    assert.equal(headers["Cache-Control"], "private, no-store");
    assert.equal(headers.Vary, "Authorization");
    if (res.statusCode !== 200) assert.doesNotMatch(JSON.stringify(payload), /PRIVATE ERROR|Sample|Fictional/);
    return { status: res.statusCode, payload };
  };
  const send = async (command, extra) => (await request(command && {
    method: "POST", body: { actorId, clubId, teamId, version: data.version, command, ...extra },
  })).status;
  return { send, calls, request };
}

const query = { reminders: "1", today: "2027-03-01" };
const url = "/api/season-review?" + new URLSearchParams(query);

test("Anonymous, player, another admin, paused owner and edited user metadata are denied before reads", async () => {
  for (const actor of [null, { ...owner, playerOnly: true }, { ...owner, id: uuid(7), canPreviewWorkspaces: false },
    { ...owner, status: "paused" }, { ...owner, appMetadataRole: "coach" }, { ...owner, role: "coach" }]) {
    const api = mock(actor);
    for (const cmd of [undefined, note, addFile]) assert.equal(await api.send(cmd), actor ? 403 : 401);
    assert.equal((await api.request({ url })).status, actor ? 403 : 401);
    assert.equal(api.calls.length, 0);
  }
  assert.equal(hasModulePermission({ role: "admin" }, "season-review", "read"), false);
  assert.equal(hasModulePermission(owner, "season-review", "export"), false);
  assert.equal(await mock().send(), 200);
  assert.equal(await mock(owner,{...state,actorId:uuid(8)}).send(), 403);
  assert.equal((await mock(owner,{...state,actorId:uuid(8)}).request({ query })).status, 403);
});

test("Malformed or ambiguous reminder requests cannot read or write the private workspace", async () => {
  const api = mock();
  for (const options of [
    { url: "/api/season-review?reminders=1" }, { query: { today: query.today } },
    { url: url + "&today=2027-02-01" }, { url: url + "&teamId=" + uuid(41) },
    { query: { ...query, reminders: ["1"] } }, { query: { ...query, reminders: "0" } },
    { query: { ...query, today: "2027-02-29" } }, { url, query: { ...query, today: "2027-03-02" } },
    { url, method: "POST", body: { actorId, teamId, clubId, version: 0, command: note } },
  ]) {
    const { status, payload } = await api.request(options);
    assert.equal(status, 400);
    assert.deepEqual(Object.keys(payload).sort(), ["ok", "reason"]);
  }
  assert.equal(api.calls.length, 0);
});

const due = { id: uuid(20), seasonId: next, status: "open", agreement: "  Review\n  timing  ", dueDate: query.today,
  history: [{ action: "PRIVATE ACTION" }], contact: "PRIVATE CONTACT", focus: "PRIVATE FOCUS" };
const match = { ...due, id: uuid(21), cadence: "matches-5", nextMatch: 5, dueDate: "", agreement: "Review matches" };

test("The bell gets only due open items and valid match candidates in started seasons, with no private source fields", async () => {
  const excluded = [
    { status: "closed" }, { seasonId: uuid(40) }, { dueDate: "2027-03-02" }, { dueDate: "2027-02-30" },
    { dueDate: "2026-12-31" }, { dueDate: "" }, { agreement: "" }, { id: "wrong" },
  ].map((patch, i) => ({ ...due, id: uuid(50+i), ...patch }));
  const api = mock(owner, { ...state, document: { seasonId: first, text: source }, reflections: [note],
    followUps: [due, match, ...excluded, { ...match, dueDate: query.today }, { ...match, status: "closed" },
      ...[0, -5, 4, 5.5, "5", null].map(nextMatch => ({ ...match, nextMatch }))] });
  const { status, payload } = await api.request({ url });
  assert.equal(status, 200);
  assert.deepEqual(api.calls, [{ id: actorId, input: undefined }]);
  const { startsOn, endsOn } = seasons[1];
  const [dateReceipt, matchReceipt] = payload.reminders.map(row => row.receipt);
  for (const receipt of [dateReceipt, matchReceipt]) assert.match(receipt, /^[a-f0-9]{64}$/);
  assert.deepEqual(payload, { ok: true, actorId, teamId, clubId, reminders: [
    { id: due.id, seasonId: next, startsOn, endsOn, dueDate: query.today, nextMatch: null, receipt: dateReceipt, title: "Review timing" },
    { id: match.id, seasonId: next, startsOn, endsOn, dueDate: "", nextMatch: 5, receipt: matchReceipt, title: "Review matches" },
  ] });
  assert.deepEqual((await api.request({ query })).payload, payload);
  assert.deepEqual((await api.request({ url, query })).payload, payload);
  assert.deepEqual((await api.request({ query: { ...query, today: "2026-12-31" } })).payload.reminders, []);
});

test("An overdue reminder keeps its receipt until the scheduled occurrence or scope changes", async () => {
  const read = async (item, overrides = {}, today = "2028-01-01") => {
    const api = mock(owner, { ...state, followUps: [item], ...overrides });
    const { payload } = await api.request({ query: { ...query, today } });
    return payload.reminders[0];
  };
  const { receipt } = await read(due, {}, query.today);
  const edited = await read({ ...due, agreement: "A".repeat(200) }, { version: 2 });
  assert.equal(edited.title.length, 96);
  assert.equal(edited.receipt, receipt);
  assert.notEqual((await read({ ...due, dueDate: "2027-03-02" })).receipt, receipt);
  assert.notEqual((await read({ ...due, id: uuid(24) })).receipt, receipt);
  assert.notEqual((await read(due, { clubId: uuid(30) })).receipt, receipt);
  assert.notEqual((await read(due, { teamId: uuid(31) })).receipt, receipt);
  assert.notEqual((await read(match)).receipt, (await read({ ...match, nextMatch: 10 })).receipt);
});

test("Owner and exact version, club and team are required on writes, errors do not echo content", async () => {
  const api = mock();
  for (const extra of [{ teamId: uuid(9) }, { actorId: uuid(9) }, { clubId: uuid(9) }]) {
    assert.equal(await api.send(note,extra),403);
  }
  assert.equal(await api.send(note,{version:1}),409);
  assert.equal(await api.send({ ...note, seasonId: "all" }),400);
  assert.equal(await api.send({ ...note, date: "2026-02-31" }),400);
  assert.ok(api.calls.every(call => !call.input));
  assert.equal(await mock(owner,state,true).send(note),409);
});

test("Only an explicitly confirmed complete 2026 source can be inserted, without tasks or follow-ups", async () => {
  const api = mock();
  for (const change of [{confirmed:false},{seasonId:next},{text:"# Del A\n"+source},{text:source.slice(0,-24)}]) {
    assert.equal(await api.send({...addFile,...change}),400);
  }
  assert.ok(api.calls.every(call => !call.input));
  assert.equal(await api.send(addFile),200);
  assert.deepEqual(api.calls.at(-1).input, { action:"import",clubId,teamId,version:0,seasonId:first,
    startsOn:seasons[0].startsOn,endsOn:seasons[0].endsOn,body:source });
  const saved = {...state,...applyReviewCommand(state,addFile)};
  assert.equal(await mock(owner,saved).send(addFile),409);
});

test("Links are validated on write and only previously saved references can resolve via the source gate", async () => {
  const api = mock();
  const resolve = { type:"resolve",idp };
  assert.equal(await api.send(resolve),422);
  assert.equal(await api.send({...note, idp:{...idp, title:"Ignored"}, assignedTo:"someone", status:"done"}),200);
  const input = api.calls.at(-1).input;
  assert.deepEqual(input.link,idp);
  assert.doesNotMatch(JSON.stringify(input),/Ignored|assignedTo|status/);
  const linked = mock(owner,{...state,reflections:input.reflections});
  assert.equal(await linked.send(resolve),200);
  assert.deepEqual(linked.calls.at(-1).input,{ action:"resolve",teamId,clubId,version:0,link:idp });
  assert.equal(await linked.send(resolve, { teamId: uuid(9) }),403);
  assert.equal(await linked.send(resolve, { version: 9 }),409);
  assert.equal(await mock(owner, { ...state, idpScope: null }).send(note),422);
  assert.equal(await mock(owner, { ...state, idpScope: { ...state.idpScope, teamId: uuid(9) } }).send(note),422);
  assert.equal(await linked.send({...resolve,idp:{...idp,playerId:"unknown"}}),422);
});

test("A workspace without the one-off binding supports notes but never a private import", async () => {
  const api = mock(owner, { ...state, importSeasonId: null, idpScope: null });
  assert.equal(await api.send(addFile), 400);
  assert.equal(await api.send({ ...note, idp: undefined }), 200);
  assert.equal(await mock(owner, { ...state, document: {seasonId: next} }).send(), 403);
});

test("The server derives the date checks for both sides of a season change", async () => {
  const item = { id: "x", status: "open", seasonId: first, sourceSeasonId: first,
    blockIds: [], reflectionId: "n", dueDate: "2026-12-20", history: [] };
  const api = mock(owner, { ...state, reflections: [{ id:"n", seasonId:first, date:"2026-10-01" }], followUps: [item] });
  assert.equal(await api.send({ type:"checkin", id:item.id, date:"2026-12-20", decision:"keep",
    action:"Reviewed", seasonId:first, nextSeasonId:next, nextDate:"2027-01-05", seasonChecks:[] }), 200);
  const input = api.calls.at(-1).input;
  assert.equal(input.seasonId, first);
  assert.deepEqual(input.seasonChecks, [{seasonId:next, startsOn:"2027-01-01", endsOn:"2027-12-31"}]);
  assert.equal(input.followUps[0].seasonId, next);
});

test("Merging preserves every origin. Repeated activation is atomic. Unknown effect survives later decisions", () => {
  const imported = {...state,...applyReviewCommand(state,addFile)};
  const ids = parseDocument(source).checklist.slice(0,2).map(b => b.id);
  const item = { blockIds: ids, dueDate:"2027-02-01", agreement:"Review together",contact:"Colleague",category:"Improve" };
  const command = { type:"activate",seasonId:next,items:[item] };
  const run = (s,c) => ({...s,...applyReviewCommand(s,c)});
  assert.throws(() => run(imported,{...command,items:[item,item]}));
  assert.throws(() => run(imported,{...command,seasonId:first}));
  assert.throws(() => run(imported,{...command,items:[{...item,blockIds:["bad"]}]}));
  const saved = run(imported,command);
  assert.throws(() => run(saved,command));
  const [follow] = saved.followUps;
  assert.deepEqual(follow.blockIds,ids);
  assert.equal(follow.sourceSeasonId,first);
  const check = { type:"checkin",date:item.dueDate,id:follow.id,action:"Spoke",effect:"",decision:"adjust",nextDate:"2027-03-01",link:idp };
  assert.throws(() => run(saved,{...check,nextDate:item.dueDate}));
  const revised = run(saved,check);
  const final = run(revised,{...check,date:check.nextDate,decision:"close",effect:"Observed"});
  assert.equal(final.followUps[0].status,"closed");
  assert.deepEqual(final.followUps[0].history.map(h=>h.effect),["","Observed"]);
  assert.throws(() => run(final,check));
  assert.equal(final.document.text,source);
  assert.equal(saved.followUps[0].history.length,0);
});

test("A note is editable and archivable without losing an active follow-up", () => {
  const add = applyReviewCommand(state,note);
  const { id } = add.reflections[0];
  const s = {...state,...add};
  const updated = {...s,...applyReviewCommand(s,{...note,id,text:"Updated"})};
  const linked = {...updated,...applyReviewCommand(updated,{type:"activate",seasonId:first,
    items:[{ reflectionId:id,blockIds:[],dueDate:"2026-12-15",agreement:"Check" }]})};
  const archived = {...linked,...applyReviewCommand(linked,{type:"archive",id})};
  assert.ok(archived.reflections[0].archivedAt);
  assert.equal(archived.followUps[0].reflectionId,id);
  assert.equal(archived.reflections[0].text,"Updated");
  assert.throws(() => applyReviewCommand(archived,{...note,id}));
});

test("Multiple originals require server support, the active team and a confirmed, unique season", async () => {
  const original = { seasonId: first, text: source };
  const modern = { ...state, document: original, additionalOriginals: [] };
  const second = { ...addFile, seasonId: next, text: "# Next season 2027\n## Approach\nPlay through pressure" };
  const api = mock(owner, modern);
  const wrong = { ...second, text: "# Season 2025\nEarlier season" };
  for (const invalid of [wrong, { ...second, seasonId: uuid(51) }, { ...second, confirmed: false },
    { ...second, text: "# Part A\nInstructions\n# Part B\nDo not import both" }]) {
    assert.equal(await api.send(invalid), 400);
  }
  assert.equal(await api.send(addFile), 409);
  assert.equal(await api.send(second, { teamId: uuid(9) }), 403);
  assert.ok(api.calls.every(c => !c.input));
  assert.equal(await api.send(second), 200);
  assert.deepEqual(api.calls.at(-1).input, { teamId, clubId, version: 0, action: "importSeason", seasonId: next,
    startsOn: seasons[1].startsOn, endsOn: seasons[1].endsOn, body: second.text });
  const future = { seasonId: next, text: second.text };
  for (const invalid of [[future, future], [original], [{ ...future, seasonId: uuid(55) }],
    [{ ...future, actorId: uuid(54) }], [{ ...future, teamId: uuid(54) }], [{ ...future, clubId: uuid(54) }]]) {
    assert.equal(await mock(owner, { ...modern, additionalOriginals: invalid }).send(), 403);
  }
  const otherClub = mock(owner, { ...modern, document: null, importSeasonId: null });
  assert.equal(await otherClub.send(second), 200);
  const loaded = mock(owner, { ...modern, additionalOriginals: [future] });
  assert.equal(await loaded.send(second), 409);
  assert.deepEqual((await loaded.request({ url })).payload, { ok: true, teamId, actorId, clubId, reminders: [] });
});

test("Owner-only check-ins and date changes keep lesson content and prior reminders out of the bell", async () => {
  const data = {...state, followUps:[{...due, sourceSeasonId:first,history:[],blockIds:["b2"]}]};
  const command = {type:"rebook",seasonId:next,id:due.id,nextDate:"2027-03-04"};
  const api = mock(owner,data);
  assert.equal(await api.send(command),200);
  const change = api.calls[1].input;
  assert.equal(change.action,"checkin");
  assert.equal(change.seasonId,next);
  assert.deepEqual(change.followUps[0].history,[]);
  const moved = {...data,followUps:change.followUps};
  const read = async (model, today=query.today) => (await mock(owner,model).request({query:{...query,today}})).payload.reminders;
  assert.deepEqual(await read(moved),[]);
  assert.equal((await read(moved,command.nextDate)).length,1);
  const restored = {...moved,...applyReviewCommand(moved,{...command,nextDate:due.dueDate})};
  assert.notEqual((await read(restored))[0].receipt,(await read(data))[0].receipt);
  const visit = {type:"checkin", id:due.id, date:command.nextDate, action:"Discussed privately", decision:"keep",
    nextDate:"2027-03-11",summary:{topic:"Stop",text:"Private insight"}};
  const visited = mock(owner,moved);
  assert.equal(await visited.send(visit),200);
  const followUps = visited.calls[1].input.followUps;
  assert.deepEqual(followUps[0].history[0].summary, visit.summary);
  assert.doesNotMatch(JSON.stringify(await read({...data,followUps},visit.nextDate)),/insight|privately|Stop|PRIVATE/);
  for (const actor of [null, {...owner, id:uuid(12),canPreviewWorkspaces:false}]) {
    const denied = mock(actor,moved);
    for (const cmd of [command,visit,{type:"carry",confirmed:true}]) assert.equal(await denied.send(cmd),actor?403:401);
    assert.equal(denied.calls.length,0);
  }
});

test("Carry validates source, current and next seasons, and writes once using the private version guard", async () => {
  const third = uuid(20);
  const data = { ...state, document:{seasonId:first,text:source}, seasons:[...seasons,
    {id:third,startsOn:"2028-01-01",endsOn:"2028-12-31"}] };
  Object.assign(data, applyReviewCommand(data,{type:"activate",seasonId:next,items:[
    {blockIds:["b2"],agreement:"Timing",dueDate:"2027-02-01"},
    {blockIds:["b3"],agreement:"Quality",dueDate:"2027-02-02"},
  ]}));
  const items = data.followUps.map(item=>({key:"follow/"+item.id,cadence:"weekly",dueDate:"2028-02-02",agreement:"Forged"}));
  const cmd = { type:"carry",confirmed:true,seasonId:next,nextSeasonId:third,items,seasonChecks:[],history:[{action:"Forged"}] };
  const api = mock(owner,data);
  assert.equal(await api.send(cmd,{version:99}),409);
  assert.equal(await api.send(cmd,{actorId:uuid(12)}),403);
  assert.equal(await api.send(cmd,{teamId:uuid(22)}),403);
  assert.equal(await api.send({...cmd,confirmed:false}),400);
  assert.equal(await api.send({...cmd,items:[items[0],{...items[1],key:"missing"}]}),409);
  assert.equal(api.calls.filter(c=>c.input).length,0);
  assert.equal(await api.send(cmd),200);
  const writes = api.calls.filter(c=>c.input);
  assert.equal(writes.length,1);
  const { input } = writes[0];
  assert.equal(input.action,"checkin");
  assert.equal(input.seasonId,next);
  assert.deepEqual(input.seasonChecks.map(s=>s.seasonId),[third,first]);
  assert.deepEqual(input.followUps.map(f=>f.seasonId),[third,third]);
  assert.equal(input.version,data.version);
  assert.doesNotMatch(JSON.stringify(input),/Forged/);
  assert.equal(await mock(owner,data,true).send(cmd),409);
});

test("Even an owner response is refused when stored review content belongs to another scope", async () => {
  for (const patch of [
    {followUps:[{...due, actorId:uuid(30)}]},
    {followUps:[{...due, history:[{summary:{topic:"Keep",text:"Never show this",clubId:uuid(17)}}]}]},
    {followUps:[{...due,reschedules:[{teamId:uuid(20)}]}]},
    {reflections:[{...note, revisions:[{actorId:uuid(77)}]}]},
    {document:{seasonId:first,text:source,teamId:uuid(22)}},
  ]) {
    const api = mock(owner,{...state,...patch});
    assert.equal(await api.send(),403);
    assert.equal((await api.request({query})).status,403);
    assert.equal(await api.send({type:"carry",confirmed:true}),403);
    assert.equal(api.calls.filter(c=>c.input).length,0);
  }
});

test("A private summary selection changes only its own check-in, preserving the original year, IDP link and reminder", async () => {
  const entry = { id: uuid(41), seasonId: first, date: "2026-12-20", nextSeasonId: next, nextDate: "2027-01-07",
    action: "Held a discussion", effect: "More questions", decision: "adjust", nextFocus: "Try pairs", link: idp };
  const current = { id: uuid(42), seasonId: next, date: "2027-01-07", nextDate: "2027-01-14",
    action: "Tried pairs", decision: "keep" };
  const item = { id: uuid(40), seasonId: next, sourceSeasonId: first, status: "open", reflectionId: uuid(43),
    agreement: "Team meetings", cadence: "weekly", dueDate: current.nextDate, history: [entry, current] };
  const data = { ...state, version: 5, reflections: [{ ...note, id: item.reflectionId }], followUps: [item] };
  const before = structuredClone(data);
  const summary = { topic: "Lessons learned", text: "Leave more time for questions" };
  const command = { type: "checkin-summary", id: item.id, entryId: entry.id, seasonId: first,
    summary: { ...summary, text: "  " + summary.text, clubId: uuid(70) },
    link: {}, decision: "close", nextDate: "2027-04-02", history: [], action: "Ignore me" };
  const api = mock(owner, data);
  const reminders = (await api.request({url})).payload;
  assert.equal(await api.send(command), 200);
  const input = api.calls.at(-1).input;
  assert.deepEqual(input, { teamId, clubId, version: 5, action: "checkin", seasonId: first,
    startsOn: seasons[0].startsOn, endsOn: seasons[0].endsOn,
    followUps: [{ ...item, history: [{ ...entry, summary }, current] }] });
  assert.deepEqual(data, before);
  const after = { ...data, followUps: input.followUps, version: 6 };
  assert.deepEqual((await mock(owner, after).request({url})).payload, reminders);
  const closed = { ...after, followUps: [{ ...after.followUps[0], status: "closed", dueDate: "" }] };
  const edit = mock(owner, closed);
  assert.equal(await edit.send({ ...command, summary: { topic: "Keep", text: "Try again" } }), 200);
  assert.deepEqual(edit.calls.at(-1).input.followUps[0].history[0], { ...entry, summary: { topic: "Keep", text: "Try again" } });
  assert.equal(await edit.send({ ...command, summary: null }), 200);
  assert.deepEqual(edit.calls.at(-1).input.followUps, [{ ...item, status: "closed", dueDate: "" }]);
});

test("Invalid, stale or out-of-scope selections fail before any private write", async () => {
  const entry = { id: uuid(51), date: "2027-01-10", action: "Sample", decision: "close" };
  const item = { id: uuid(50), sourceSeasonId: first, seasonId: next, status: "closed", history: [entry], blockIds: ["b2"] };
  const data = { ...state, document: { seasonId: first, text: source }, followUps: [item] };
  const command = { type: "checkin-summary", id: item.id, entryId: entry.id, seasonId: next,
    summary: { topic: "Improve", text: "A lesson" } };
  const api = mock(owner, data);
  assert.equal(await api.send(command), 200);
  assert.equal(api.calls.at(-1).input.followUps[0].history[0].seasonId, undefined);
  const blocked = mock(owner, data);
  for (const summary of [undefined, [], {}, { topic: "Invalid", text: "Test" }, { topic: "Improve", text: " " },
    { topic: "Improve", text: "a".repeat(2001) }]) assert.equal(await blocked.send({ ...command, summary }), 400);
  for (const change of [{ entryId: undefined }, { id: uuid(54) }, { entryId: uuid(53) }, { seasonId: first },
    { summary: null }]) assert.equal(await blocked.send({ ...command, ...change }), 409);
  assert.equal(await blocked.send(command, { version: 2 }), 409);
  for (const field of ["actorId", "clubId", "teamId"]) {
    assert.equal(await blocked.send(command, { [field]: uuid(72) }), 403);
  }
  assert.ok(blocked.calls.every(call => !call.input));
  for (const overrides of [{ document: null }, { followUps: [{ ...item, archivedAt: "2027-01-11" }] },
    { followUps: [{ ...item, history: [{ ...entry, archivedAt: "2027-01-11" }] }] }]) {
    const unavailable = mock(owner, { ...data, ...overrides });
    assert.equal(await unavailable.send(command), 409);
    assert.ok(unavailable.calls.every(call => !call.input));
  }
  const stranger = mock({ ...owner, id: uuid(74) }, data);
  assert.equal(await stranger.send(command), 403);
  assert.ok(stranger.calls.every(call => !call.input));
});
