import { dateLabel } from "./performance-overview.mjs";
import { playerWellnessSummary } from "../wellness/player-wellness-summary.mjs";

const format = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
const wellnessFields = [
  ["sleepQuality", "Sleep quality"],
  ["fatigue", "Fatigue"], ["soreness", "Soreness"], ["stress", "Stress"],
];
const text = (value, escape) => value == null ? "—" : escape(String(typeof value === "number" ? format.format(value) : value));

// Use the existing staff permission and the selected Squad identity for individual reads.
export function staffReadScope({ view, planning, enabled, playerId, squad }) {
  const ready = planning?.phase === "ready";
  const team = view === "load-plan" && ready && planning.mode === "team";
  const review = team && planning.teamView === "review" && planning.review.activity;
  const compare = team && planning.teamView === "compare" && planning.canEdit;
  const individual = view === "player" && (!planning || ready) && squad.some(p => p.id === playerId);
  return {
    individual: enabled && individual,
    read: enabled && (review || compare || individual || ["checkins", "overview", "exposure"].includes(view)),
    minutesWeek: enabled && planning?.canEdit && (review || compare || individual) ? planning.week : "",
  };
}

export function createPerformanceCheckins(api, render) {
  let current;
  let request;
  let selectedActivity = "";

  function reset({ keepActivity = false } = {}) {
    request?.abort();
    request = null;
    current = null;
    if (!keepActivity) selectedActivity = "";
  }

  function getView(week, date, playerId, squadIds) {
    const key = JSON.stringify([week, playerId, squadIds]);
    if (current?.key !== key) {
      request?.abort();
      request = new AbortController();
      const state = { key, week, phase: "loading", message: "" };
      current = state;
      void api.readCheckins(week, playerId, request.signal).then((data) => {
        if (current !== state) return;
        const squad = new Set(squadIds);
        const { players, wellness, rpe, linkedPlayerIds } = data;
        Object.assign(state, data, {
          phase: "ready",
          players: players.filter(({ id }) => squad.has(id)),
          deviceSleep: (data.deviceSleep || []).filter(({ playerId }) => squad.has(playerId)),
          wellness: wellness.filter(({ playerId }) => squad.has(playerId)),
          rpe: rpe.filter(({ playerId }) => squad.has(playerId)),
          linkedPlayerIds: linkedPlayerIds.filter((id) => squad.has(id)),
        });
        render();
      }, (error) => {
        if (current !== state) return;
        Object.assign(state, { phase: "error", message: error.message });
        render();
      });
    }
    const activities = current.activities ?? [];
    const activity = activities.find(({ id, date: day }) => id === selectedActivity && day === date)
      ?? activities.find((item) => item.date === date);
    return { ...current, date, playerId, activity };
  }

  function selectActivity(value) {
    if (current?.saving || !current?.activities?.some(({ id }) => id === value)) return false;
    selectedActivity = value;
    current.message = "";
    return current.activities.find(item => item.id === value).date;
  }

  async function save(form) {
    const state = current;
    if (state?.phase !== "ready" || state.saving) return;
    const values = new FormData(form);
    const playerIds = values.getAll("playerId");
    const activityId = form.dataset.prRpeActivity;
    const forAccount = form.hasAttribute("data-pr-account-form");
    const unlink = form.dataset.prAccountForm === "unlink";
    if (!forAccount && !playerIds.length) {
      state.message = "Select at least one linked player.";
      render();
      return;
    }
    state.saving = true;
    state.message = "";
    render();
    try {
      if (forAccount) {
        const playerId = form.dataset.prAccountPlayer;
        const data = await api.manageAccount(state.week, playerId, unlink ? null : values.get("email"));
        if (current !== state) return;
        state.linkedPlayerIds = state.linkedPlayerIds.filter((id) => id !== playerId);
        if (data.linked) state.linkedPlayerIds.push(playerId);
        state.message = data.linked ? "The account is linked to this Squad profile." : "The account link was removed.";
      } else {
        const data = await api.openRpe(state.week, activityId, playerIds);
        if (current !== state) return;
        const date = state.activities.find(({ id }) => id === activityId).date;
        const existing = new Set(state.rpe.filter((row) => row.activityId === activityId).map(({ playerId }) => playerId));
        state.rpe.push(...data.opened.filter((id) => !existing.has(id)).map((playerId) =>
          ({ playerId, activityId, date, rating: null })));
        state.message = data.opened.length ? `RPE is available to ${data.opened.length} selected players in FS Player → Performance → RPE.`
          : "No check-ins were opened. Refresh to check account links.";
      }
    } catch (error) {
      if (current === state) state.message = error.message;
    } finally {
      state.saving = false;
      if (current === state) render();
    }
  }

  return { getView, reset, selectActivity, save };
}

function renderPainAreas(labels, escape) {
  if (!Array.isArray(labels) || !labels.length) return "";
  return `<div class="pr-checkin-pain-areas">
    <span>Reported pain areas</span>
    <ul aria-label="Reported pain areas" role="list">${labels.map((label) => `<li>${escape(label)}</li>`).join("")}</ul>
  </div>`;
}

// Only the sleep duration can have a player-declared device source. Never
// attribute subjective ratings or imported team history to a wearable.
function sleepOrigin(row) {
  if (row.source !== "player") return "";
  if (row.sleepSource === "oura_manual") return "Oura · player entry";
  if (row.sleepSource === "oura_csv") return "Oura · player file";
  return "";
}

function renderWellnessResults(row, hasPlayerResponses, hasImports, escape) {
  const player = playerWellnessSummary(row);
  const score = player?.score ? `<strong>${player.score} / 5</strong>` : "—";
  const average = player?.average
    ? `<strong>${player.average} / 5<small>${player.comparison}</small></strong>`
    : "—";
  const origin = player?.sleep && sleepOrigin(row);
  const duration = player ? player.sleep || "—" : text(row.sleepDuration, escape);
  return `${hasPlayerResponses ? `<td>${score}${player?.edited ? "<small>Edited</small>" : ""}</td><td>${average}</td>` : ""}
    ${hasImports ? `<td>${player ? "—" : text(row.score, escape)}</td>` : ""}
    <td>${duration}${origin ? `<small>${origin}</small>` : ""}</td>`;
}

function renderPhoneSleep({ deviceSleep = [], players, playerId, date }, escape) {
  const names = new Map(players.map(p => [p.id, p.name]));
  const rows = deviceSleep.filter(r => names.has(r.playerId) && (playerId ? r.playerId === playerId : r.date === date));
  if (!rows.length) return "";
  return `<section class="pr-checkin-section pr-panel">
    <header class="pr-panel-head"><div><h2>Sleep · Connected Devices</h2>
      <p>Shared separately by players. Excluded from Wellness scores and response counts.</p></div></header>
    <div class="pr-table-wrap"><table class="pr-table pr-checkin-table" aria-label="Shared sleep">
    <thead><tr><th scope="col">${playerId ? "Day" : "Player"}</th><th scope="col">Total sleep</th><th scope="col">Source</th></tr></thead>
    <tbody>${rows.map(r => `<tr><th scope="row">${escape(playerId ? dateLabel(r.date) : names.get(r.playerId))}</th>
      <td>${Math.floor(r.sleepMinutes / 60)}h ${r.sleepMinutes % 60}m</td>
      <td>${r.sleepSource === "oura_apple_health" ? "Oura via Apple Health" : "Oura via Health Connect"}</td></tr>`).join("")}
    </tbody></table></div></section>`;
}

function renderWellness({ wellness, players, playerId, date }, escape) {
  const byPlayer = new Map(players.map((player) => [player.id, player]));
  const rows = wellness.filter((entry) => playerId ? entry.playerId === playerId : entry.date === date);
  const unique = new Set(rows.map(row=>playerId?row.date:row.playerId)).size;
  const answerCount = playerId ? `${unique} days recorded` : `${unique} of ${players.length} players recorded`;
  const deviceCount = rows.filter(row => sleepOrigin(row) && playerWellnessSummary(row)?.sleep).length;
  const hasPlayerResponses = rows.some(({ source }) => source === "player");
  const hasImports = rows.some(({ source }) => source !== "player");
  const byId = new Map();
  for (const row of rows.filter(r=>r.source !== "player")) byId.set(row.playerId,byId.has(row.playerId)?null:row);
  const scores = [...byId.values()].filter(row=>Number.isFinite(row?.score));
  const average = !playerId && scores.length ? scores.reduce((total, { score }) => total + score, 0) / scores.length : null;
  const averageLabel = hasPlayerResponses ? "Average of imported scores" : "Squad average";
  return `<section class="pr-checkin-section pr-panel">
    <header class="pr-panel-head"><div><h2>Wellness</h2><p>${answerCount}${deviceCount ? ` · ${deviceCount} with player-reported Oura sleep` : ""}</p></div>
      ${average !== null ? `<strong>${format.format(average)} / 100 <small>${averageLabel}</small></strong>` : ""}</header>
    ${rows.length ? `<div class="pr-table-wrap" tabindex="0" role="region" aria-label="Scrollable Wellness records">
      <table class="pr-table pr-checkin-table"><thead><tr><th scope="col">${playerId ? "Day" : "Player"}</th>
        ${hasPlayerResponses ? '<th scope="col">Wellness</th><th scope="col">Season avg.</th>' : ""}
        ${hasImports ? `<th scope="col">${hasPlayerResponses ? "Imported" : "Wellness"} / 100</th>` : ""}
        <th scope="col">Sleep duration</th>
        ${wellnessFields.map(([, label]) => `<th scope="col">${label}</th>`).join("")}
        ${hasPlayerResponses ? '<th scope="col">Source</th>' : ""}</tr></thead>
      <tbody>${rows.map((row) => `<tr><th scope="row">
        ${playerId ? dateLabel(row.date) : escape(byPlayer.get(row.playerId)?.name ?? "Player")}
        ${playerId && row.source === "player" ? renderPainAreas(row.painAreaLabels, escape) : ""}</th>
        ${renderWellnessResults(row, hasPlayerResponses, hasImports, escape)}
        ${wellnessFields.map(([key]) => `<td>${text(row[key], escape)}</td>`).join("")}
        ${hasPlayerResponses ? `<td>${row.source === "player" ? "Player app" : "Imported"}</td>` : ""}</tr>`).join("")}
      </tbody></table></div>` : '<p class="pr-placeholder">No Wellness records for this selection.</p>'}
  </section>`;
}

function renderAccount({ canManageAccounts, playerId, linkedPlayerIds, saving }, escape) {
  if (!canManageAccounts || !playerId) return "";
  const linked = linkedPlayerIds.includes(playerId);
  return `<section class="pr-checkin-section pr-panel">
    <header class="pr-panel-head"><div><h2>Player account</h2><p>${linked ? "Linked to this Squad profile" : "No eligible account linked"}</p></div></header>
    <form data-pr-account-form="${linked ? "unlink" : "link"}" data-pr-account-player="${escape(playerId)}">
      ${linked ? "" : `<label class="pr-plan-select"><span>Verified player email</span>
        <input type="email" name="email" required maxlength="254" autocomplete="off"${saving ? " disabled" : ""}></label>
        <p class="pr-footnote">Use the verified email of the player's existing Guest account.</p>`}
      <button type="submit" class="pr-source" data-pr-focus="account-submit"${saving ? " disabled" : ""}>${linked ? "Unlink account" : "Link account"}</button>
    </form>
  </section>`;
}

function renderRpe({ activity, activities, rpe, players, linkedPlayerIds, saving }, escape) {
  const responses = new Map(rpe.filter(({ activityId }) => activityId === activity?.id).map((row) => [row.playerId, row]));
  const ratings = [...responses.values()].map(({ rating }) => rating).filter(Number.isInteger);
  const average = ratings.length ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length : null;
  const linked = new Set(linkedPlayerIds);
  const automatic = activity?.autoRpe === true;
  const selectable = (id) => !automatic && activity?.canOpen !== false && linked.has(id) && !responses.has(id);
  const count = automatic ? `${ratings.length} ${ratings.length === 1 ? "response" : "responses"}`
    : `${ratings.length} / ${responses.size} assigned players answered`;
  return `<section class="pr-checkin-section pr-panel">
    <header class="pr-panel-head">
      <div><h2>Session RPE</h2><p>${count} · ${players.filter(({ id }) => linked.has(id)).length} of ${players.length} player accounts linked</p></div>
      ${average !== null ? `<strong>${format.format(average)} / 10 <small>Average response</small></strong>` : ""}
    </header>
    ${activities.length ? `<label class="pr-plan-select"><span>Activity</span>
      <select data-pr-checkin-activity data-pr-focus="checkin-activity"${saving ? " disabled" : ""}>
      ${activity ? "" : '<option value="" disabled selected>Choose a session this week</option>'}
      ${activities.map(({ id, date, title }) => `<option value="${escape(id)}"${activity?.id === id ? " selected" : ""}>${dateLabel(date)} · ${escape(title)}</option>`).join("")}</select></label>
      ${!activity ? '<p class="pr-placeholder">No session on the selected date.</p>' : `<p class="pr-footnote">Linked players answer in FS Player → Performance → RPE.</p>
      ${automatic ? '<p class="pr-footnote">Available automatically in the player app.</p>'
        : `<form data-pr-rpe-form data-pr-rpe-activity="${escape(activity.id)}">`}
        <div class="pr-table-wrap" tabindex="0" role="region" aria-label="Scrollable RPE responses">
          <table class="pr-table pr-checkin-table"><thead><tr><th scope="col">Player</th><th scope="col">Response</th>
            ${automatic ? "" : `<th scope="col"><label><input type="checkbox" data-pr-rpe-all${saving || !players.some(({ id }) => selectable(id)) ? " disabled" : ""}> Select all eligible</label></th>`}</tr></thead>
          <tbody>${players.map(({ id, name }) => {
            const response = responses.get(id);
            const answered = Number.isInteger(response?.rating);
            const state = !linked.has(id) ? "Account not linked" : automatic || response ? "Awaiting response" : "Not opened";
            return `<tr><th scope="row">${escape(name)}</th>
              <td>${answered ? `<strong>${response.rating} / 10</strong>` : response?.review ? "Review duplicate" : state}</td>
              ${automatic ? "" : `<td>${!selectable(id) ? "—" : `<input type="checkbox" name="playerId" value="${escape(id)}" aria-label="Open RPE for ${escape(name)}"${saving ? " disabled" : ""}>`}</td>`}</tr>`;
          }).join("")}</tbody></table>
        </div>
        ${automatic ? "" : `${activity.canOpen === false ? '<p class="pr-footnote">RPE opens after the activity.</p>' : ""}
        <button class="pr-plan-primary" type="submit" data-pr-focus="open-rpe"${saving || !players.some(({ id }) => selectable(id)) ? " disabled" : ""}>Open RPE for completed session</button>
      </form>`}`}`
      : '<p class="pr-placeholder">No saved training, recovery or match activity this week.</p>'}
  </section>`;
}

export function renderPerformanceCheckins(view, escape) {
  if (view.phase === "loading") return '<p role="status" class="pr-placeholder">Loading player check-ins…</p>';
  if (view.phase === "error") return `<p role="status" class="pr-placeholder">${escape(view.message)}</p>
    <button type="button" class="pr-link" data-pr-action="checkins-refresh">Try again</button>`;
  return `<div class="pr-checkin-toolbar" data-pr-checkin-tools>
    <label class="pr-plan-select"><span>Player</span>
      <select data-pr-checkin-player data-pr-focus="checkin-player">
        <option value="">All players</option>
        ${view.players.map(({ id, name }) => `<option value="${escape(id)}"${view.playerId === id ? " selected" : ""}>${escape(name)}</option>`).join("")}
      </select></label>
    <a class="pr-source" href="https://player.footballscience.xyz/" target="_blank" rel="noopener">Player Profile ↗</a>
    <button type="button" class="pr-source" data-pr-action="checkins-refresh" data-pr-focus="checkins-refresh">Refresh responses</button>
  </div>
  <p class="pr-footnote" role="status">${escape(view.saving ? "Saving…" : view.message)}</p>
  ${renderPhoneSleep(view, escape)}
  <div class="pr-checkin-layout">${renderWellness(view, escape)}${renderRpe({ ...view, players: view.players.filter(({ id }) => !view.playerId || id === view.playerId) }, escape)}</div>
  ${renderAccount(view, escape)}`;
}
