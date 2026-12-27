import { mountReuse } from "./performance-reuse.mjs";
import { mountWeekSheet } from "./performance-week-sheet.mjs";
import { mountDose } from "./performance-training.mjs";
import { measures, valueLabel, renderComparisonTable } from "./performance-session-comparison.mjs";
import { staffComparison } from "./performance-internal-load.mjs";
import { gpsSummaryMetrics } from "./performance-week-gps.mjs";

export function daySources({review:{activity,day},canRead,teamPlayers,draft,escape}) {
  const blocks = day.plan?.blocks || [];
  const total = blocks.reduce((n,b)=>n+(b.minutes || 0),0);
  const planned = teamPlayers.filter(p=>Number.isFinite(draft.getTargets(p.id,activity.id)?.distance)).length;
  const sources = [["schedule","Schedule"],["periodization","Periodization"],["session-planner","Session Planner"]];
  const sourcesNav = sources.filter(([id])=>canRead?.(id)).map(([id,title])=>`<button type="button" class="pr-link" data-pr-action="source" data-pr-date="${day.date}" data-pr-value="${id}">${title} ↗</button>`).join("");
  return `<div class="pr-sources">
    <nav>${sourcesNav}</nav>
    <p>${escape([day.matchContext,day.physicalLoad,planned+" of "+teamPlayers.length+" with distance targets for this session"].filter(Boolean).join(" · "))}</p>
    ${total ? `<div class="pr-blocks" aria-hidden="true">${blocks.filter(b=>b.minutes>0).map(b=>`<span title="${escape(b.title)} · ${b.minutes} min" style="flex:${b.minutes}"></span>`).join("")}</div>`:""}
    ${total && !day.plan.hasUntimedBlocks ? `<label>Preview day duration <input type="number" value="${total}" min="1" max="1440" step="1" data-pr-duration="${total}"> min</label>
      <output aria-live="polite">${total} min planned</output>
      <small>All blocks for this day. A preview leaves the plan and player targets unchanged.</small>`:""}
  </div>`;
}

function rosterTable(context, ratings, mode) {
  const {review:{activity},teamPlayers,gps,escape,reviewCheckins:view,participation} = context;
  const check = mode==="responses";
  const staff = check ? staffComparison(activity,view,participation) : null;
  const linked = new Set(view?.linkedPlayerIds);
  const wellness = new Set(view?.wellness?.filter(r=>r.date===activity.date).map(r=>r.playerId));
  const indices = mode==="volume" ? [0,1,2,3,4] : [0,5,6,10,7];
  const labels = check ? ["FS Player","Wellness","RPE","Played / trained","Session RPE"] :
    indices.map(i=>[measures[i].label,measures[i].unit].filter(Boolean).join(" · "));
  const rows = teamPlayers.map(player=>{
    const {id} = player;
    const r = gps.getActual(id,activity.id);
    const internal = staff?.read(id);
    const display = (v,u)=>Number.isFinite(v) ? v+" "+u : "—";
    const cells = check ? [linked.has(id) ? "Linked":"Not linked",wellness.has(id) ? "Received":"—",
      ratings?.has(id) ? ratings.get(id) ?? "Pending" : "—",display(internal?.minutes,"min"),display(internal?.srpe,"AU")] :
      indices.map(i=>{
        const key = i===3 ? "hsr" : i===4 ? "sprint" : null;
        if (key && Number.isFinite(r?.metrics?.[key]) && !Number.isFinite(gpsSummaryMetrics(r)?.[key])) return "In review";
        return valueLabel(measures[i].read(r),measures[i]);
      });
    return `<tr><th scope="row"><button type="button" class="pr-link" data-pr-action="${check?"player-checkins":"compare-player"}" data-pr-date="${activity.date}" data-pr-value="${escape(id)}">${escape(player.name)}</button></th>
      ${cells.map(c=>`<td>${c}</td>`).join("")}</tr>`;
  }).join("");
  return `<div class="pr-table-wrap" tabindex="0"><table class="pr-table"><thead><tr><th scope="col">Player</th>${labels.map(l=>`<th scope="col">${l}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function sessionTools(context, ratings) {
  const {teamPlayers,gps,review:{activity},reviewCheckins,participation} = context;
  const collected = teamPlayers.filter(p=>gps.getActual(p.id,activity.id)).length;
  const ready = reviewCheckins?.phase === "ready";
  return `${collected ? `<details class="pr-roster-tool" data-pr-switch><summary>GPS by player · ${collected} measured</summary>
    <select aria-label="GPS measures" data-pr-choice><option value="volume">Volume</option><option value="movement">Movement</option></select>
    <div data-pr-display="volume">${rosterTable(context,ratings,"volume")}</div>
    <div data-pr-display="movement" hidden>${rosterTable(context,ratings,"movement")}</div>
    <p>GPS time is device duration. Unconfirmed speed zones stay in review. Select a player to compare.</p></details>`:""}
    ${ready && teamPlayers.length ? `<details class="pr-roster-tool"><summary>Wellness &amp; RPE by player</summary>
      ${rosterTable(context,ratings,"responses")}
      <p>Wellness is for the day. Effort is for this activity. ${!participation ? "Participation requires staff access." : participation.phase==="ready" ? "Session RPE = reported effort × staff-recorded minutes." : "Participation unavailable or loading."}</p></details>`:""}`;
}

// Keep the chart and the comparison table on the same group across rerenders.
export function createSessionTools(root) {
  let position = "auto";
  const choices = new Map();
  const comparisonIds = new Set();
  function mount(planning) {
    const body = root.querySelector("[data-pr-comparison-body]");
    if (body) {
      const {teamPlayers:players} = planning;
      for (const id of comparisonIds) if (!players.some(p=>p.id===id)) comparisonIds.delete(id);
      const refresh = (open,focus) => {
        if (open || comparisonIds.size) body.innerHTML = renderComparisonTable({...planning,players,comparisonIds});
        const box = body.querySelector("[data-pr-custom]");
        if (!box) return;
        box.open = open;
        box.querySelector("[data-pr-done]").onclick = () => {
          box.open = false;
          box.querySelector("summary").focus();
        };
        box.onchange = e => {
          const {checked,value} = e.target;
          if (checked) comparisonIds.add(value);
          else comparisonIds.delete(value);
          position = comparisonIds.size ? "Selection" : "auto";
          refresh(true,value);
        };
        box.querySelector("[data-pr-clear-selection]").onclick = () => {
          comparisonIds.clear();
          position = "auto";
          refresh(true);
        };
        if (open) ([...box.querySelectorAll("input")].find(el=>el.value===focus) || box.querySelector("summary")).focus({preventScroll:true});
        mountControls(root,choices);
        mountPosition();
      };
      refresh(false);
    }
    mountReuse(root,planning);
    mountDose(root,planning);
    mountWeekSheet(root,planning,choices);
    if (!body) mountControls(root,choices);
  }
  function mountPosition() {
    const filter = root.querySelector("[data-pr-position]");
    if (filter) {
      if (![...filter.options].some(o => o.value === position)) position = "auto";
      filter.value = position;
      const update = () => {
        position = filter.value;
        const group = position === "auto" ? filter.dataset.prOwn : position;
        const reference = !group || group === "squad" ? "Squad avg" : group;
        for (const delta of root.querySelectorAll("[data-pr-difference]")) {
          delta.hidden = delta.dataset.prDifference !== reference;
        }
        for (const cell of root.querySelectorAll("[data-pr-comparison-body] [data-pr-group]")) {
          cell.hidden = !!group && ![group, "Squad avg"].includes(cell.dataset.prGroup);
        }
      };
      filter.onchange = update;
      update();
    }

  }
  return {mount, reset() { choices.clear(); comparisonIds.clear(); position = "auto"; }};
}

function mountControls(root,choices) {
  for (const select of root.querySelectorAll("[data-pr-choice]")) {
    const key = select.getAttribute("aria-label");
    if ([...select.options].some(o=>o.value===choices.get(key))) select.value=choices.get(key);
    select.onchange = () => {
      choices.set(key,select.value);
      for (const el of select.closest("[data-pr-switch]").querySelectorAll("[data-pr-display]"))
        el.hidden = el.dataset.prDisplay!==select.value;
    };
    select.onchange();
  }
  const input = root.querySelector("[data-pr-duration]");
  if (input) input.oninput = () => {
    const delta = input.valueAsNumber-Number(input.dataset.prDuration);
    input.closest(".pr-sources").querySelector("output").textContent = !Number.isFinite(delta) || !input.validity.valid
      ? "Enter 1–1440 minutes" : delta===0 ? "As planned" : Math.abs(delta)+" min "+(delta<0?"shorter":"longer")+" · review player targets";
  };
}
