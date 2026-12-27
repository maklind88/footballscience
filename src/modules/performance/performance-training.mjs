import { dateLabel } from "./performance-overview.mjs";
import { activityInputPrefix, loadMetrics, parseLoadInput, summarizePlayerWeek, summarizeSquadWeek } from "./performance-load-plan.mjs";
import { gpsSummaryMetrics, formatGpsValue } from "./performance-week-gps.mjs";

export { weekGrid } from "./performance-week-sheet.mjs";

export function doseControls(activities,review,escape) {
  if (!activities.length) return "";
  return `<section class="pr-dose" data-pr-dose>
    <header><h3>Adjust session targets</h3><select aria-label="Target session" data-pr-dose-session>
    ${activities.map((a,i)=>`<option value="${i}" ${a.id===review?.activity?.id?"selected":""}>${dateLabel(a.date)} · ${escape([a.time,a.title || a.type].filter(Boolean).join(" "))}</option>`).join("")}</select></header>
    ${loadMetrics.map(m=>`<label><strong>${m.short}</strong><input type="range" aria-label="Adjust ${m.short}" data-pr-range="${m.key}" min="0" step="1">
      <b></b><small></small></label>`).join("")}
    <details class="pr-dose-source"><summary>Set targets from a reference</summary>
      <label>Use <select data-pr-basis aria-label="Reference basis">
        <option value="same">Same session type</option><option value="match">Match GPS</option>
        <option value="saved">Saved baseline</option></select></label>
      <label>Target % <input data-pr-percent type="number" min="0" max="300" step="1" placeholder="%" aria-label="Reference percentage"></label>
      <button type="button" class="pr-link" data-pr-apply>Fill empty targets</button>
      <p data-pr-preview aria-live="polite"></p>
      <small>Staff choose the percentage. Same type uses the player baseline first, then similar GPS sessions, position or team. Match GPS uses only matches, including partial appearances. Check minutes before applying.</small>
    </details>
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
  const controls = [...panel.querySelectorAll("[data-pr-range]")];
  const basis = panel.querySelector("[data-pr-basis]");
  const percent = panel.querySelector("[data-pr-percent]");
  const apply = panel.querySelector("[data-pr-apply]");
  const baseline = (m,session) => {
    const data = root.querySelector(`[data-pr-base="${m.key}"]`)?.dataset || {};
    const type = basis.value === "match" ? "match" : session.type;
    if (basis.value !== "saved" && data[type+"Count"] && (basis.value==="match" || data.prOrigin !== "Player")) {
      return {base:Number(data[type]),source:type+" GPS · n="+data[type+"Count"]};
    }
    if (basis.value !== "match" && data.prOrigin) return {base:Number(data.prFallback),source:data.prOrigin+" baseline"};
    return {};
  };
  const suggestions = () => loadMetrics.map(m=>{
    const session = sessions[Number(choice.value)];
    const {base,source} = baseline(m,session);
    const value = Math.round(base * percent.valueAsNumber / 100);
    return {m,source,field:field(session.id,m),value:percent.validity.valid && value>=0 && value<=1000000 ? value : null};
  });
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
      const {base,source} = baseline(m,session);
      const v = own[m.key];
      const label = Number.isNaN(v) ? "Check input" : v==null ? "Not set":formatGpsValue(v,m);
      if (!range.matches(":active")) range.max = Math.min(1000000,Math.ceil(Math.max([12000,1200,400][i],(base || 0)*1.5,v || 0)));
      range.value = v || 0;
      range.setAttribute("aria-valuetext",label);
      range.nextElementSibling.textContent = label;
      const actual = gpsSummaryMetrics(planning.gps.getActual(selected.id,session.id))?.[m.key];
      const ratio = base>0 && Number.isFinite(v) ? Math.round(100*v/base)+"% of "+source : source || basis.value==="saved" ? "No saved baseline" : "Insufficient "+(basis.value==="match"?"match":session.type)+" history";
      range.parentElement.querySelector("small").textContent = ratio + (Number.isFinite(actual) ? " · GPS "+formatGpsValue(actual,m) : "");
      const {total,count} = avg[m.key];
      impact.querySelectorAll("strong")[i].textContent = formatGpsValue(player[m.key].total,m)+" / "+formatGpsValue(count?total/count:null,m);
      const goal = group==="training" ? draft.getWeekGoalPerPlayer(planning.week)[m.key] : null;
      impact.querySelectorAll("small")[i].textContent = count+" of "+teamPlayers.length+" planned" +
        (Number.isFinite(goal) ? " · team goal "+formatGpsValue(goal,m) : "");
    });
    const preview = suggestions();
    apply.disabled = !preview.some(item=>item.value!==null && !item.field.value.trim());
    panel.querySelector("[data-pr-preview]").textContent = preview.map(({m,source,value,field})=>
      m.short+" · "+(field.value.trim() ? "keep existing" : !source ? "no reference" : formatGpsValue(value,m)+" ("+source+")")).join("   /   ");
    impact.querySelector("p").textContent = (group==="training"?"Training":"Match estimates")+" preview · player / squad average";
  };
  controls.forEach((r,i)=>r.oninput=()=>{
    const m = loadMetrics[i];
    const input = field(sessions[Number(choice.value)].id,m);
    input.value = String(Number(r.value)/m.scale);
    input.dispatchEvent(new Event("input",{bubbles:true}));
  });
  apply.onclick = () => {
    for (const {field,value,m} of suggestions()) {
      if (value===null || field.value.trim()) continue;
      field.value=String(value/m.scale);
      field.dispatchEvent(new Event("input",{bubbles:true}));
    }
    refresh();
  };
  basis.onchange = refresh;
  percent.oninput = refresh;
  percent.onkeydown = e => { if (e.key==="Enter") e.preventDefault(); };
  choice.onchange = refresh;
  form.addEventListener("input",e=>{if(e.target.matches('input[name^="activity-"]')) refresh();});
  root.querySelector("[data-pr-reference-player]")?.addEventListener("pr-reference-ready",refresh);
  refresh();
}
