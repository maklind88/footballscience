import { escapeHtml as html } from "./renderHelpers.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";
import { bibs, exerciseAt, groupsAt, plannedStarters, overlapsExercise, setupFor } from "../services/trainingSession.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";

function playerName(player) {
  return html([player.number, player.name].filter(v => v || v === 0).join(" · "));
}

export function drillGroupFields(state, ms) {
  const { exercises } = setupFor(state);
  const current = exerciseAt(state, ms);
  return `${exercises.length ? `<div class="fs-group-scope">
    <label>Groups for<select data-scope><option value="">Session defaults</option>${exercises.map(ex =>
      `<option value="${html(ex.id)}" ${current?.id === ex.id ? "selected" : ""}>${html(ex.name + " · " +
        (overlapsExercise(ex, exercises) ? ex.pitch : formatVideoTime(ex.startMs)))}</option>`).join("")}
    </select></label><button type="button" data-inherit>Use session defaults</button></div>
    <div class="fs-bib-scope" role="group" aria-label="Apply to" hidden>
      <strong>Apply to</strong><button type="button" data-whole>Whole exercise</button>
      <button type="button" data-from>From ${formatVideoTime(ms).replace(/^0:/, "")}</button>
    </div><div class="fs-bib-history"></div>` : ""}
    <div class="fs-bib-palette" role="group" aria-label="Assign bib">
      ${[...bibs, ""].map(bib => `<button type="button" data-bib="${bib}" aria-pressed="${bib === bibs[0]}">
        ${bib || "None"} <span></span></button>`).join("")}
    </div><div class="fs-bib-list"></div>`;
}

export function bindDrillGroups(dialog, state, ms) {
  const { groups, exercises } = setupFor(state);
  const draft = new Map([["", groups]]);
  for (const ex of exercises) if (ex.groups) draft.set(ex.id, ex.groups);
  const scope = dialog.querySelector("[data-scope]");
  const choice = dialog.querySelector(".fs-bib-scope");
  const history = dialog.querySelector(".fs-bib-history");
  const changes = new Map(exercises.map(ex => [ex.id, [...(ex.bibChanges || [])]]));
  let timed = true;
  const reset = dialog.querySelector("[data-inherit]");
  const list = dialog.querySelector(".fs-bib-list");
  const palette = dialog.querySelector(".fs-bib-palette");
  const colors = [...palette.querySelectorAll("button")];
  let color = bibs[0];
  const key = () => scope?.value || "";
  const active = () => exercises.find(ex => ex.id === key());
  const canTime = () => active()?.startMs < ms && ms < active().endMs;
  const timedEdit = () => timed && canTime();
  const refresh = () => {
    const totals = new Map();
    for (const select of list.querySelectorAll("select")) {
      const row = select.closest(".fs-assignment");
      row.dataset.bib = select.value;
      row.querySelector("button").title = (color || "No bib") + ": " + select.getAttribute("aria-label");
      totals.set(select.value, (totals.get(select.value) || 0) + 1);
    }
    for (const button of colors) {
      button.setAttribute("aria-pressed", String(button.dataset.bib === color));
      button.querySelector("span").textContent = String(totals.get(button.dataset.bib) || 0);
    }
    if (reset) {
      reset.hidden = !key();
      reset.disabled = !draft.has(key()) && !changes.get(key())?.length;
      choice.hidden = !canTime();
      choice.querySelector("[data-whole]").setAttribute("aria-pressed", String(!timedEdit()));
      choice.querySelector("[data-from]").setAttribute("aria-pressed", String(timedEdit()));
      history.innerHTML = (changes.get(key()) || []).map(({playerId, atMs, bib}, index) => {
        const name = state.players.find(p => p.id === playerId)?.name || "Player";
        const label = formatVideoTime(atMs).replace(/^0:/, "") + " · " + name + " · " + (bib || "None");
        return `<button type="button" data-undo-bib="${index}" aria-label="Remove change: ${html(label)}">
          ${html(label)} ${icon("x")}</button>`;
      }).join("");
    }
  };
  const render = () => {
    const rows = groupsAt({groups:draft.get(key()), bibChanges:changes.get(key())}, draft.get(""), timedEdit() ? ms : -1);
    list.innerHTML = state.players.map(p => {
      const bib = rows.find(r => r.playerId === p.id)?.bib || "";
      return `<div class="fs-assignment"><button type="button" data-assign-player>${playerName(p)}</button>
        <select data-id="${html(p.id)}" aria-label="${playerName(p)}">${["", ...bibs].map(b =>
          `<option value="${b}" ${bib === b ? "selected" : ""}>${b || "None"}</option>`).join("")}</select></div>`;
    }).join("");
    refresh();
  };
  const assign = target => {
    const playerId = target.dataset.id;
    if (timedEdit()) {
      const next = changes.get(key()).filter(c => c.playerId !== playerId || c.atMs !== ms);
      const before = groupsAt({groups:draft.get(key()), bibChanges:next}, draft.get(""), ms);
      if ((before.find(row => row.playerId === playerId)?.bib || "") !== target.value) {
        next.push({ playerId, atMs:ms, bib:target.value });
      }
      changes.set(key(), next.sort((a,b) => a.atMs - b.atMs));
      return refresh();
    }
    if (key()) changes.set(key(), changes.get(key()).filter(c => c.playerId !== playerId));
    const rows = (draft.get(key()) || draft.get("")).filter(g => g.playerId !== playerId);
    if (target.value) rows.push({ playerId, bib: target.value });
    draft.set(key(), rows);
    refresh();
  };
  list.onchange = event => assign(event.target);
  palette.onclick = event => {
    const button = event.target.closest("button");
    if (!button) return;
    color = button.dataset.bib;
    refresh();
  };
  list.onclick = event => {
    const button = event.target.closest("[data-assign-player]");
    if (!button) return;
    const select = button.closest(".fs-assignment").querySelector("select");
    if (select.value === color) return;
    select.value = color;
    assign(select);
  };
  if (scope) {
    scope.onchange = () => { timed = true; render(); };
    choice.querySelector("[data-whole]").onclick = () => { timed = false; render(); };
    choice.querySelector("[data-from]").onclick = () => { timed = true; render(); };
    history.onclick = event => {
      const remove = event.target.closest("[data-undo-bib]");
      if (!remove) return;
      changes.get(key()).splice(Number(remove.dataset.undoBib), 1);
      render();
    };
    reset.onclick = () => { draft.delete(key()); changes.set(key(), []); render(); };
  }
  render();
  return () => ({
    groups: draft.get(""),
    exercises: exercises.map(ex => ({ ...ex, groups: draft.get(ex.id) ?? null, bibChanges:changes.get(ex.id) })),
  });
}

export function lineupFields(state) {
  const { groups } = setupFor(state);
  const starters = new Set(groups.filter(g => g.bib === "Starting XI").map(g => g.playerId));
  return `<div class="fs-sub-header"><strong>Substitutions</strong>
    <button type="button" data-add-sub>${icon("plus")} Add substitution</button></div>
    <div class="fs-sub-list"></div>
    <div class="fs-sub-header"><strong data-starters></strong>
      ${plannedStarters(state).length ? '<button type="button" data-planned-lineup>Use planned XI</button>' : ""}</div>
    <div class="fs-bib-list">${state.players.map(p =>
      `<label class="fs-starter"><input type="checkbox" data-id="${html(p.id)}" ${starters.has(p.id) ? "checked" : ""}>
      ${playerName(p)}</label>`).join("")}</div>`;
}

function subRow(sub) {
  return `<fieldset class="fs-sub">
    <label>Video (s)<input required type="number" min="0" name="at" value="${sub.atMs / 1000}"></label>
    <label>Off<select required name="outId"></select></label>
    <label>On<select required name="inId"></select></label>
    <button type="button" data-remove-sub title="Remove substitution" aria-label="Remove substitution">${icon("x")}</button>
  </fieldset>`;
}

export function bindLineup(dialog, state, ms) {
  const { groups, substitutions = [] } = setupFor(state);
  const roster = new Set(state.players.map(p => p.id));
  let absent = groups.filter(g => !roster.has(g.playerId));
  const planned = new Set(plannedStarters(state).map(row => row.playerId));
  const usePlanned = dialog.querySelector("[data-planned-lineup]");
  const names = new Map(state.players.map(p => [p.id, playerName(p)]));
  const checks = [...dialog.querySelectorAll(".fs-starter input")];
  const list = dialog.querySelector(".fs-sub-list");
  const add = dialog.querySelector("[data-add-sub]");
  const events = () => [...list.querySelectorAll("fieldset")].map(row => ({
    row, atMs: row.elements.at.valueAsNumber * 1000,
    outId: row.elements.outId.value, inId: row.elements.inId.value,
  })).sort((a,b) => a.atMs - b.atMs);
  const initial = () => absent.concat(checks.map(el => ({ playerId: el.dataset.id, bib: el.checked ? "Starting XI" : "Bench" })));
  const refresh = () => {
    const players = initial();
    const active = new Set(players.filter(p => p.bib === "Starting XI").map(p => p.playerId));
    dialog.querySelector("[data-starters]").textContent = "Starting XI · " + active.size + " / 11";
    if (usePlanned) {
      usePlanned.disabled = active.size === planned.size && [...active].every(id => planned.has(id));
      const count = planned.size < 11 ? ` (${planned.size}/11)` : "";
      usePlanned.textContent = (usePlanned.disabled ? "Planned XI" : "Use planned XI") + count;
    }
    for (const el of checks) el.disabled = !el.checked && active.size >= 11;
    add.disabled = !active.size || active.size === players.length || list.children.length >= 80;
    const changes = new Map();
    for (const { row, atMs, outId, inId } of events()) {
      for (const [select, value, off] of [[row.elements.outId, outId, true], [row.elements.inId, inId, false]]) {
        const options = players.map(p => p.playerId).filter(id => active.has(id) === off && changes.get(id) !== atMs);
        const invalid = value && !options.includes(value);
        if (invalid) options.push(value);
        select.innerHTML = `<option value="">Select player</option>` + options.map(id =>
          `<option value="${html(id)}" ${id === value ? "selected" : ""}>${names.get(id) || html(id)}</option>`).join("");
        select.setCustomValidity(invalid ? "Check this player against earlier substitutions." : "");
      }
      if (outId && inId) {
        active.delete(outId);
        active.add(inId);
        changes.set(outId, atMs);
        changes.set(inId, atMs);
      }
    }
  };
  const append = sub => {
    list.insertAdjacentHTML("beforeend", subRow(sub));
    const row = list.lastElementChild;
    for (const key of ["outId", "inId"]) {
      if (sub[key]) row.elements[key].add(new dialog.ownerDocument.defaultView.Option("", sub[key], true, true));
    }
    return row;
  };
  substitutions.forEach(append);
  if (usePlanned) usePlanned.onclick = () => {
    absent = absent.map(row => ({ ...row, bib: "Bench" }));
    for (const el of checks) el.checked = planned.has(el.dataset.id);
    // Keep the substitution chain visible and revalidate it against the new starters.
    refresh();
  };
  add.onclick = () => {
    const row = append({ atMs: Math.floor(ms / 1000) * 1000 });
    refresh();
    row.elements.outId.focus();
  };
  list.onclick = event => {
    if (!event.target.closest("[data-remove-sub]")) return;
    event.target.closest("fieldset").remove();
    refresh();
  };
  dialog.addEventListener("change", refresh);
  refresh();
  return () => ({ groups: initial(), substitutions: events().map(({ atMs, outId, inId }) => ({ atMs, outId, inId })) });
}
