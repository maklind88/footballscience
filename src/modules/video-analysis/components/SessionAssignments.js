import { escapeHtml as html } from "./renderHelpers.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";
import { bibs, exerciseAt, overlapsExercise, setupFor } from "../services/trainingSession.js";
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
    </select></label><button type="button" data-inherit>Use session defaults</button></div>` : ""}
    <div class="fs-bib-palette" role="group" aria-label="Assign bib">
      ${[...bibs, ""].map(bib => `<button type="button" data-bib="${bib}" aria-pressed="${bib === bibs[0]}">
        ${bib || "None"} <span></span></button>`).join("")}
    </div><div class="fs-bib-list"></div>`;
}

export function bindDrillGroups(dialog, state) {
  const { groups, exercises } = setupFor(state);
  const draft = new Map([["", groups]]);
  for (const ex of exercises) if (ex.groups) draft.set(ex.id, ex.groups);
  const scope = dialog.querySelector("[data-scope]");
  const reset = dialog.querySelector("[data-inherit]");
  const list = dialog.querySelector(".fs-bib-list");
  const palette = dialog.querySelector(".fs-bib-palette");
  const colors = [...palette.querySelectorAll("button")];
  let color = bibs[0];
  const key = () => scope?.value || "";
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
      reset.disabled = !draft.has(key());
    }
  };
  const render = () => {
    const rows = draft.get(key()) || draft.get("");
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
  if (scope) scope.onchange = render;
  if (reset) reset.onclick = () => { draft.delete(key()); render(); };
  render();
  return () => ({
    groups: draft.get(""),
    exercises: exercises.map(ex => ({ ...ex, groups: draft.get(ex.id) ?? null })),
  });
}

export function lineupFields(state) {
  const { groups } = setupFor(state);
  const starters = new Set(groups.filter(g => g.bib === "Starting XI").map(g => g.playerId));
  return `<div class="fs-sub-header"><strong>Substitutions</strong>
    <button type="button" data-add-sub>${icon("plus")} Add substitution</button></div>
    <div class="fs-sub-list"></div>
    <strong data-starters></strong><div class="fs-bib-list">${state.players.map(p =>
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
  const absent = groups.filter(g => !roster.has(g.playerId));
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
