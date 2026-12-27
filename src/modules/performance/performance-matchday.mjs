import { loadMetrics } from "./performance-load-plan.mjs";
import { dateLabel, availabilityLabels } from "./performance-overview.mjs";
import { formatGpsValue, gpsSummaryMetrics } from "./performance-week-gps.mjs";
import { positionGroup } from "./performance-squad-roster.mjs";
import { sessionResponses } from "./performance-session-responses.mjs";

const button = (action, value, title, attrs = "") =>
  `<button type="button" data-pr-action="${action}" data-pr-value="${value}" ${attrs}>${title}</button>`;

const symbols = {
  availability: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 4a4 4 0 0 1 0 7m2 4a4 4 0 0 1 4 4v2",
  wellness: "M20 5a5.4 5.4 0 0 0-7.6 0l-.4.5-.5-.5A5.4 5.4 0 0 0 4 13l8 8 8-8a5.5 5.5 0 0 0 0-8Z",
  gps: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  rpe: "M3 18a10 10 0 1 1 18 0ZM12 14l5-6M13 14a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z",
  targets: "M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5L22 2m-5 0v5h5",
};

export function dailyCoverage({planning, overview, canRead, checkinsEnabled, reviewCheckins, date, today, escape}) {
  const {teamPlayers, gps, review:{activity}} = planning;
  const total = teamPlayers.length;
  if (!total || !activity) return "";
  const selected = escape(activity.id);
  const ids = new Set(teamPlayers.map(p => p.id));
  const rows = [];
  const add = (kind, label, value, max, action, target, note) => {
    const count = Number.isFinite(value) && max ? `<strong>${value} <small>/ ${max}</small></strong>` : "";
    rows.push(button(action, target, `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${symbols[kind]}"/></svg>
      <span>${label}<small>${note}</small></span>${count}<span aria-hidden="true">›</span>`, `data-pr-date="${date}"`));
  };
  if (canRead("medical-team")) {
    const full = overview.counts.full;
    add("availability", "Full training", full, overview.squad.length, full ? "availability" : "view", full ? "full" : "players", "Medical status");
  }
  const checked = checkinsEnabled && reviewCheckins?.phase === "ready" && date <= today;
  if (checked) {
    const count = new Set(reviewCheckins.wellness.filter(r => ids.has(r.playerId) && r.date === date).map(r => r.playerId)).size;
    add("wellness", "Wellness", count, total, "view", "checkins", count === total ? "All reported" : `${total - count} without a report`);
  }
  if (date <= today) {
    const linked = teamPlayers.filter(p => gps.getActual(p.id,activity.id)).length;
    const missing = total - linked;
    const note = gps.status !== "ready" ? "Unavailable" : missing ? `${missing} without linked data` : "All records linked";
    add("gps", "GPS", gps.status === "ready" ? linked : null, total, "view", "data", note);
  } else {
    const planned = teamPlayers.filter(p => loadMetrics.every(m => Number.isFinite(planning.draft.getTargets(p.id,activity.id)?.[m.key])));
    add("targets", "Player targets", planned.length, total, "open-review", selected, "All three measures");
  }
  if (checked) {
    const source = reviewCheckins.activities.find(a => a.id === activity.id && a.date === date);
    const {ratings, average} = sessionResponses(reviewCheckins, activity.id, teamPlayers, source);
    const answered = [...ratings.values()].filter(Number.isInteger).length;
    const pending = ratings.size - answered;
    const note = pending ? `${pending} ${pending === 1 ? "reply" : "replies"} pending` :
      average != null ? `Average ${Number(average.toFixed(1))} / 10` : "No requests";
    add("rpe", "RPE", answered, ratings.size, source ? "session-checkins" : "view", source ? selected : "checkins", note);
  }
  return `<section class="pr-coverage-strip" aria-label="Daily coverage">
    <header><h3>Squad status</h3><span>${total} ${total === 1 ? "player" : "players"}</span></header>
    ${rows.join("")}
  </section>`;
}

export function agendaActions({planning, escape, today, date}) {
  const {review:{activity},teamPlayers,draft} = planning;
  if (!activity || date < today) return "";
  const missing = loadMetrics.map(m=>[m.short,teamPlayers.filter(p=>!Number.isFinite(draft.getTargets(p.id,activity.id)?.[m.key])).length]).filter(([,n])=>n);
  if (!missing.length) return "";
  const review = button("open-review", escape(activity.id),
    `<strong>Review the plan</strong><small>Missing targets · ${missing.map(([label,n])=>label+" "+n).join(" / ")}</small>`,
    `data-pr-date="${date}"`);
  return `<div class="pr-attention">${review}</div>`;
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
