import { dateLabel } from "./performance-overview.mjs";
import { loadMetrics } from "./performance-load-plan.mjs";
import { gpsSummaryMetrics, formatGpsValue, deltaText } from "./performance-week-gps.mjs";
import { positionGroup } from "./performance-squad-roster.mjs";

export function weekSample(players, activities, read) {
  const rows = players.map(p => activities.map(a => read(p.id, a.id)));
  const totals = rows.map(row => row.filter(Number.isFinite)).filter(row => row.length);
  const sum = values => values.reduce((a,b)=>a+b,0);
  return {
    n: totals.length,
    full: totals.filter(row=>row.length===activities.length).length,
    sessions: activities.filter((_,i)=>rows.some(row=>Number.isFinite(row[i]))).length,
    mean: totals.length ? sum(totals.map(sum))/totals.length : null,
  };
}

export function weekGrid({days,teamPlayers,escape}) {
  if (!teamPlayers.length || !days.some(d=>d.activities.length)) return '<p class="pr-placeholder">No players or activities to review this week.</p>';
  const groups = [...new Set(teamPlayers.map(positionGroup).filter(Boolean))].sort();
  return `<section class="pr-roster-tool" data-pr-sheet>
    <header><h3>Week at a glance</h3>
      <div class="pr-sheet-filters">
        <select aria-label="Weekly group"><option value="">Whole squad</option><option value="out">Outfield</option>
          ${groups.map(g=>`<option value="role-${escape(g)}">${escape(g)}</option>`).join("")}
        </select>
        <select aria-label="Weekly measure" data-pr-week-measure>${loadMetrics.map(m=>`<option value="${m.key}">${m.short} · ${m.unit}</option>`).join("")}</select>
        <select aria-label="Weekly coverage"><option value="">All players</option><option value="planned">With targets</option>
          <option value="missing">Missing targets</option><option value="paired">Plan &amp; GPS</option><option value="complete">Complete GPS</option>
        </select>
      </div>
    </header><div data-pr-results></div></section>`;
}

function renderSheet({days,teamPlayers,escape,showGps,gps,draft}, [group,key,filter]) {
  const metric = loadMetrics.find(m=>m.key===key);
  const training = days.flatMap(d=>d.activities.filter(a=>a.type!=="match"));
  const plan = (p,a)=>draft.getTargets(p,a)?.[key];
  const actual = (p,a)=>gpsSummaryMetrics(gps.getActual(p,a))?.[key];
  const paired = (p,a)=>gps.getActual(p,a)?.comparable?.includes(key) && Number.isFinite(plan(p,a)) && Number.isFinite(actual(p,a));
  const outfield = ["Defender","Midfielder","Forward"];
  const players = teamPlayers.filter(p=>{
    if (group==="out" ? !outfield.includes(positionGroup(p)) : group && group!=="role-"+positionGroup(p)) return false;
    if (!filter) return true;
    if (filter==="paired") return training.some(a=>paired(p.id,a.id));
    if (filter==="complete") return training.length && training.every(a=>Number.isFinite(actual(p.id,a.id)));
    return training.some(a=>Number.isFinite(plan(p.id,a.id)) === (filter==="planned"));
  });
  if (!players.length) return '<p role="status">No players match these training filters. Try All players or a different measure.</p>';
  const summary = weekSample(players,training,plan);
  const count = players.length;
  const columns = [...days.map(d=>d.activities),training];
  const label = (value)=>formatGpsValue(value,metric);
  function cells(roster,team) {
    return columns.map(activities=>{
      const result = read=>{
        const {mean,n,full} = weekSample(roster,activities,read);
        if (n===0) return "<span>—</span>";
        const value = label(mean);
        const sample = team ? `<small>${n} / ${roster.length}${n===1 && roster.length>1?" · individual":""}</small>` : "";
        return `<span>${value}${full<n?"*":""}${sample}</span>`;
      };
      return `<td>${result(plan)}${showGps?result(actual):""}</td>`;
    }).join("");
  }
  const headers = days.map(d=>{
    const title = dateLabel(d.date,{weekday:"short",day:"numeric"});
    const first = d.activities[0];
    const jump = first ? `<button class="pr-link" type="button" data-pr-action="open-review"
      data-pr-date="${d.date}" data-pr-value="${escape(first.id)}" aria-label="Open ${title} session">${title} ›</button>` : title;
    return `<th scope="col">${jump}<small>${escape(d.matchContext || d.matchDay || "")}</small></th>`;
  }).join("");
  const deltas = weekSample(players,training,(p,a)=>paired(p,a)?actual(p,a)-plan(p,a):null);
  return `<div class="pr-sheet-status" role="status"><strong>${metric.short} · ${summary.n} of ${count} with training targets</strong>
      <span>${summary.sessions} of ${training.length} ${training.length===1?"session":"sessions"} planned · ${summary.full} ${summary.full===1?"player":"players"} with a full plan</span>
      ${showGps ? `<span>${deltas.n>1?deltaText(deltas.mean,0,metric)+" average difference · ":""}${deltas.n} of ${count} with matched plan and GPS</span>`:""}</div>
    <p>Plan${showGps?" / GPS in blue":""} · * Partial · — Missing · Select a day or player to open.</p>
    <div class="pr-table-wrap" tabindex="0"><table class="pr-table pr-week-grid"><thead><tr><th scope="col">Player</th>${headers}<th scope="col">Training</th></tr></thead>
    <tbody><tr><th scope="row">${group||filter?"Group":"Squad"} avg</th>${cells(players,true)}</tr>
    ${players.map(p=>`<tr><th scope="row"><button type="button" data-pr-action="plan-player" data-pr-value="${escape(p.id)}" class="pr-link">${escape(p.name)}</button></th>${cells([p],false)}</tr>`).join("")}</tbody></table></div>
    <details><summary>How the averages work</summary><p>Daily totals include matches. We total each player’s available sessions before averaging players. Counts show coverage for each measure. Differences only use the same player and session. Missing and unconfirmed values never count as zero.</p></details>`;
}

export function mountWeekSheet(root,planning,choices) {
  const sheet = root.querySelector("[data-pr-sheet]");
  if (!sheet) return;
  const fields = [...sheet.querySelectorAll("select")];
  const refresh = () => {
    const values = fields.map(field=>{
      choices.set(field.getAttribute("aria-label"),field.value);
      return field.value;
    });
    sheet.querySelector("[data-pr-results]").innerHTML = renderSheet(planning,values);
  };
  for (const field of fields) {
    const value = field.matches("[data-pr-week-measure]") ? planning.reviewMetric : choices.get(field.getAttribute("aria-label"));
    if ([...field.options].some(o=>o.value===value)) field.value=value;
    field.onchange = refresh;
  }
  refresh();
}
