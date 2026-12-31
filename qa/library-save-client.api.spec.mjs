import { test, expect } from "@playwright/test";
import { createLibrarySaveClient } from "../src/modules/exercise-library/library-save-client.mjs";
import { applyLibraryChange, createLibraryChange, librarySaveKeys } from "../src/modules/exercise-library/library-save-protocol.mjs";
const key = librarySaveKeys[0];
const initial = [{id:"a",title:"A",archivedAt:""},{id:"b",title:"B",archivedAt:""}];
const text = value => JSON.stringify(value);
function memoryStore() {
  const pending = new Map(), baseline = new Map(); let broken = false;
  return { pending, break: value => { broken = value; },
    async list(scope) { if(broken) throw Error("unavailable"); return structuredClone([...pending.values()].filter(row=>row.scope===scope)); },
    async putPending(row) { if(broken) throw Error("quota"); const value={...structuredClone(row),id:row.scope+row.change.id};pending.set(value.id,value);return value; },
    async cache(scope,key,value,revision,row) { if(broken) throw Error("quota"); baseline.set(scope+key,{value,revision}); if(row)pending.delete(row.id);return {cached:true}; },
    async baseline(scope,key) { return baseline.get(scope+key); },
    async exportScope(scope) { return {pending:await this.list(scope)}; },
  };
}
function harness(options={}) {
  const store=options.store||memoryStore(); let scope="owner",online=true,allowed=true,sequence=0,value=text(initial),revision=1;
  const sent=[],states=[];
  const send=async (k,change,baseRevision)=>{
    sent.push(change);
    if(!online)throw Error("offline");
    if(options.send)return options.send(k,change,baseRevision);
    const applied=applyLibraryChange(value,change);
    if(!applied.ok)return {ok:false,status:409,conflicts:applied.conflicts,reason:"conflict"};
    value=applied.value;revision++;
    return {ok:true,value,metadata:{revision},libraryChange:{id:change.id}};
  };
  const client=createLibrarySaveClient({store,getScope:()=>scope,canWrite:()=>allowed,send,makeId:()=>`change-${++sequence}`,onState:(...args)=>states.push(args),onConflict:options.onConflict});
  return {client,store,sent,states,online:v=>{online=v;},scope:v=>{scope=v;},allow:v=>{allowed=v;},server:v=>{value=text(v);revision++;},value:()=>JSON.parse(value)};
}

test("a fresh read keeps conflicted edits visible without reporting a failed save and a failed archive cannot close one", async () => {
  const signals = [], store = memoryStore(), scope = "owner";
  const h = harness({ store, onConflict: (...args) => signals.push(args) });
  const edit = title => text([{ ...initial[0], title }, initial[1]]);
  const row = await store.putPending({ scope, key, baseRevision: 1, change: createLibraryChange(key, text(initial), edit("mine"), "id") });
  await store.putPending({ scope, key, baseRevision: 1, change: createLibraryChange(key, edit("mine"), edit("next"), "dependent") });
  await store.putPending({ scope, key, status: "review", imported: true, change: createLibraryChange(key, text(initial), edit("import"), "import") });
  await store.cache(scope, key, edit("theirs"), 2);
  await h.client.loadOffline(key);
  await h.client.project(key);
  expect(signals).toEqual([]);
  for (let i = 0; i < 10; i++) {
    const view = await h.client.observe(key, edit("theirs"), 2);
    expect(view.conflicts).toEqual(["id", "dependent", "import"]);
  }
  expect(signals).toEqual([]);
  expect(h.sent).toHaveLength(0);
  store.archivePending = async () => { throw Error("quota"); };
  await expect(h.client.resolvePending(row, "central", edit("theirs"))).rejects.toThrow("quota");
  h.online(false);
  expect((await h.client.resolvePending(row, "local", edit("theirs"))).saved).toBe(false);
  expect(store.pending.has(row.id)).toBe(true);
  expect(store.pending.size).toBe(3);
  expect(store.pending.get(row.id)).toEqual(row);
  expect(signals.some(([, , done]) => done)).toBe(false);
});

test("a matching server receipt must also reach durable storage before the library case closes", async () => {
  const signals = [], store = memoryStore(), scope = "owner";
  const h = harness({ store, onConflict: (...args) => signals.push(args) });
  const edit = title => text([{ ...initial[0], title }, initial[1]]);
  const row = await store.putPending({ scope, key, baseRevision: 1, change: createLibraryChange(key, text(initial), edit("mine"), "id") });
  await h.client.observe(key, text(initial), 1);
  h.server(JSON.parse(edit("theirs")));
  await h.client.replay();
  expect(signals).toEqual([[scope, "id", false]]);
  await h.client.observe(key, edit("theirs"), 2);
  h.server(initial);
  await h.client.observe(key, text(initial), 3);
  const cache = store.cache;
  store.cache = async () => ({ cached: false });
  await h.client.replay();
  expect(store.pending.has(row.id)).toBe(true);
  expect(signals).toEqual([[scope, "id", false]]);
  store.cache = cache;
  await h.client.replay();
  expect(store.pending.size).toBe(0);
  expect(signals).toEqual([[scope, "id", false], [scope, "id", true]]);
});

test("a revision race never creates a record rejection or hides retained work and cannot retry after access changes", async () => {
  for (const mode of ["revoked", "busy", "wrong-record", "ok"]) {
    const signals = [];
    const mine = text([{ ...initial[0], title: "mine" }, initial[1]]);
    const h = harness({ onConflict: (...args) => signals.push(args), send: async (key, change) => {
      if (mode === "revoked") h.allow(false);
      if (mode === "wrong-record") return { ok: false, status: 409, conflicts: ["different"] };
      if (mode === "ok" && h.sent.length === 2)
        return { ok: true, value: mine, libraryChange: { id: change.id }, metadata: { revision: 3 } };
      return { ok: false, status: 409, currentRevision: 2 };
    } });
    await h.client.observe(key, text(initial), 1);
    const result = await h.client.save(key, text(initial), mine);
    expect(h.sent).toHaveLength(["busy", "ok"].includes(mode) ? 2 : 1);
    expect(h.store.pending.size).toBe(mode === "ok" ? 0 : 1);
    expect(result.centrallySaved).toBe(mode === "ok");
    if (mode === "busy") expect(result).toMatchObject({ saved: false, revisionRace: true, conflict: false });
    expect(signals).toEqual([]);
  }
});

test("record changes preserve colleagues, archives and exact replay",()=>{
 const a=initial.map(row=>row.id==="a"?{...row,title:"Updated A"}:row);
 const change=createLibraryChange(key,text(initial),text(a),"id");
 const colleague=initial.map(row=>row.id==="b"?{...row,title:"Updated B"}:row);
 const merged=applyLibraryChange(text(colleague),change);
 expect(JSON.parse(merged.value).map(row=>row.title)).toEqual(["Updated A","Updated B"]);
 expect(applyLibraryChange(merged.value,change).unchanged).toBe(true);
 expect(applyLibraryChange(text([{...initial[0],archivedAt:"2026-10-07"},initial[1]]),change).ok).toBe(false);
 expect(()=>createLibraryChange(key,text(initial),text([initial[0]]),"id")).toThrow("Archive");
 expect(()=>applyLibraryChange("[]",{...change,records:[...change.records,...change.records]})).toThrow();
});

test("an offline deletion cannot be replayed onto a newly edited or restored exercise", async () => {
  const { deletedExerciseMarker } = await import("../src/modules/exercise-library/library-save-protocol.mjs");
  const archived = { ...initial[0], archivedAt: "2026-12-01" };
  const marker = deletedExerciseMarker(archived, "2026-12-25T00:00:00Z");
  const h = harness();
  await h.client.observe(key, text([archived]), 1);
  h.online(false);
  expect(await h.client.save(key, text([archived]), text([marker]))).toMatchObject({ saved: true, centrallySaved: false });
  const [pending] = await h.store.list("owner");
  const edited = [{ ...archived, title: "Different exercise" }];
  h.server(edited);
  h.online(true);
  await h.client.observe(key, text(edited), 2);
  await h.client.replay();
  expect(await h.client.resolvePending(pending, "local", text(edited))).toMatchObject({ saved: false });
  expect(h.value()).toEqual(edited);
  expect(h.store.pending.size).toBe(1);
});

test("backup review ignores deletions in both directions without losing unrelated edits", async () => {
  const { deletedExerciseMarker } = await import("../src/modules/exercise-library/library-save-protocol.mjs");
  const { importLibraryRecovery } = await import("../src/modules/exercise-library/library-recovery-import.mjs");
  const archived = initial.map(row => ({ ...row, archivedAt: "2026-12-01" }));
  const markers = archived.map(row => deletedExerciseMarker(row, "2026-12-25T00:00:00Z"));
  const h = harness();
  await h.client.observe(key, text([markers[0], archived[1]]), 1);
  const extra = { id: "extra", title: "Another drill" };
  const value = text([archived[0], markers[1], extra]);
  const payload = { schema: "football-library-recovery-v1", baselines: [{ scope: "owner", key, value }] };
  await importLibraryRecovery({ payload, client: h.client, getScope: () => "owner" });
  const [review] = await h.store.list("owner");
  expect(review.change.records).toEqual([{ id: extra.id, before: null, after: extra }]);
});

test("full local storage does not block a confirmed online save",async()=>{
 const h=harness();await h.client.observe(key,text(initial),1);h.store.break(true);
 const result=await h.client.save(key,text(initial),text([{...initial[0],title:"central"},initial[1]]));
 expect(result).toMatchObject({saved:true,centrallySaved:true,cached:false});
 expect(h.value()[0].title).toBe("central");
});

test("offline journal survives a new client and replays without changing another record",async()=>{
 const h=harness();await h.client.observe(key,text(initial),1);h.online(false);
 const next=[{...initial[0],title:"offline"},initial[1]];
 expect(await h.client.save(key,text(initial),text(next))).toMatchObject({saved:true,locallySaved:true,centrallySaved:false,pending:true});
 expect(h.store.pending.size).toBe(1);
 const restored=harness({store:h.store});
 expect(JSON.parse((await restored.client.loadOffline(key)).value)[0].title).toBe("offline");
 restored.server([initial[0],{...initial[1],title:"colleague"}]);
 await restored.client.observe(key,text(restored.value()),2);await restored.client.replay();
 expect(restored.value().map(row=>row.title)).toEqual(["offline","colleague"]);
 expect(h.store.pending.size).toBe(0);
});

test("both stores failing never claim saved and keep the caller's draft untouched",async()=>{
 const h=harness();await h.client.observe(key,text(initial),1);h.online(false);h.store.break(true);
 const draft=text([{...initial[0],title:"do not lose"},initial[1]]);
 expect(await h.client.save(key,text(initial),draft)).toMatchObject({saved:false,locallySaved:false,centrallySaved:false});
 expect(JSON.parse(draft)[0].title).toBe("do not lose");
});

test("a competing change is retained separately and cannot replace the current baseline",async()=>{
 const h=harness();await h.client.observe(key,text(initial),1);
 h.server([{...initial[0],title:"colleague"},initial[1]]);
 const result=await h.client.save(key,text(initial),text([{...initial[0],title:"mine"},initial[1]]));
 expect(result).toMatchObject({saved:false,conflict:true,locallySaved:true});
 await h.client.observe(key,text(h.value()),2);
 const projected=await h.client.project(key);
 expect(JSON.parse(projected.value)[0].title).toBe("colleague");expect(projected.conflicts).toHaveLength(1);
 expect(h.store.pending.size).toBe(1);
});

test("library refresh does not resend rejected records and still syncs independent edits", async () => {
  const h = harness();
  const local = [{ ...initial[0], title: "local" }, initial[1]];
  const other = [{ ...initial[0], title: "team" }, initial[1]];
  await h.client.observe(key, text(initial), 1);
  h.server(other);
  expect(await h.client.save(key, text(initial), text(local))).toMatchObject({ conflict: true, locallySaved: true });
  const retained = await h.store.list("owner");
  await h.client.replay(); // A refresh of a different module cannot undo the rejection.
  expect(h.sent).toHaveLength(1);
  h.online(false);
  await h.client.save(key, text(local), text([local[0], { ...initial[1], title: "independent" }]));
  const restarted = harness({ store: h.store });
  restarted.server(other);
  await restarted.client.observe(key, text(other), 2);
  for (let i = 0; i < 4; i++) await restarted.client.replay();
  expect(restarted.sent.map(change => change.records[0].id)).toEqual(["b"]);
  expect(restarted.value().map(row => row.title)).toEqual(["team", "independent"]);
  expect(await h.store.list("owner")).toEqual(retained);
  expect(restarted.states.at(-1)[1]).toMatchObject({ pending: true, conflicts: [retained[0].change.id] });
});

test("submitting the same rejected library change again retains one exact copy before and after a fresh read", async () => {
  const h = harness();
  const local = [{ ...initial[0], title: "draft" }, initial[1]];
  const team = [{ ...initial[0], title: "team" }, initial[1]];
  await h.client.observe(key, text(initial), 1);
  h.server(team);
  const save = () => h.client.save(key, text(initial), text(local));
  expect(await save()).toMatchObject({ conflict: true, locallySaved: true });
  const pending = await h.store.list("owner");
  const attempts = await Promise.all([save(), save(), save()]);
  for (const result of attempts) expect(result).toMatchObject({ saved: false, conflict: true, locallySaved: true, centrallySaved: false });
  await h.client.observe(key, text(team), 2);
  await save();
  expect(h.sent).toHaveLength(1);
  expect(await h.store.list("owner")).toEqual(pending);
  expect(h.value()).toEqual(team);
  const distinct = [{ ...local[0], title: "different draft" }, initial[1]];
  expect(await h.client.save(key, text(initial), text(distinct))).toMatchObject({ conflict: true, locallySaved: true });
  expect((await h.store.list("owner")).map(row => row.change.records[0].after.title)).toEqual(["draft", "different draft"]);
});

test("a rejected library batch blocks dependent edits transitively even if their own record still matches", async () => {
  const h = harness();
  const original = [...initial, { id: "c", title: "C" }];
  const enqueue = (id, records) => h.store.putPending({ key, scope: "owner", baseRevision: 1,
    change: { schema: 1, key, id, records: records.map(i => ({
      id: original[i].id, before: original[i], after: { ...original[i], title: id },
    })) } });
  await enqueue("first", [0]);
  await enqueue("batch", [0, 1]);
  await enqueue("depends", [1]);
  await enqueue("independent", [2]);
  const team = [{ ...initial[0], title: "team" }, initial[1], original[2]];
  h.server(team);
  await h.client.observe(key, text(team), 2);
  await h.client.replay();
  expect(h.sent.map(row => row.id)).toEqual(["independent"]);
  expect((await h.store.list("owner")).map(row => row.change.id)).toEqual(["first", "batch", "depends"]);
  expect(h.value().map(row => row.title)).toEqual(["team", "B", "independent"]);
});

test("library replay waits for a compatible read and still requires a matching write receipt", async () => {
  const h = harness();
  await h.client.observe(key, text(initial), 1);
  const local = [{ ...initial[0], title: "local" }, initial[1]];
  h.online(false);
  await h.client.save(key, text(initial), text(local));
  h.online(true);
  h.server([{ ...initial[0], title: "other" }, initial[1]]);
  await h.client.observe(key, text(h.value()), 2);
  await h.client.replay();
  expect(h.sent).toHaveLength(1);
  h.server(local);
  await h.client.observe(key, text(local), 3);
  expect(h.store.pending.size).toBe(1);
  await h.client.replay();
  expect(h.sent).toHaveLength(2);
  expect(h.sent[1]).toEqual(h.sent[0]);
  expect(h.store.pending.size).toBe(0);
});

test("unconfirmed server responses cannot acknowledge or remove a journal entry",async()=>{
 const h=harness({send:async()=>({ok:true,value:text(initial),metadata:{revision:2}})});
 await h.client.observe(key,text(initial),1);
 const result=await h.client.save(key,text(initial),text([{...initial[0],title:"pending"},initial[1]]));
 expect(result.centrallySaved).toBe(false);expect(h.store.pending.size).toBe(1);
});

test("account changes during a request hide the receipt and do not replay the old owner",async()=>{
 let release;const h=harness({send:async(k,change)=>new Promise(resolve=>{release=()=>resolve({ok:true,value:text([{...initial[0],title:"private"},initial[1]]),metadata:{revision:2},libraryChange:{id:change.id}});})});
 await h.client.observe(key,text(initial),1);
 const saving=h.client.save(key,text(initial),text([{...initial[0],title:"private"},initial[1]]));
 while(!release)await new Promise(resolve=>setTimeout(resolve,0));h.scope("other");release();
 expect(await saving).toMatchObject({saved:false,staleContext:true});
 expect(await h.client.loadOffline(key)).toBeNull();await h.client.replay();expect(h.sent).toHaveLength(1);
 expect(h.store.pending.size).toBe(1);
});

test("revoked edit permission cannot send or discard queued work",async()=>{
 const h=harness();await h.client.observe(key,text(initial),1);h.online(false);
 await h.client.save(key,text(initial),text([{...initial[0],title:"pending"},initial[1]]));
 h.online(true);h.allow(false);await h.client.replay();expect(h.sent).toHaveLength(1);expect(h.store.pending.size).toBe(1);
});

test("an imported backup waits for explicit review and never replays automatically",async()=>{
 const {importLibraryRecovery}=await import("../src/modules/exercise-library/library-recovery-import.mjs");
 const h=harness();await h.client.observe(key,text(initial),1);
 const backup={schema:"football-library-recovery-v1",baselines:[{scope:"owner",key,value:text([{...initial[0],title:"Backup version"},initial[1]])}]};
 await importLibraryRecovery({payload:backup,client:h.client,getScope:()=>"owner"});
 expect(h.store.pending.size).toBe(1);await h.client.replay();expect(h.sent).toHaveLength(0);
 expect(JSON.parse((await h.client.project(key)).value)[0].title).toBe("A");
 await expect(importLibraryRecovery({payload:backup,client:h.client,getScope:()=>"another-account"})).rejects.toThrow("another account");
});

test("review based on an older central version refuses to overwrite a new colleague edit",async()=>{
 const h=harness();await h.client.observe(key,text(initial),1);h.online(false);
 await h.client.save(key,text(initial),text([{...initial[0],title:"local"},initial[1]]));
 const row=[...h.store.pending.values()][0];h.online(true);
 await h.client.observe(key,text([{...initial[0],title:"new colleague"},initial[1]]),2);
 expect(await h.client.resolvePending(row,"local",text(initial))).toMatchObject({saved:false});
 expect(h.sent).toHaveLength(1);expect(h.store.pending.size).toBe(1);
});


test("normalized editor defaults do not create false conflicts or rewrite untouched legacy records", async () => {
  const {prepareLibraryViewChange} = await import("../src/modules/exercise-library/library-view-changes.mjs");
  const raw=[{id:"a",title:"A",extra:"preserve"},{id:"b",title:"B"}];
  const view=raw.map(({id,title})=>({id,title,archivedAt:"",tags:[]}));
  const change=prepareLibraryViewChange(key,text(raw),view,[{...view[0],title:"Edited"},view[1]]);
  const operation=createLibraryChange(key,change.before,change.after,"ui");
  expect(operation.records).toHaveLength(1);
  expect(operation.records[0].before).toEqual(raw[0]);
  const server=[raw[0],{...raw[1],title:"Colleague"}];
  const saved=applyLibraryChange(text(server),operation);
  expect(saved.ok).toBe(true);
  expect(JSON.parse(saved.value)).toEqual([{...view[0],title:"Edited",extra:"preserve"},server[1]]);
});

test("an omitted library response preserves the current read and only explicit denial blocks it",async()=>{
 const {createLibrarySaveBridge}=await import("../src/modules/exercise-library/library-save-bridge.mjs");
 const views=[];
 const bridge=createLibrarySaveBridge({win:{addEventListener(){},dispatchEvent(){},CustomEvent:class{}},getScope:()=>"owner",
  isDevelopment:()=>false,canWrite:()=>true,getPending:()=>null,syncKey:async()=>({ok:false}),setCached:(key,value)=>views.push(value)});
 await bridge.prepare({[key]:text(initial)},{[key]:{revision:1}});
 await bridge.prepare({},{},{readKeys:[key]});
 expect(bridge.client.isReady(key)).toBe(true);expect(views.at(-1)).toBe(text(initial));
 await bridge.prepare({},{},{readKeys:[key],deniedKeys:[key]});
 expect(bridge.client.isReady(key)).toBe(false);expect(views.at(-1)).toBe("[]");
});


test("an invalid library payload or unavailable native read does not discard another module read",async()=>{
 const {createLibrarySaveBridge}=await import("../src/modules/exercise-library/library-save-bridge.mjs");
 const views=[]; let scope="owner";
 const bridge=createLibrarySaveBridge({win:{addEventListener(){},dispatchEvent(){},CustomEvent:class{}},getScope:()=>scope,
  isDevelopment:()=>false,canWrite:()=>true,getPending:()=>null,syncKey:async()=>({ok:false}),setCached:(key,value)=>views.push(value),readNative:()=>{throw Error("Storage denied");}});
 await bridge.prepare({[key]:"invalid"},{[key]:{revision:1}});
 expect(bridge.state(key).readError).toBe(true);expect(bridge.apply(key,"invalid")).toBe(true);expect(views).toEqual([]);
 await bridge.prepare({[key]:text(initial)},{[key]:{revision:2}});
 expect(bridge.state(key).readError).toBeUndefined();expect(views.at(-1)).toBe(text(initial));
 scope="different";
 await bridge.prepare({[key]:"invalid"},{[key]:{revision:1}});
 expect(bridge.state(key)).toEqual({scope,readError:true});
});
