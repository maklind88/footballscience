import { dateLabel, weekDates, shiftDate } from "./performance-overview.mjs";
import { loadMetrics, playerTargetInputPrefix, activityFormKey } from "./performance-load-plan.mjs";

// Reuse individual targets only. A stale response, duplicate plan or unrelated
// roster identity must never supply defaults to the current form.
export function templateTargets(data,source,ids) {
  const result = new Map();
  if (!data?.canEdit || data.week!==weekDates(source.date)[0] ||
      !data.planningSources?.activityIds?.includes(source.id)) return result;
  const players = new Set(data.planningSources.playerIds);
  for (const row of data.records) {
    if (row.kind!=="plan" || row.activityId!==source.id || !row.subjectKey?.startsWith("player:")) continue;
    const id = row.subjectKey.slice(7);
    if (!ids.has(id) || !players.has(id)) continue;
    result.set(id,result.has(id)?null:row.targets);
  }
  return result;
}

export function mountReuse(root,planning) {
  const host = root.querySelector("[data-pr-reuse]");
  if (!host) return;
  const {teamPlayers,events,draft,activityId,review,escape,week,readWeek,readTeamInput} = planning;
  const current = review.activity;
  if (!current || activityId!==current.id) return;
  const start = shiftDate(current.date,-28);
  const previous = events.filter(a=>a.type===current.type && !a.canceled && !a.cancelled && !["canceled","cancelled","postponed"].includes(a.status) && a.date>=start && a.date<current.date && a.id!==current.id)
    .sort((a,b)=>b.date.localeCompare(a.date));
  host.innerHTML = `<div><label>Start from <select aria-label="Target template">
    <option value="">Saved player baselines</option>
    ${previous.map((a,i)=>`<option value="${i}">${escape([dateLabel(a.date),a.time,a.title || a.type].filter(Boolean).join(" · "))}</option>`).join("")}
    </select></label>
    <label><input type="number" value="100" min="0" max="300" step="1" aria-label="Template percentage"> %</label>
    <button type="button" class="pr-link">Preview targets</button></div>
    <small>Use selected players only. Existing targets and manual changes stay untouched. Review the draft before saving.</small>
    <div data-pr-proposal></div>`;
  const form = host.closest("form");
  const select = host.querySelector("select");
  const scale = host.querySelector("input");
  const output = host.querySelector("[data-pr-proposal]");
  let request = 0;
  const invalidate = () => { request++; output.replaceChildren(); };
  form.addEventListener("input",invalidate);
  form.addEventListener("change",invalidate);
  host.addEventListener("keydown",e=>{if(e.key==="Enter" && e.target===scale) e.preventDefault();});
  host.querySelector("button").onclick = async () => {
    const version = ++request;
    const ids = new Set(new FormData(form).getAll("selected-player"));
    if (!ids.size) {output.textContent="Select a unit or check individual players first.";return;}
    const pct = scale.valueAsNumber;
    if (!Number.isInteger(pct) || !scale.validity.valid) {output.textContent="Enter a percentage from 0 to 300.";return;}
    const source = select.value==="" ? null : previous[Number(select.value)];
    let values;
    if (source && weekDates(source.date)[0]!==week) {
      output.textContent="Reading saved targets…";
      try {
        const data = await readWeek(weekDates(source.date)[0]);
        if (version!==request || !host.isConnected) return;
        values = templateTargets(data,source,ids);
      } catch {
        if (version===request && host.isConnected) output.textContent="Previous plan unavailable. Try another session.";
        return;
      }
    }
    const changes = [];
    const preview = [];
    for (const player of teamPlayers.filter(p=>ids.has(p.id))) {
      const base = draft.getReference(player);
      const targets = source ? values ? values.get(player.id) : draft.getTargets(player.id,source.id) : null;
      const cells = [];
      for (const m of loadMetrics) {
        const raw = source ? targets?.[m.key] : base[m.key]?.value;
        const field = playerTargetInputPrefix(player.id)+m.key;
        const input = form.elements.namedItem(field);
        const scaled = Math.round(raw*pct/100);
        if (!Number.isSafeInteger(raw) || raw<0 || raw>1000000 || scaled>1000000 ||
          !input || input.disabled || input.value.trim() || readTeamInput(activityFormKey(activityId),field)!==undefined) continue;
        changes.push({input,value:String(scaled/m.scale)});
        cells.push(m.short+" "+scaled/m.scale+" "+m.unit+(source?"":" · "+base[m.key].source));
      }
      if (cells.length) preview.push(`<li><b>${escape(player.name)}</b> · ${escape(cells.join(" / "))}</li>`);
    }
    if (!changes.length) { output.textContent="No empty fields with a matching reference."; return; }
    output.innerHTML=`<details><summary>${changes.length} targets for ${preview.length} of ${ids.size} selected players</summary><ul>${preview.join("")}</ul></details>
      <button type="button" class="pr-link">Apply draft</button>`;
    output.querySelector("button").onclick=()=>{
      if (version!==request || !host.isConnected) return;
      for (const {input,value} of changes) {
        if (input.disabled || input.value.trim()) continue;
        input.value=value;
        input.dispatchEvent(new Event("input",{bubbles:true}));
      }
      output.textContent="Draft applied. Review the individual targets and save when ready.";
    };
  };
}
