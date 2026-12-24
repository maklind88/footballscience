import { columns,decodeSource,inspectBatch,protocols,staged } from "./performance-intake.mjs";
import { entryView,esc,filters,options,previewRows,results } from "./performance-register-views.mjs";

function context({planning,date,today,checkins,playerId}) {
  const players = planning.teamPlayers;
  const names = new Map(players.map(p=>[p.id,p.name]));
  const activities = new Map(planning.days.flatMap(d=>d.activities).filter(a=>planning.editableActivity(a.id)).map(a=>[a.id,a]));
  const blocks = planning.days.flatMap(day=>(day.plan?.blocks||[]).filter(b=>b.exerciseId&&b.blockId).map(b=>({...b,date:day.date})));
  const scope = {activities,today,dates:new Set(planning.days.map(d=>d.date)),players:new Set(names.keys()),blocks};
  return {names,players,date,blocks,scope,week:planning.week,playerId,checkins};
}

async function readInput(ctx,form,kind,mode) {
  if (mode==="file") {
    const file = form.querySelector('[type="file"]').files[0];
    if (file.size>160000) throw new Error("Split into batches of up to 160 kB.");
    return new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
  }
  if (mode==="paste") return form.elements.raw.value;
  const r = Object.fromEntries(new FormData(form));
  delete r.label;
  if (kind==="test") r.unit=protocols[r.test][1];
  else r.date=ctx.scope.activities.get(r.activityId)?.date;
  if (kind==="drill") {
    const block=ctx.blocks[Number(r.block)];
    if (!block||block.date!==r.date) throw new Error("Choose a block from the same day.");
    delete r.block;
    r.blockId=block.blockId;
    r.exerciseId=block.exerciseId;
  }
  return JSON.stringify([r]);
}

async function request(provider,ctx,kind,weeks,signal,body,history=false) {
  const token=await provider();
  if (!token) throw new Error("Sign in to use the register.");
  const params=new URLSearchParams({view:"source-register",week:ctx.week,kind,weeks,...(history?{history:"1"}:{})});
  const response=await fetch("/api/performance-load-plan?"+params,{
    signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),cache:"no-store",
    headers:{Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},
    ...(body?{method:"POST",body:JSON.stringify(body)}:{}),
  });
  const result=await response.json();
  if (!response.ok||!result.ok||result.week!==ctx.week||result.kind!==kind||
      !Number.isSafeInteger(result.revision)||!Array.isArray(result.items)) throw new Error(result.reason||"Register unavailable.");
  return result;
}

function workspace(node,ctx,provider,signal,start,entry,add) {
  let kind=start, mode="manual", source, draft, version=0, requestId=0, history=false;
  const selection={group:"",player:ctx.playerId||"",weeks:kind==="test"&&!entry?"4":"1"};
  const query=s=>node.querySelector(s);
  const status=message=>{query("[role=status]").textContent=message;};
  const refresh=()=>{query("[data-results]").innerHTML=source?results(ctx,kind,source.items,selection,history):"";};
  function clear() {
    version++;
    draft=null;
    query("[data-preview]")?.replaceChildren();
  }
  async function load() {
    clear();
    const id=++requestId;
    source=null;
    status("Loading register…");
    refresh();
    try {
      const data=await request(provider,ctx,kind,selection.weeks,signal,null,history);
      if (id!==requestId||signal.aborted) return;
      source=data;
      status(ctx.week+" · "+data.items.length+" records · weekly revision "+data.revision);
      refresh();
    } catch {
      if (id!==requestId||signal.aborted) return;
      status("Register unavailable. Preview only.");
      query("[role=status]").insertAdjacentHTML("beforeend",' <button class="pr-link" type="button" data-retry>Retry</button>');
    }
  }
  function render() {
    node.innerHTML=(entry?entryView(ctx,kind,mode):filters(ctx,kind,selection))+
      '<p role="status"></p>'+(entry?'<div><button type="button" class="pr-link" data-history>Revision history ›</button></div>':"")+
      '<div data-results></div>';
    history=false;
    void load();
  }
  node.oninput=e=>{
    if (!e.target.closest("form")) return;
    clear();
    if (e.target.name==="raw"||e.target.type==="file") query("[data-columns]").replaceChildren();
  };
  node.onchange=e=>{
    const {name,value}=e.target;
    if (name==="mode"||name==="kind") {
      if (name==="mode") mode=value;
      else kind=value;
      render();
    } else if (name==="weeks") {
      selection.weeks=value;
      void load();
    } else if (name==="group"||name==="player") {
      selection[name]=value;
      if (name==="group") selection.player="";
      query("header").outerHTML=filters(ctx,kind,selection);
      refresh();
    }
  };
  node.onsubmit=async e=>{
    e.preventDefault();
    clear();
    const current=version;
    const form=e.target;
    const preview=query("[data-preview]");
    try {
      const raw=await readInput(ctx,form,kind,mode);
      if (current!==version||signal.aborted) return;
      const fields=columns(kind);
      const {headers}=decodeSource(raw);
      const mapping=Object.fromEntries([...form.querySelectorAll("[data-column]")].map(c=>[c.dataset.column,c.value]));
      if (mode!=="manual"&&headers.some(h=>!fields.includes(h))&&!Object.keys(mapping).length) {
        query("[data-columns]").innerHTML=headers.map(h=>
          `<label>${esc(h)}<select required data-column="${esc(h)}">${options([["","Choose field"],...fields.map(f=>[f,f])],h)}</select></label>`).join("");
        preview.textContent="Match each column to a field and unit. Review again to validate.";
        return;
      }
      const batch=inspectBatch(kind,raw,ctx.scope,mapping,source?.items||[]);
      preview.innerHTML=previewRows(ctx,batch,source?.items||[]);
      if (batch.issues.length||!source||history) return;
      draft={week:ctx.week,revision:source.revision,mapping,raw,label:form.elements.label.value,version:1,mode:"commit"};
      preview.insertAdjacentHTML("beforeend",`<button type="button" class="pr-plan-primary" data-commit>${staged(kind)?"Save for review only":"Confirm and save"}</button>`);
    } catch (error) {preview.textContent=error.message;}
  };
  node.onclick=async e=>{
    const button=e.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-retry")) return void load();
    if (button.hasAttribute("data-history")) {
      history=!history;
      button.textContent=history?"Return to entry ›":"Revision history ›";
      query("form").hidden=history;
      return void load();
    }
    if (button.dataset.add) return add(button.dataset.add,selection.player);
    if (!button.hasAttribute("data-commit")||!draft) return;
    const body=draft;
    draft=null;
    const disable=value=>node.querySelectorAll("input,textarea,select,button").forEach(n=>{n.disabled=value;});
    disable(true);
    try {
      const result=await request(provider,ctx,kind,"1",signal,body);
      if (signal.aborted) return;
      source=result;
      clear();
      status(result.changed+" changed · revision "+result.revision+(staged(kind)?" · review only":""));
      refresh();
      if (mode!=="manual") {
        query("form").reset();
        query("[data-columns]").replaceChildren();
      }
    } catch (error) {
      if (signal.aborted) return;
      query("[data-preview]").textContent=error.message;
      status("Save not confirmed. Reload and check before retrying.");
      source=null;
      query("[role=status]").insertAdjacentHTML("beforeend",' <button class="pr-link" type="button" data-retry>Reload</button>');
    } finally {disable(false);}
  };
  render();
}

export function createRegister(provider,add) {
  let current;
  const reset=()=>{current?.controller.abort();current=null;};
  function mount(node,props) {
    if (!node||!provider||!props.planning?.canEdit||props.planning.phase!=="ready") {
      reset();
      if (node) node.textContent=props.planning?.phase==="loading"?"Loading…":"Performance staff access required.";
      return;
    }
    const ctx=context(props);
    const key=JSON.stringify([props.view,props.kind,ctx.week,ctx.date,ctx.today,ctx.playerId,ctx.players,
      [...ctx.scope.activities.values()].map(a=>[a.id,a.date,a.title,a.type]),ctx.blocks,ctx.checkins?.phase]);
    if (key===current?.key) return node.replaceWith(current.node);
    reset();
    current={key,node,controller:new AbortController()};
    workspace(node,ctx,provider,current.controller.signal,props.kind,props.view==="intake",add);
  }
  return {reset,mount};
}
