import { escapeHtml as html } from "./renderHelpers.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";
import { bibs, groupFor, isMatch, isTraining, selectedExercise, selectPlayers, setupFor, updateSetup } from "../services/trainingSession.js";
import { selectStaff } from "../timeline/timeline.staff.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";

export function trainingRows(state, durationMs) {
  const match = isMatch(state);
  if (!match && !isTraining(state)) return "";
  const { exercises } = setupFor(state);
  if (!exercises.length && state.fsPlayer?.mode === "code") return "";
  const selected = selectedExercise(state);
  const pitches = new Map();
  for (const ex of exercises) {
    const key = ex.pitch.toLowerCase();
    if (!pitches.has(key)) pitches.set(key, []);
    pitches.get(key).push(ex);
  }
  if (!pitches.size) pitches.set("", []);
  const percent = ms => Math.min(100, Math.max(0, ms / Math.max(1, durationMs) * 100));
  return [...pitches.values()].map((list, i) => `<div class="fs-drill-row">
    <div><button type="button" data-fs-session="exercises" title="${match ? 'Edit halves' : 'Edit exercises'}" ${state.canEdit ? "" : "disabled"}>
      ${icon("calendarDays")} ${match ? "Halves" : html(list[0]?.pitch || "Exercises")} ${icon(list.length ? "pencil" : "plus")}</button>
      ${!i && selected ? `<button type="button" data-fs-session="clear" title="Show all ${match ? "halves" : "exercises"}">All</button>` : ""}</div>
    <div>${list.map((ex,j) => `<button type="button" data-fs-session="focus" data-id="${html(ex.id)}"
      aria-pressed="${ex.id === selected?.id}" title="${html(ex.name)} · ${formatVideoTime(ex.startMs)} - ${formatVideoTime(ex.endMs)}"
      class="fs-drill-color-${j%4}" style="left:${percent(ex.startMs)}%;width:${percent(ex.endMs)-percent(ex.startMs)}%">${html(ex.name)}</button>`).join("")}</div>
  </div>`).join("");
}

function exerciseFields(ex) {
  return `<fieldset data-id="${html(ex.id)}">
    <label>Exercise<input required name="name" maxlength="60" value="${html(ex.name)}"></label>
    <label>Pitch<input required name="pitch" maxlength="32" value="${html(ex.pitch)}"></label>
    <label>Start (s)<input required type="number" name="start" min="0" value="${Math.round(ex.startMs / 1000)}"></label>
    <label>End (s)<input required type="number" name="end" min="1" value="${Math.round(ex.endMs / 1000)}"></label>
    <button type="button" data-remove title="Remove exercise" aria-label="Remove exercise">${icon("x")}</button>
  </fieldset>`;
}

function matchFields(state, groups, exercises) {
  if (groups) return `<strong data-starters></strong><div class="fs-bib-list">${state.players.map(p =>
    `<label class="fs-starter"><input type="checkbox" data-id="${html(p.id)}" ${groupFor(state,p.id) === "Starting XI" ? "checked" : ""}>
      <b>${html(String(p.number ?? ""))}</b> ${html(p.name)}</label>`).join("")}</div>`;
  return ["1st half", "2nd half"].map(name => {
    const half = exercises.find(ex => ex.name === name);
    return `<fieldset class="fs-half" data-id="${html(half?.id || "")}">
      <label><input type="checkbox" name="half" value="${name}" ${half ? "checked" : ""}> ${name}</label>
      ${["start","end"].map(key => `<label>${key === "start" ? "Start" : "End"} (s)<input required type="number" min="0"
        name="${key}" value="${half ? half[key + "Ms"] / 1000 : ""}"></label>`).join("")}
    </fieldset>`;
  }).join("");
}

function bindMatchFields(dialog, groups) {
  const refresh = () => {
    if (groups) {
      const count = dialog.querySelectorAll("input:checked").length;
      dialog.querySelector("[data-starters]").textContent = "Starting XI · " + count + " / 11";
      for (const input of dialog.querySelectorAll("input")) input.disabled = !input.checked && count >= 11;
    } else {
      for (const row of dialog.querySelectorAll("fieldset")) {
        for (const input of row.querySelectorAll("[type=number]")) input.disabled = !row.querySelector("[name=half]").checked;
      }
    }
  };
  dialog.addEventListener("change", refresh);
  refresh();
}

function renderBibs(state) {
  return state.players.map(p => `<label class="fs-assignment">
    <span>${html([p.number, p.name].filter(value => value || value === 0).join(" · "))}</span>
    <select data-id="${html(p.id)}">${["", ...bibs].map(b => `<option value="${b}" ${groupFor(state,p.id) === b ? "selected" : ""}>${b || "None"}</option>`).join("")}</select>
  </label>`).join("");
}

export function sessionDialog(doc, title, content, submitText, save) {
  const dialog = doc.createElement("dialog");
  dialog.className = "fs-training-editor";
  dialog.setAttribute("aria-label", title);
  dialog.innerHTML = `<form><header><h2>${html(title)}</h2><button type="button" data-close aria-label="Close">${icon("x")}</button></header>
    <section>${content}</section>
    <footer><small role="alert"></small><button type="button" data-close>Cancel</button>
    <button class="fs-primary" type="submit">${html(submitText)}</button></footer></form>`;
  doc.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.onclick = event => { if (event.target.closest("[data-close]")) dialog.close(); };
  dialog.onsubmit = async event => {
    event.preventDefault();
    const button = dialog.querySelector("[type=submit]");
    if (button.disabled) return;
    button.disabled = true;
    try {
      await save(dialog);
      dialog.close();
    } catch (error) {
      dialog.querySelector("[role=alert]").textContent = error.message || "Could not save changes.";
      button.disabled = false;
    }
  };
  dialog.showModal();
  return dialog;
}

function editPlan(doc, run, groups, ms) {
  const state = run.store.getState();
  const { revision, exercises, groups: assignments } = setupFor(state);
  const clipEnd = state.video.duration_ms || state.videoRef?.durationMs || 86400000;
  const button = `<button type="button" data-add>${icon("plus")} Add exercise</button>`;
  const match = isMatch(state);
  const dialog = sessionDialog(doc, match ? (groups ? "Match lineup" : "Match halves") : groups ? "Training groups" : "Exercises & pitches",
    match ? matchFields(state, groups, exercises) : groups ? `<div class="fs-bib-list">${renderBibs(state)}</div>` : exercises.map(exerciseFields).join("") + button,
    match ? (groups ? "Save lineup" : "Save halves") : groups ? "Save groups" : "Save exercises", async form => {
      const setup = { groups: assignments, exercises };
      if (groups) {
        const inputs = [...form.querySelectorAll(match ? "input[data-id]" : "select")];
        const roster = new Set(inputs.map(el => el.dataset.id));
        setup.groups = assignments.filter(g => !roster.has(g.playerId)).concat(
          inputs.filter(el => el.value).map(el => ({ playerId: el.dataset.id, bib: match ? (el.checked ? "Starting XI" : "Bench") : el.value })));
      } else {
        setup.exercises = [...form.querySelectorAll("fieldset")].filter(row => !match || row.elements.namedItem("half").checked).map(row => ({
          id: row.dataset.id || doc.defaultView.crypto.randomUUID(),
          name: row.elements.namedItem(match ? "half" : "name").value.trim(), pitch: match ? "Match" : row.elements.namedItem("pitch").value.trim(),
          startMs: row.elements.namedItem("start").valueAsNumber * 1000, endMs: row.elements.namedItem("end").valueAsNumber * 1000,
        }));
      }
      if (run.store.getState().video?.id !== state.video.id) throw new Error("Session changed.");
      const result = await run.clips.saveTrainingSetup({
        matchId: state.match.id, videoId: state.video.id, expectedRevision: revision, setup, ...(match ? { matchSetup: true } : {}),
      });
      run.store.update(current => current.video?.id === state.video.id
        ? selectPlayers(updateSetup(current, state.video.id, result.setup), groups ? { bib: "", ids: [] } : { exerciseId: "" }) : current);
    });
  if (match) return bindMatchFields(dialog, groups);
  if (groups) return;
  const add = dialog.querySelector("[data-add]");
  add.onclick = () => {
    const last = [...dialog.querySelectorAll("fieldset")].at(-1);
    const startMs = last ? last.elements.namedItem("end").valueAsNumber * 1000 : Math.floor(ms / 1000) * 1000;
    add.insertAdjacentHTML("beforebegin", exerciseFields({
      name: "", pitch: last?.elements.namedItem("pitch").value || "Pitch 1", id: doc.defaultView.crypto.randomUUID(),
      startMs, endMs: Math.min(Math.floor(clipEnd/1000)*1000, startMs + 300000),
    }));
    add.previousElementSibling.querySelector("input").focus();
  };
  dialog.addEventListener("click", event => event.target.closest("[data-remove]")?.closest("fieldset")?.remove());
  if (!exercises.length) add.click();
}

export function handlePlan(target, run, getTime, seek) {
  const node = target.closest("[data-fs-session]");
  if (!node) return false;
  const state = run.store.getState();
  const action = node.dataset.fsSession;
  if (!isTraining(state) && !isMatch(state)) return false;
  if (action === "groups" || action === "exercises") {
    if (!state.canEdit) return true;
    editPlan(node.ownerDocument, run, action === "groups", getTime());
    return true;
  }
  if (action !== "focus" && action !== "clear") return false;
  const ex = setupFor(state).exercises.find(e => e.id === node.dataset.id && e.id !== selectedExercise(state)?.id);
  run.store.update(current => selectPlayers(selectStaff(current, current.timeline?.staffIds), { exerciseId: ex?.id || "" }));
  if (ex) seek(ex.startMs);
  return true;
}
