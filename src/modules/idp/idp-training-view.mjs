import { IDP_PLAYER_BOARD_NEW_EXERCISE_ID } from "./idp-player-board-helpers.mjs";
import { escapeHtml as esc } from "./idp-view-helpers.mjs";
import { idpClipClassification } from "./domain/idp-clip-classification.mjs";
import { measuredCard } from "./training/measured-practice.mjs";
import { areaLabel } from "../tactical-board/training-area.mjs";

const button = (key, label, main = false) => `<button type="button" data-idp-training="${key}"${main ? ' class="is-primary"' : ""}>${esc(label)}</button>`;
const dateLabel = date => new Date(date + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const statusText = { pending: "Suggested", changed: "Needs approval", approved: "Approved", removed: "Removed", completed: "Completed", missed: "Not Completed" };

function reviewFields(detail, row) {
  const result = row.review;
  const clips = (detail.clipBank || []).filter(clip => !["Archived","Hidden"].includes(clip.status))
    .map(clip => ({ ...clip, outcome: idpClipClassification(clip).outcome }))
    .filter(clip => ["Positive","Development"].includes(clip.outcome));
  const options = clips.map(clip => {
    const label = [clip.outcome === "Positive" ? "Plus" : "Development", clip.matchTitle || clip.videoTitle || clip.matchDate,
      Math.floor(clip.startMs / 1000) + "s"].filter(Boolean).join(" · ");
    return `<option value="${esc(clip.id)}" ${result.clipId === clip.id ? "selected" : ""}>${esc(label)}</option>`;
  });
  return `<details class="idp-training-review">
    <summary>${result.rating ? esc(result.rating) + " · Edit review" : "Add or edit review"}</summary>
    <label>Minutes trained<input type="number" name="actualMinutes" required min="1" max="${row.card.minutes}" value="${result.minutes}"></label>
    <label>Technical evaluation<select name="rating"><option value="">No rating</option>
      ${["Needs More Work", "Improving", "Consistent"].map(x => `<option ${result.rating === x ? "selected" : ""}>${x}</option>`).join("")}
    </select></label>
    <label>Coaching note<input name="note" maxlength="500" value="${esc(result.note || "")}" placeholder="Optional"></label>
    ${options.length || result.clipId ? `<label>Clip Bank<select name="clipId"><option value="">No clip</option>${options.join("")}</select></label>` : ""}
    <label>Technical measurement<input name="measurement" maxlength="180" value="${esc(result.measurement || "")}" placeholder="Clean reps / chances and conditions"></label>
    <p>${esc(row.card.measure)}</p>${button("review", "Save review", true)}
  </details>`;
}

function decisionControls(detail, row) {
  if (!row.canManage) return "<small>For the assigned IDP Coach or team admin to review.</small>";
  if (row.status === "completed") return reviewFields(detail, row);
  if (row.status === "missed") return "";
  if (row.status === "removed") return button("changed", "Restore suggestion");
  const approved = row.status === "approved";
  const check = row.availability === "hold" ? "<p>Check restrictions with staff. Approval is on hold.</p>"
    : row.availability === "check" ? "<p>Availability unconfirmed. Verify with staff before approval and before training.</p>" : "";
  const change = row.stage !== "review" && row.alternatives.length > 1 ? `<details><summary>Change</summary>
    <label>Exercise<select name="exercise">
    ${row.alternatives.map((alt,n) => `<option value="${n}" ${row.card.id === alt.id && row.focusId === alt.focusId ? "selected" : ""}>${esc(alt.skill)} · ${esc(alt.title)} · ${alt.minutes} min · ${esc(alt.focus)}</option>`).join("")}
    </select></label>${button("changed", "Use exercise")}
    </details>` : "";
  return `${check}<div class="idp-training-controls">
    ${!approved && row.availability !== "hold" ? button("approved","Approve",true) : ""}
    ${approved && row.stage !== "plan" ? button("completed","Completed",true) + button("missed","Not Completed") : ""}
    ${change}
    ${row.stage !== "review" ? button("removed","Remove") : ""}
  </div>`;
}

function setup(row) {
  const c = row.card;
  const prior = row.previous;
  return `<details>
    <summary>Why &amp; setup</summary>
    <p>${esc(c.objective)} ${esc(row.action || "")}</p>
    ${row.theme ? `<p><b>Team focus</b> · ${esc(row.theme)}</p>` : ""}
    <p><b>${esc([c.area, c.players].filter(Boolean).join(" · "))}</b>${c.equipment ? " · " + esc(c.equipment) : ""}</p>
    <p>${esc(c.setup)} ${esc(c.timing)}</p>
    <p><b>Watch for</b> · ${esc(c.mistake)}</p>
    ${c.easier ? `<p><b>Start simpler</b> · ${esc(c.easier)}</p>` : ""}
    ${c.harder ? `<p><b>Progression</b> · ${esc(c.harder)}</p>` : ""}
    ${c.transfer ? `<p><b>In the game</b> · ${esc(c.transfer)}</p>` : ""}
    <p><b>At review</b> · ${esc(c.measure)} ${esc(c.outcome)}</p>
    ${prior ? `<p><b>Last completed</b> · ${esc(dateLabel(prior.date))} · ${esc(prior.title)} · ${prior.minutes} min ${esc(prior.rating || "")}</p>` : ""}
    <small>${c.sourceType === "adaptation" ? "Adapted from " : c.sourceType === "station" ? "Exercise Library · " : ""}${esc([c.sourceTitle, c.sourceNote].filter(Boolean).join(" · "))}</small>
  </details>`;
}

function recentWork(recent) {
  if (!recent?.length) return "";
  const completed = recent.filter(b => b.status === "completed");
  const minutes = completed.reduce((sum,b) => sum + b.minutes, 0);
  return `<section class="idp-training-card">
    <details><summary>Last 6 weeks · ${completed.length} completed · ${minutes} min</summary>
      ${recent.map(b => `<p><b>${esc(dateLabel(b.date))} · ${esc(b.title)}</b><br>
        ${esc([b.skill, b.minutes ? b.minutes + " min" : "Not Completed", b.rating].filter(Boolean).join(" · "))}
        ${b.measurement ? "<br>" + esc(b.measurement) : ""}${b.note ? "<br>" + esc(b.note) : ""}</p>`).join("")}
    </details>
  </section>`;
}

export function renderTrainingBoard(detail, ui, canEdit) {
  const { rows = [], error, saving, selected, showBank } = ui.training || {};
  const history = ui.training?.playerId === detail.profile?.playerId && !detail.pending ? recentWork(ui.training?.recent) : "";
  const row = rows.find(r => r.activityId === selected) || rows.find(r => r.status === "pending" && r.availability !== "hold") || rows[0];
  const alert = error ? `<div class="idp-training-alert" role="alert">${esc(error)} ${button("retry","Refresh")}</div>` : "";
  if (!row?.card || row.playerId !== detail.profile?.playerId || detail.pending) return { html: alert + history };
  const showDiagram = row.status !== "removed" && !showBank && !ui.idpPlayerBoardEditingInterventionId
    && !ui.idpPlayerBoardPreviewOpen && !ui.idpPlayerBoardOpen && ui.idpPlayerBoardSelectedInterventionId !== IDP_PLAYER_BOARD_NEW_EXERCISE_ID;
  const menu = rows.length < 2 ? "" : `<div class="idp-training-controls">
    ${rows.map((r,i) => `<button type="button" data-idp-training="slot" data-slot="${i}" aria-pressed="${r === row}">${esc(dateLabel(r.date))} ${esc(r.time || "")} · ${statusText[r.status]}</button>`).join("")}
  </div>`;
  const html = `<section class="idp-training-card" data-activity="${esc(row.activityId)}" data-version="${esc(row.version)}" aria-label="IDP training">
    ${alert}${menu}<div class="idp-training-top"><b>${statusText[row.status]} · IDP</b><span>${esc(dateLabel(row.date))} ${esc(row.time || "")}</span></div>
    ${row.status !== "removed" ? `
    <h3>${esc(row.card.title)} · ${row.review?.minutes ?? row.card.minutes} min</h3>
    <small>${row.level === "secondary" ? "Supporting" : "Main"} focus · ${esc(row.focus)}${row.reviewDate ? " · Review " + esc(dateLabel(row.reviewDate)) : ""}</small>
    <p><b>${esc(row.skill)}</b></p>
    <ul>${row.card.cues.map(cue => `<li>${esc(cue)}</li>`).join("")}</ul>
    ${setup(row)}${!showDiagram ? button("diagram","Show exercise diagram") : ""}` : "<p>Removed for this session. The IDP is unchanged.</p>"}
    ${saving ? '<span role="status">Saving…</span>' : canEdit ? decisionControls(detail,row) : ""}
  </section>`;
  return { html: html + history, diagram: showDiagram ? renderDiagram(measuredCard(row.card), detail.profile.playerName) : "" };
}

function renderDiagram(card, player) {
  const d = card.diagram;
  const area = card.trainingArea;
  const scale = area ? 360 / Math.max(area.x, area.y) : 0;
  const width = area ? scale * area.x : 348;
  const height = area ? scale * area.y : 250;
  const x = n => 26 + Number(n) * width / 100;
  const y = n => 26 + Number(n) * height / 100;
  const goal = area ? scale * (card.goalType === "big-goal" ? 7.32 : 1.8) : 38;
  const colors = { pass: "#102e64", press: "#8c3116", carry: "#04493f", run: "#08493e" };
  return `<div class="idp-training-pitch">
    <header class="idp-player-board-stage-head"><div><span>Player Board</span><strong>${esc(player || "Player")}</strong></div>${button("bank","Saved board")}</header>
    <p>${esc(card.title)}${area ? " · " + areaLabel(area) : ""}</p>
    <svg viewBox="0 0 ${width+52} ${height+52}" role="img" aria-label="${esc(card.setup)}">
      <defs>${Object.entries(colors).map(([key,color]) => `<marker id="idp-arrow-${key}" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path fill="${color}" d="M0 0L5 2.5L0 5Z"/></marker>`).join("")}</defs>
      ${Array.from({ length: 8 }, (_,i) => `<rect x="${26+i*width/8}" y="26" width="${width/8+1}" height="${height}" fill="${i%2 ? "#9ecc8e" : "#8abe77"}"/>`).join("")}
      <rect x="26" y="26" width="${width}" height="${height}" fill="none" stroke="#fff" stroke-width="2"/>
      ${d.goals.map(([a,b])=>`<rect x="${x(a)}" y="${y(b)-goal/2}" width="8" height="${goal}" fill="white" stroke="#375353"/>`).join("")}
      ${d.cones.map(([a,b])=>`<path d="M${x(a)} ${y(b)-6}l-6 12h12z" fill="#f89b2c" stroke="#782b00"/>`).join("")}
      ${d.paths.map(path => `<polyline points="${path.points.map(([a,b])=>x(a)+","+y(b)).join(" ")}" fill="none" stroke="${colors[path.type]}" stroke-width="2.6" stroke-dasharray="${path.type === "pass" ? "none" : "7 4"}" marker-end="url(#idp-arrow-${path.type})"/>`).join("")}
      ${d.players.map(p => `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="14" fill="${p.role === "player" ? "#102954" : p.role === "coach" ? "#313134" : "#933916"}" stroke="white" stroke-width="2"/>
        <text x="${x(p.x)}" y="${y(p.y)+4}" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">${esc(p.label)}</text>`).join("")}
    </svg>
    <small>Solid · ball path &nbsp; / &nbsp; Dashed · movement &nbsp; / &nbsp; C · coach</small>
    <p>${esc(card.setup)}</p>
  </div>`;
}
