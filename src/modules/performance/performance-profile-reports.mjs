import { playerWellnessSummary } from "../wellness/player-wellness-summary.mjs";
import { individualSessionLoad } from "./performance-internal-load.mjs";
import { dateLabel } from "./performance-overview.mjs";

function reading(label, value, unit, detail) {
  return `<div><dt>${label}</dt><dd>${value ?? "—"}${value == null ? "" : ` <small>${unit}</small>`}</dd>
    <dd class="pr-person-note">${detail}</dd></div>`;
}

function wellnessReading(rows, escape) {
  const reports = rows.filter(r => r.source === "player");
  const imported = rows.filter(r => r.source !== "player");
  const summary = reports.length === 1 && playerWellnessSummary(reports[0]);
  const score = imported.length === 1 && Number.isFinite(imported[0].score) ? imported[0].score : null;
  const fields = [["sleepQuality","Sleep quality"],["fatigue","Fatigue"],["soreness","Soreness"],["stress","Stress"]];
  const source = reports.length ? reports : imported;
  const attributes = source.length === 1 ? fields.flatMap(([key, label]) => {
    const value = source[0][key];
    return value ? [`<div><dt>${label}</dt><dd>${escape(String(value))}</dd></div>`] : [];
  }) : [];
  const sleep = summary?.sleep || (!reports.length && imported.length === 1 && imported[0].sleepDuration);
  if (sleep) attributes.unshift(`<div><dt>Sleep</dt><dd>${escape(String(sleep))}</dd></div>`);
  const warning = reports.length > 1 || imported.length > 1 ? "Check duplicates" : "";
  const detail = warning || (summary
    ? `FS Player${summary.edited ? " · Edited" : ""}${summary.average ? " · Season " + summary.average : ""}`
    : score !== null ? "Imported" : "No report");
  if (reports.length && score !== null) attributes.push(`<div><dt>Imported</dt><dd>${score} / 100</dd></div>`);
  return {
    main: reading("Wellness", reports.length ? summary?.score || null : score, reports.length ? "/ 5" : "/ 100", detail),
    attributes: attributes.join(""),
  };
}

function exertion({ planning, reviewCheckins: reports, date, participation }, id) {
  const activity = planning?.review?.activity;
  if (!activity) return reading("RPE", null, "", "No session");
  const matches = r => r.playerId === id && r.activityId === activity.id && r.date === date;
  const rows = reports.rpe.filter(matches);
  const [response] = rows;
  if (rows.length > 1 || response?.review) return reading("RPE", null, "", "Check duplicates");
  const rating = response?.rating;
  if (!Number.isInteger(rating) || rating < 0 || rating > 10) {
    const slot = reports.activities.find(a => a.id === activity.id && a.date === date);
    const waiting = response || (slot?.autoRpe && reports.linkedPlayerIds.includes(id));
    return reading("RPE", null, "", waiting ? "Awaiting response" : slot?.canOpen === false ? "After session" : !slot ? "No response" : !reports.linkedPlayerIds.includes(id) ? "No linked account" : "Not requested");
  }
  const times = participation?.phase === "ready" ? participation.rows.filter(matches) : [];
  const minutes = times.length === 1 ? times[0].minutes : null;
  const load = minutes <= 1440 ? individualSessionLoad(rating, minutes) : null;
  return reading("RPE", rating, "/ 10", load == null ? "Reported effort" : `${minutes} min · ${load} AU`);
}

export function profileReports(ctx, player, action) {
  const { reviewCheckins: view, planning, escape, date } = ctx;
  const active = planning?.review?.activity;
  const link = action(escape, "player-checkins", player.id, "Wellness &amp; RPE ›", ` class="pr-link" data-pr-activity="${escape(active?.id || "")}"`);
  const header = `<header><h3>${dateLabel(date)}</h3>${link}</header>`;
  if (view?.phase !== "ready" || view.playerId !== player.id || view.date !== date) {
    const pending = view?.phase === "loading" || planning?.phase === "loading";
    return `<section class="pr-person-reports">${header}<p class="pr-person-note" role="status">
      ${pending ? "Loading check-ins…" : "Check-ins unavailable."}
      ${view?.phase === "error" ? action(escape, "checkins-refresh", "", "Retry", ' class="pr-link"') : ""}</p></section>`;
  }
  const rows = view.wellness.filter(r => r.playerId === player.id && r.date === date);
  const wellness = wellnessReading(rows, escape);
  const prior = !rows.length && view.wellness.filter(r => r.playerId === player.id && r.date < date &&
    planning?.days.some(day => day.date === r.date)).map(r => r.date).sort().at(-1);
  return `<section class="pr-person-reports">
    ${header}
    ${active ? `<p class="pr-person-note">${escape([active.time, active.title || active.type].filter(Boolean).join(" · "))}</p>` : ""}
    <dl class="pr-person-ratings">${wellness.main}${exertion(ctx, player.id)}</dl>
    ${prior ? action(escape, "day", prior, "Previous wellness · " + dateLabel(prior), ' class="pr-link"') : ""}
    ${wellness.attributes ? `<dl class="pr-person-factors">${wellness.attributes}</dl>` : ""}
  </section>`;
}
