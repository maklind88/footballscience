import { dateLabel } from "./performance-overview.mjs";
import { activityInputPrefix, loadMetrics, parseLoadInput, summarizePlayerWeek, summarizeSquadWeek } from "./performance-load-plan.mjs";
import { gpsSummaryMetrics, formatGpsValue } from "./performance-week-gps.mjs";

export function weekGrid({days,teamPlayers,escape,showGps,gps,draft}) {
  if (!teamPlayers.length || !days.some(d=>d.activities.length)) return '<p class="pr-placeholder">No players or activities to review this week.</p>';
  const columns = [...days.map(d=>d.activities),days.flatMap(d=>d.activities.filter(a=>a.type!=="match"))];
  const options = loadMetrics.map(m=>`<option value="${m.key}">${m.short} · ${m.unit}</option>`).join("");
  const headers = days.map(d=>`<th scope="col">${dateLabel(d.date,{weekday:"short",day:"numeric"})}
    <small>${escape(d.matchContext || d.matchDay || "")}</small></th>`).join("");
  const reading = (p,activities,key,actual) => {
    const values = activities.map(a=>(actual ? gpsSummaryMetrics(gps.getActual(p.id,a.id)) : draft.getTargets(p.id,a.id))?.[key]).filter(Number.isFinite);
    return {n:values.length,v:values.length ? values.reduce((a,b)=>a+b,0) : null};
  };
  const tables = loadMetrics.map(m=>{
    const cells = (player) => columns.map(activities=>{
      const result = actual=>{
        const rows = (player ? [player] : teamPlayers).map(p=>reading(p,activities,m.key,actual)).filter(r=>r.n);
        const mean = rows.length ? rows.reduce((total,r)=>total+r.v,0)/rows.length : null;
        const partial = rows.some(r=>r.n<activities.length);
        return `<span>${formatGpsValue(mean,m)}${partial?"*":""}${!player && rows.length ? `<small>n = ${rows.length}</small>`:""}</span>`;
      };
      return `<td>${result(false)}${showGps ? result(true):""}</td>`;
    }).join("");
    return `<div data-pr-display="${m.key}" class="pr-table-wrap" ${m.key==="distance"?"":"hidden"} tabindex="0">
      <table class="pr-table pr-week-grid"><thead><tr><th scope="col">Player</th>${headers}<th scope="col">Training</th></tr></thead>
      <tbody><tr><th scope="row">Squad avg</th>${cells(null)}</tr>
      ${teamPlayers.map(p=>`<tr><th scope="row"><button type="button" data-pr-action="plan-player" data-pr-value="${escape(p.id)}" class="pr-link">${escape(p.name)}</button></th>${cells(p)}</tr>`).join("")}</tbody></table></div>`;
  });
  return `<section class="pr-roster-tool" data-pr-switch><header><h3>Week at a glance</h3>
    <select data-pr-choice aria-label="Weekly measure">${options}</select></header>
    <p>Saved plan${showGps ? " / GPS in blue":""} · daily totals include matches. Training excludes matches. * Partial coverage. Select a player to adjust targets.</p>${tables.join("")}</section>`;
}

export function doseControls(activities,review,escape) {
  if (!activities.length) return "";
  return `<section class="pr-dose" data-pr-dose>
    <header><h3>Adjust session targets</h3><select aria-label="Target session" data-pr-dose-session>
    ${activities.map((a,i)=>`<option value="${i}" ${a.id===review?.activity?.id?"selected":""}>${dateLabel(a.date)} · ${escape([a.time,a.title || a.type].filter(Boolean).join(" "))}</option>`).join("")}</select></header>
    ${loadMetrics.map(m=>`<label><strong>${m.short}</strong><input type="range" aria-label="Adjust ${m.short}" data-pr-range="${m.key}" min="0" step="1">
      <b></b><small></small></label>`).join("")}
    <div data-pr-impact aria-live="polite"><p></p><div>${loadMetrics.map(m=>`<div>${m.short}<strong></strong><small></small></div>`).join("")}</div></div>
    <small>Use the fields below to enter exact values or clear targets. Save to update the week.</small>
  </section>`;
}

export function mountDose(root,planning) {
  const panel = root.querySelector("[data-pr-dose]");
  if (!panel) return;
  const {draft,teamPlayers,days,selected} = planning;
  const form = panel.closest("form");
  const sessions = days.flatMap(d=>d.activities);
  const choice = panel.querySelector("select");
  const field = (id,m) => form.elements.namedItem(activityInputPrefix({id})+m.key);
  const controls = [...panel.querySelectorAll("input")];
  const baseline = m => Number(root.querySelector(`[data-pr-base="${m.key}"]`)?.dataset.prValue);
  const targets = (id,activity) => id===selected.id ?
    Object.fromEntries(loadMetrics.map(m=>{
      const parsed = parseLoadInput(field(activity,m).value,m);
      return [m.key,parsed===undefined?NaN:parsed];
    })) : draft.getTargets(id,activity);
  const refresh = () => {
    const session = sessions[Number(choice.value)];
    const own = targets(selected.id,session.id);
    const group = session.type==="match" ? "matches":"training";
    const player = summarizePlayerWeek({getTargets:targets},selected.id,sessions)[group];
    const avg = summarizeSquadWeek(teamPlayers,sessions,targets)[group];
    const impact = panel.querySelector("[data-pr-impact]");
    loadMetrics.forEach((m,i)=>{
      const range = controls[i];
      const base = baseline(m);
      const v = own[m.key];
      const label = Number.isNaN(v) ? "Check input" : v==null ? "Not set":formatGpsValue(v,m);
      if (!range.matches(":active")) range.max = Math.min(1000000,Math.ceil(Math.max([12000,1200,400][i],(base || 0)*1.5,v || 0)));
      range.value = v || 0;
      range.setAttribute("aria-valuetext",label);
      range.nextElementSibling.textContent = label;
      range.parentElement.querySelector("small").textContent = base>0 && Number.isFinite(v) ? Math.round(100*v/base)+"% of reference" : base>0 ? "Reference "+formatGpsValue(base,m) : "No reference ratio";
      const {total,count} = avg[m.key];
      impact.querySelectorAll("strong")[i].textContent = formatGpsValue(player[m.key].total,m)+" / "+formatGpsValue(count?total/count:null,m);
      impact.querySelectorAll("small")[i].textContent = count+" of "+teamPlayers.length+" planned";
    });
    impact.querySelector("p").textContent = (group==="training"?"Training":"Match estimates")+" preview · player / squad average";
  };
  controls.forEach((r,i)=>r.oninput=()=>{
    const m = loadMetrics[i];
    const input = field(sessions[Number(choice.value)].id,m);
    input.value = String(Number(r.value)/m.scale);
    input.dispatchEvent(new Event("input",{bubbles:true}));
  });
  choice.onchange = refresh;
  form.addEventListener("input",e=>{if(e.target.matches('input[name^="activity-"]')) refresh();});
  root.querySelector("[data-pr-reference-player]")?.addEventListener("pr-reference-ready",refresh);
  refresh();
}
