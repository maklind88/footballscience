import { loadMetrics } from "./performance-load-plan.mjs";
import { dateLabel, availabilityLabels } from "./performance-overview.mjs";
import { formatGpsValue, gpsSummaryMetrics } from "./performance-week-gps.mjs";
import { positionGroup } from "./performance-squad-roster.mjs";
import { sessionResponses } from "./performance-session-responses.mjs";

const button = (action, value, title, attrs = "") =>
  `<button type="button" data-pr-action="${action}" data-pr-value="${value}" ${attrs}>${title}</button>`;

export function dailyCoverage({planning, overview, canRead, checkinsEnabled, reviewCheckins, date, today, escape}) {
  const {teamPlayers, gps, review:{activity}} = planning;
  const total = teamPlayers.length;
  if (!total || !activity) return "";
  const selected = escape(activity.id);
  const ids = new Set(teamPlayers.map(p => p.id));
  const tiles = [];
  const add = (label, value, max, action, target, note = "") => {
    const rate = Number.isFinite(value) && max ? value/max : 0;
    const count = Number.isFinite(value) && max ? `${value} <small>/ ${max}</small>` : "—";
    tiles.push(button(action, target, `<span>${label}</span><strong>${count}</strong>
      <i aria-hidden="true"><b style="width:${rate * 100}%"></b></i>${note ? `<small>${note}</small>` : ""}`, `data-pr-date="${date}"`));
  };
  if (canRead("medical-team")) add("Full training status",overview.counts.full,total,overview.counts.full ? "availability":"view",overview.counts.full ? "full":"players","Medical status");
  const checked = checkinsEnabled && reviewCheckins?.phase === "ready" && date <= today;
  if (checked) {
    const count = new Set(reviewCheckins.wellness.filter(r => ids.has(r.playerId) && r.date === date).map(r => r.playerId)).size;
    add("Wellness",count,total,"view","checkins","Reports today");
  }
  if (date <= today) {
    const rows = teamPlayers.filter(p => gps.getActual(p.id,activity.id));
    add("GPS",gps.status === "ready" ? rows.length : null,total,"view","data",gps.status === "ready" ? "Session coverage" : "Unavailable");
  } else {
    const planned = teamPlayers.filter(p => loadMetrics.every(m => Number.isFinite(planning.draft.getTargets(p.id,activity.id)?.[m.key])));
    add("Player targets",planned.length,total,"open-review",selected,"All three measures");
  }
  if (checked) {
    const source = reviewCheckins.activities.find(a => a.id === activity.id && a.date === date);
    const ratings = sessionResponses(reviewCheckins,activity.id,teamPlayers,source).ratings;
    add("RPE",[...ratings.values()].filter(Number.isInteger).length,ratings.size,
      source ? "session-checkins" : "view",source ? selected : "checkins",ratings.size ? "Responses" : "No requests");
  }
  return tiles.length ? `<div class="pr-coverage-strip" aria-label="Daily coverage">${tiles.join("")}</div>` : "";
}

export function agendaActions({planning, escape, today, date, reviewCheckins, checkinsEnabled}) {
  const {review:{activity},teamPlayers,gps,draft} = planning;
  if (!activity) return "";
  const controls = [];
  const measured = teamPlayers.filter(p => gps.getActual(p.id,activity.id)).length;
  const missing = loadMetrics.map(m=>[m.short,teamPlayers.filter(p=>!Number.isFinite(draft.getTargets(p.id,activity.id)?.[m.key])).length]).filter(([,n])=>n);
  if (date <= today && gps.status === "ready" && measured < teamPlayers.length)
    controls.push(button("view","data",`<strong>Check GPS coverage</strong><small>${teamPlayers.length-measured} without linked data · check participation</small>`));
  if (date >= today && missing.length)
    controls.push(button("open-review",escape(activity.id),`<strong>Review the plan</strong><small>Missing targets · ${missing.map(([label,n])=>label+" "+n).join(" / ")}</small>`,`data-pr-date="${date}"`));
  if (checkinsEnabled && reviewCheckins?.phase === "ready") {
    const source = reviewCheckins.activities.find(a => a.id === activity.id && a.date === date);
    const {ratings} = sessionResponses(reviewCheckins,activity.id,teamPlayers,source);
    const waiting = [...ratings.values()].filter(r => !Number.isInteger(r)).length;
    if (source && waiting) controls.push(button("session-checkins",escape(activity.id),
      `<strong>Review responses</strong><small>${waiting} RPE ${waiting===1?"reply":"replies"} pending</small>`,`data-pr-date="${date}"`));
  }
  return controls.length ? `<div class="pr-attention">${controls.join("")}</div>` : "";
}

// Positions are groups from Squad, never a predicted or selected lineup.
const units = ["Goalkeeper","Defender","Midfielder","Forward"];
function pitchUnit(player) {
  const group = positionGroup(player).toLowerCase();
  const i = units.findIndex(u => u.toLowerCase() === group);
  return i < 0 ? 4 : i;
}

export function coachPitch(ctx) {
  const {planning, escape, canRead, coachPlayer,overview} = ctx;
  const {review:{activity}, teamPlayers, draft} = planning;
  if (!activity || !teamPlayers.length) return "";
  const selected = teamPlayers.find(p => p.id === coachPlayer) || teamPlayers[0];
  const byUnit = [...units,"Other"].map((_,index) => teamPlayers.filter(p => pitchUnit(p) === index));
  const dots = byUnit.map((group,i) => !group.length ? "" : `<div aria-label="${units[i] || "Other"}">
    ${group.map(p => {
      const name = escape(p.name);
      const mark = String(p.number ?? "").trim() || p.name.split(/\s+/).map(s => s[0]).join("").slice(0,2);
      return button("pitch-player",escape(p.id),escape(mark),`aria-label="Select ${name}" title="${name}" data-pr-focus="pitch:${escape(p.id)}" aria-pressed="${p.id === selected.id}"`);
    }).join("")}</div>`).join("");
  const status = canRead("medical-team") ? availabilityLabels[selected.availability] || "Not set" : "";
  const targets = draft.getTargets(selected.id,activity.id);
  const record = planning.gps.getActual(selected.id,activity.id);
  const measured = gpsSummaryMetrics(record);
  const match = overview.nextMatch;
  return `<div class="pr-pitch-section"><header><h3>Training group</h3><small>${teamPlayers.length} · by position</small></header>
    <div class="pr-pitch" role="group" aria-label="Squad by position">
      <svg viewBox="0 0 480 300" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6">
      <path d="M14 14H466V286H14ZM240 14V286M14 72H90V228H14M466 72H390V228H466M14 115H43V185H14M466 115H437V185H466M90 116Q125 150 90 184M390 116Q355 150 390 184"/>
      <circle cx="240" cy="150" r="40"/></g></svg>${dots}</div>
    <div class="pr-pitch-player" aria-live="polite"><header><strong>${escape(selected.name)}</strong><small>${escape([positionGroup(selected),status].filter(Boolean).join(" · "))}</small></header>
    <dl>${loadMetrics.map(m=>`<div><dt>${m.short} target</dt><dd>${formatGpsValue(targets?.[m.key],m)}</dd>
      ${record ? `<small>GPS ${formatGpsValue(measured?.[m.key],m)}</small>`:""}</div>`).join("")}</dl></div>
    ${match?`<small>Next match · ${dateLabel(match.date)} · ${escape(match.title || "Match")}</small>`:""}</div>`;
}
