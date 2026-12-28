import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";

const esc = value => escapeHtml(String(value ?? ""));
const paths = {
  target: '<circle cx="11" cy="13" r="9"/><circle cx="11" cy="13" r="5"/><path d="M11 13l9-9m-4 4V4l4-3v4h3l-3 3z"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="M20 12H4m7 7-7-7 7-7"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.25"/><path d="m16 16 5 5"/>',
  phone: '<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M10 18h4"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  send: '<path d="m21 3-7.5 18-3-7.5L3 10.5 21 3Zm0 0L10.5 13.5"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  swap: '<path d="M7 20V4m-4 4 4-4 4 4m6-4v16m-4-4 4 4 4-4"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 4 5"/>',
};
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;

export function renderFocusLauncher(model, overview, state) {
  const { catalogError, loading, focusSchedule, catalog } = model;
  const empty = !focusSchedule?.activities?.length;
  const summary = !focusSchedule?.activityId ? "Choose training"
    : state.drafts.size ? "Unpublished changes"
    : overview.players.length ? `${overview.linked} linked · ${overview.covered} with focus`
    : overview.published ? `${overview.published} of ${overview.positions.length} positions with focus`
    : "Choose actions for FS Player";
  const error = catalogError || (catalog && !Array.isArray(catalog.positionFocuses) ? "Focus unavailable." : "");
  return `<section class="fp-launch" aria-labelledby="session-focus-label">
    <h3 id="session-focus-label" data-gm-heading tabindex="-1">Player app focus</h3>
    ${error ? `<p role="alert">${esc(error)}</p><button type="button" data-gm-reload>Retry</button>`
      : empty ? `<p>${loading ? "Loading…" : "No scheduled training."}</p>`
      : `<button type="button" data-focus-open aria-haspopup="dialog">
        <span>${icon("target")}</span><span>${model.editable ? "Set focus" : "View focus"}<small>${summary}</small></span>
        ${icon("next")}</button>`}
  </section>`;
}

function heading(model) {
  const { focusSchedule: schedule, focusActivityId } = model;
  const label = ({ title, time }) => [time, title].filter(Boolean).join(" · ");
  const date = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(schedule.date));
  const activity = schedule.activities.find(row => row.id === focusActivityId);
  return `<header class="fp-top">
    <span class="fp-brand">${icon("target")}</span>
    <div><h2 id="fp-title" tabindex="-1">Player app focus</h2>
      <p>${date}${schedule.activities.length === 1 && activity ? " · " + esc(label(activity)) : ""}</p>
    </div>
    ${schedule.activities.length > 1 ? `<select data-gm-focus-activity aria-label="Training session" ${model.loading || model.saving ? "disabled" : ""}>
      <option value="" disabled ${!activity ? "selected" : ""}>Choose training</option>
      ${schedule.activities.map(row => `<option value="${esc(row.id)}" ${row.id === focusActivityId ? "selected" : ""}>${esc(label(row))}</option>`).join("")}
    </select>` : ""}
    <button type="button" data-focus-close aria-label="Close player app focus">${icon("close")}</button>
  </header>`;
}

const matches = (query, ...fields) => fields.join(" ").toLowerCase().includes(query.toLowerCase().trim());

function search(kind, placeholder, value) {
  return `<label class="fp-search">${icon("search")}<input type="search" data-focus-search="${kind}" aria-label="${placeholder}"
    placeholder="${placeholder}" autocomplete="off" value="${esc(value)}"></label>`;
}

function personIcon(row) {
  const initials = row.name.trim().split(/\s+/).map(part => part[0]);
  const label = row.playerId ? [initials[0], initials.length > 1 ? initials.at(-1) : ""].join("").toUpperCase()
    : row.positionId.replace("CMF-", "");
  return `<span class="fp-avatar${row.playerId ? "" : " fp-role"}">${esc(label)}</span>`;
}

function recipient(row, state, rosterKnown) {
  const personal = Boolean(row.playerId);
  const count = (row.effective ?? row.live).length;
  const selected = state.target === row.key;
  const pending = state.drafts.has(row.key);
  const info = personal ? [row.role, !row.linked ? "Not linked" : row.live.length ? "Personal" : count ? "Position" : pending ? "" : "No focus"]
    : [row.role, rosterKnown ? `${row.recipients.length} ${row.recipients.length === 1 ? "recipient" : "recipients"}` : ""];
  return `<button type="button" class="fp-recipient" data-focus-${personal ? "player" : "position"}="${esc(row.playerId ?? row.positionId)}"
    data-published-count="${count}" aria-pressed="${selected}">
    ${personIcon(row)}<span><strong>${esc(row.name)}</strong><small>${esc(info.filter(Boolean).join(" · "))}</small></span>
    ${pending ? '<span class="fp-draft">Draft</span>' : count ? `<span class="fp-live" aria-label="Published">${icon("check")}</span>` : ""}
  </button>`;
}

function recipients(overview, state) {
  const players = state.mode === "players";
  const rows = overview[state.mode].filter(row => matches(state.query, row.name, row.role, row.positionId));
  return `<section class="fp-side" aria-label="Recipients">
    <div class="fp-segments">
      <button type="button" data-focus-mode="players" aria-pressed="${players}" ${!overview.players.length ? "disabled" : ""}>Players</button>
      <button type="button" data-focus-mode="positions" aria-pressed="${!players}">Positions</button>
    </div>
    ${search("query", players ? "Find a player" : "Find a position", state.query)}
    <div class="fp-roster" data-focus-scroll="roster">
      ${rows.map(row => recipient(row, state, overview.rosterKnown)).join("") || '<p class="fp-muted">No matches found.</p>'}
    </div>
    ${overview.linked ? `<div class="fp-coverage"><span>Linked players with focus</span><strong>${overview.covered} / ${overview.linked}</strong>
      <progress max="${overview.linked}" value="${overview.covered}" aria-label="Linked players with focus"></progress></div>` : ""}
  </section>`;
}

function actionChoices(selection, state, enabled) {
  const { candidates, selected } = selection;
  const rows = candidates.filter(item => (!state.phase || item.subPhaseId === state.phase)
    && matches(state.search, item.title, item.when, item.phaseLabel));
  const phases = new Map(candidates.map(item => [item.subPhaseId, item.phaseLabel]));
  return `<div class="fp-choice-head">
      <div class="fp-line"><h3>Choose actions</h3><b>${selected.length} / 2</b></div>
      <div class="fp-filters">${search("search", "Search actions", state.search)}
      <select aria-label="Sub-phase" data-focus-phase>
        <option value="">All sub-phases</option>
        ${[...phases].map(([id, label]) => `<option value="${esc(id)}" ${state.phase === id ? "selected" : ""}>${esc(label)}</option>`).join("")}
      </select></div>
    </div>
    <div class="fp-options" data-focus-scroll="options">
    ${rows.map(item => {
      const index = selected.findIndex(action => action.id === item.id);
      const locked = !enabled || (index < 0 && selected.length === 2);
      return `<button type="button" data-focus-action="${esc(item.id)}" aria-pressed="${index >= 0}" ${locked ? "disabled" : ""}>
        <span><small>${esc(item.phaseLabel)}</small><strong>${esc(item.title)}</strong><span>${esc(item.when)}</span></span>
        <b>${index < 0 ? icon("plus") : index + 1}</b></button>`;
    }).join("") || `<p class="fp-muted">${candidates.length ? "No matching actions." : "No actions available for this position."}</p>`}
    </div>`;
}

function audience(target, rosterKnown) {
  if (target.playerId) return target.linked ? "Only this player" : "No FS Player account linked";
  if (!rosterKnown) return "Position group · Player list unavailable";
  const names = target.recipients.map(player => player.name);
  return (names.length ? names.join(", ") : "No linked players in this group") +
    (target.personal.length ? ` · ${target.personal.length} with personal focus excluded` : "");
}

function playerPreview(selection, editable, locked) {
  const { target, preview, inherited, changed, removing, selected } = selection;
  const status = inherited ? removing ? "Restores position focus" : "From position"
    : changed ? removing ? "Removing" : "Draft" : preview.length ? "Published" : "";
  return `<div class="fp-preview">
    <div class="fp-line"><h3>${icon("phone")}FS Player</h3>${status ? `<span>${status}</span>` : ""}</div>
    ${preview.length ? `<ol aria-label="${editable ? "Player app preview" : "Published position focus"}">
      ${preview.map(({ title, when }, i) => `<li><strong>${esc(title)}</strong><p>${esc(when)}</p>${editable && !inherited
        ? `<button type="button" data-focus-remove="${i}" aria-label="Remove action ${i+1}" ${locked ? "disabled" : ""}>${icon("close")}</button>`
        : ""}</li>`).join("")}
    </ol>` : `<div class="fp-empty">${icon("target")}<strong>${removing ? "Focus will be removed" : "No focus selected"}</strong>
      ${editable && !removing && target.linked !== false ? "<p>Choose up to two actions to preview them here.</p>" : ""}</div>`}
    ${editable && selected.length === 2 ? `<button type="button" data-focus-swap ${locked ? "disabled" : ""}>${icon("swap")}Swap order</button>` : ""}
    ${target.outdated ? '<p class="fp-muted">An action has changed. Review it before publishing again.</p>' : ""}
  </div>`;
}

function selectionView(overview, selection, state, model) {
  const { editable, saving } = model;
  const { target } = selection;
  const enabled = editable && target.linked !== false && !saving && !state.conflict;
  return `<div class="fp-work" data-focus-scroll="work">
    <button type="button" data-focus-back>${icon("back")}Recipients</button>
    <section class="fp-choices" aria-label="Action library">
      ${editable && target.linked !== false ? actionChoices(selection, state, enabled)
        : `<div class="fp-info">${icon("people")}<h3>${editable ? "No linked account" : "View only"}</h3><p>${editable
          ? "This player needs a linked FS Player account to receive personal focus."
          : "Select a player or position to review published actions."}</p></div>`}
    </section>
    <section class="fp-review" data-focus-scroll="review" aria-label="FS Player preview">
      <div class="fp-recipient-name">${personIcon(target)}<div><h3>${esc(target.name)}</h3>
      <small>${esc(target.role)} · ${target.playerId ? "Player" : "Position"}</small></div></div>
      <p class="fp-audience">${esc(audience(target, overview.rosterKnown))}</p>
      ${playerPreview(selection, editable, !enabled)}
      ${target.linked && target.inherited.length && !selection.removing
        ? `<p class="fp-muted">${selection.inherited ? "Select actions to replace this position focus for this player only."
          : "Personal actions take priority over the position focus."}</p>` : ""}
    </section>
  </div>`;
}

function footer(selection, state, model) {
  const { target, changed, removing, inherited } = selection;
  const disabled = model.saving || !changed || state.conflict || target.linked === false;
  const publish = model.saving ? "Publishing…" : removing ? (inherited ? "Restore position focus" : "Remove focus")
    : target.playerId ? "Publish to player" : `Publish to ${esc(target.role)}`;
  return `<footer class="fp-foot">
    ${state.error || state.status ? `<p data-gm-focus-feedback tabindex="-1" role="${state.error ? "alert" : "status"}">${esc(state.error || state.status)}</p>`
    : `<p>${target.playerId ? "Player" : "Position"}<strong>${esc(target.name)}</strong></p>`}
    <div>${state.conflict ? '<button type="button" data-focus-reload>Reload latest</button>' :
      changed ? `<button type="button" data-focus-reset ${model.saving ? "disabled" : ""}>Reset</button>` : ""}
    ${model.editable ? `<button type="button" data-focus-publish class="${removing ? "fp-danger" : ""}" ${disabled ? "disabled" : ""}>
        ${!removing ? icon("send") : ""}${publish}</button>` : ""}</div>
  </footer>`;
}

export function renderFocusDialog(model, overview, selection, state) {
  const error = model.error || model.catalogError;
  const intro = heading(model);
  if (model.loading || error || !model.catalog?.focusSchedule?.activityId) {
    return intro + `<div class="fp-info">${icon("target")}<h3>${model.loading ? "Loading focus…" : esc(error || "Choose a training session")}</h3>
      ${error ? '<button type="button" data-focus-reload>Retry</button>' : ""}</div>`;
  }
  return intro + `<div class="fp-layout" data-detail="${Boolean(state.detail && selection)}" ${model.saving || state.conflict ? "inert" : ""}>
    ${recipients(overview, state)}
    ${selection ? selectionView(overview, selection, state, model) : '<div class="fp-info">Choose a recipient</div>'}
  </div>${selection ? footer(selection, state, model) : ""}`;
}
