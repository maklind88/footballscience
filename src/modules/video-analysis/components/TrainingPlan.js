import { escapeHtml as html } from "./renderHelpers.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";
import { exerciseAt, exerciseLanes, exercisesAt, isMatch, isTraining, moveSessionClock, overlapsExercise, pitchRequired,
  selectedExercise, selectPlayers, setupFor, updateSetup } from "../services/trainingSession.js";
import { bindDrillGroups, bindLineup, drillGroupFields, lineupFields } from "./SessionAssignments.js";
import { selectStaff } from "../timeline/timeline.staff.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { sessionPlannerImport, trainingDate } from "../services/sessionPlannerImport.js";

export function trainingRows(state, durationMs) {
  const match = isMatch(state);
  if (!match && !isTraining(state)) return "";
  const { exercises } = setupFor(state);
  if (!exercises.length && state.fsPlayer?.mode === "code") return "";
  const selected = selectedExercise(state);
  const current = !match && exerciseAt(state, state.timeline?.playheadMs ?? 0);
  const lanes = exerciseLanes(exercises);
  if (!lanes.length) lanes.push([]);
  const percent = ms => Math.min(100, Math.max(0, ms / Math.max(1, durationMs) * 100));
  return lanes.map((list, i) => `<div class="fs-drill-row">
    <div><button type="button" data-fs-session="exercises" title="${match ? 'Edit halves' : 'Edit exercises'}" ${state.canEdit ? "" : "disabled"}>
      ${icon("calendarDays")} ${match ? "Halves" : i ? "Parallel" : "Exercises"} ${icon(list.length ? "pencil" : "plus")}</button>
      ${!i && selected ? `<button type="button" data-fs-session="clear" title="Show all ${match ? "halves" : "exercises"}">All</button>` : ""}</div>
    <div>${list.map((ex,j) => `<button type="button" data-fs-session="focus" data-id="${html(ex.id)}"
      ${match || overlapsExercise(ex, exercises) ? `aria-pressed="${ex.id === selected?.id}"` : ""}
      ${ex.id === current?.id ? 'aria-current="time"' : ""}
      title="${html(ex.name)}${!match && overlapsExercise(ex, exercises) ? " · " + html(ex.pitch) : ""} · ${formatVideoTime(ex.startMs)} - ${formatVideoTime(ex.endMs)}"
      class="${match ? "fs-drill-color-" + j%4 : "fs-exercise-segment"}" style="left:${percent(ex.startMs)}%;width:${percent(ex.endMs)-percent(ex.startMs)}%">${html(ex.name)}${!match && state.canEdit ?
        '<span data-exercise-edge="start" title="Adjust start"></span><span data-exercise-edge="end" title="Adjust end"></span>' : ""}</button>`).join("")}</div>
  </div>`).join("");
}

function bibSummary(groups) {
  if (!groups?.length) return "";
  const totals = new Map();
  for (const { bib } of groups) totals.set(bib, (totals.get(bib) || 0) + 1);
  return `<span class="fs-plan-totals">${[...totals].map(([bib, count]) =>
    `<span data-bib="${html(bib)}" title="${html(bib)}" aria-label="${html(bib)} ${count}">${count}</span>`).join("")}</span>`;
}

function timeField(ex, key, label) {
  const ms = ex[key + "Ms"];
  return `<div class="fs-exercise-time"><label>${label} (s)
    <input required type="number" name="${key}" min="${key === "start" ? 0 : 1}" value="${ms == null ? "" : Math.round(ms / 1000)}">
    </label><button type="button" data-at-clock="${key}" aria-label="Set ${key} at playhead" title="Set ${key} at playhead">${icon("clock")}</button></div>`;
}

function exerciseFields(ex) {
  return `<fieldset class="fs-exercise" data-id="${html(ex.id)}">
    <label><span class="fs-plan-name">Exercise ${bibSummary(ex.groups)}</span><input required name="name" maxlength="60" value="${html(ex.name)}"></label>
    <label hidden>Pitch<input disabled required name="pitch" maxlength="32" value="${html(ex.pitch)}"></label>
    ${timeField(ex, "start", "Start")}
    ${timeField(ex, "end", "End")}
    <button type="button" data-parallel title="Add parallel exercise">${icon("plus")} Parallel</button>
    <button type="button" data-remove title="Remove exercise" aria-label="Remove exercise">${icon("x")}</button>
  </fieldset>`;
}

function refreshParallelFields(dialog) {
  const intervals = [...dialog.querySelectorAll(".fs-exercise")].map(row => ({
    row, startMs: row.elements.namedItem("start").valueAsNumber * 1000,
    endMs: row.elements.namedItem("end").valueAsNumber * 1000,
  })).filter(ex => ex.startMs < ex.endMs);
  for (const row of dialog.querySelectorAll(".fs-exercise")) {
    const interval = intervals.find(ex => ex.row === row);
    const pitch = row.elements.namedItem("pitch");
    pitch.disabled = !interval || !overlapsExercise(interval, intervals);
    pitch.closest("label").hidden = pitch.disabled;
  }
}

function matchFields(exercises) {
  return ["1st half", "2nd half"].map(name => {
    const half = exercises.find(ex => ex.name === name);
    return `<fieldset class="fs-half" data-id="${html(half?.id || "")}">
      <label><input type="checkbox" name="half" value="${name}" ${half ? "checked" : ""}> ${name}</label>
      ${["start","end"].map(key => `<label>${key === "start" ? "Start" : "End"} (s)<input required type="number" min="0"
        name="${key}" value="${half ? half[key + "Ms"] / 1000 : ""}"></label>`).join("")}
    </fieldset>`;
  }).join("");
}

function bindMatchFields(dialog) {
  const refresh = () => {
    for (const row of dialog.querySelectorAll("fieldset")) {
      for (const input of row.querySelectorAll("[type=number]")) input.disabled = !row.querySelector("[name=half]").checked;
    }
  };
  dialog.addEventListener("change", refresh);
  refresh();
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

function plannerBar(plan, loaded) {
  if (!plan) return "";
  return `<div class="fs-plan-bar">
    <strong>Session Planner · ${html(plan.date)} · ${plan.exercises.length} exercises</strong>
    ${plan.ambiguous ? "<span>Multiple sessions on this date</span>" : ""}
    ${plan.skipped ? `<span>Unmatched bibs: ${plan.skipped}</span>` : ""}
    ${loaded ? '<span>Planned times</span><button type="button" data-manual>Start empty</button>' :
      '<button type="button" data-import>Use plan for this video</button>'}
  </div>`;
}

function editPlan(doc, run, groups, ms, addSub = false, adjustment = null) {
  const state = run.store.getState();
  const { revision, exercises, groups: assignments, substitutions } = setupFor(state);
  let readAssignments;
  const clipEnd = state.video.duration_ms || state.videoRef?.durationMs || 86400000;
  const button = `<button type="button" data-add>${icon("plus")} Add exercise</button>`;
  const match = isMatch(state);
  let plan;
  if (!match && !groups) {
    try { plan = sessionPlannerImport(state, run.context); }
    catch { plan = null; }
  }
  const draft = [...exercises];
  const planned = () => plan.exercises.map(ex => ({ ...ex, id: doc.defaultView.crypto.randomUUID() }));
  let loaded = Boolean(plan && !plan.ambiguous && !revision && !draft.length && !assignments.length);
  if (loaded) draft.push(...planned());
  const dialog = sessionDialog(doc, match ? (groups ? "Match lineup" : "Match halves") : groups ? "Training groups" : "Exercises",
    groups ? (match ? lineupFields(state) : drillGroupFields(state, ms)) : match ? matchFields(exercises) :
      plannerBar(plan, loaded) + draft.map(exerciseFields).join("") + button,
    match ? (groups ? "Save lineup" : "Save halves") : groups ? "Save groups" : "Save exercises", async form => {
      const setup = { groups: assignments, exercises, ...(match ? { substitutions } : {}) };
      if (groups) {
        Object.assign(setup, readAssignments());
      } else {
        setup.exercises = [...form.querySelectorAll("fieldset")].filter(row => !match || row.elements.namedItem("half").checked).map(row => ({
          ...draft.find(ex => ex.id === row.dataset.id),
          id: row.dataset.id || doc.defaultView.crypto.randomUUID(),
          name: row.elements.namedItem(match ? "half" : "name").value.trim(),
          pitch: match ? "Match" : row.elements.namedItem("pitch").value.trim() || "Pitch 1",
          startMs: row.elements.namedItem("start").valueAsNumber * 1000, endMs: row.elements.namedItem("end").valueAsNumber * 1000,
        }));
      }
      const current = run.store.getState();
      if (!current.canEdit || current.video?.id !== state.video.id || current.match?.id !== state.match.id ||
        (loaded && trainingDate(current) !== plan.date)) throw new Error("Session changed.");
      if (loaded && !run.context.getTrainingPlan(plan.date, true)) throw new Error("Plan unavailable. Reopen the video.");
      if (!match && setup.exercises.some(ex => !ex.name || ex.name.length > 60 || ex.endMs <= ex.startMs || ex.endMs > clipEnd)) {
        throw new Error("Check exercise names and times against the recording.");
      }
      const clipped = setup.exercises.find(ex => ex.bibChanges?.some(c => c.atMs < ex.startMs || c.atMs >= ex.endMs));
      if (clipped) throw new Error(`A bib change would fall outside ${clipped.name}. Check the exercise times.`);
      const result = await run.clips.saveTrainingSetup({
        matchId: state.match.id, videoId: state.video.id, expectedRevision: revision, setup, ...(match ? { matchSetup: true } : {}),
      });
      run.store.update(current => current.video?.id === state.video.id
        ? selectPlayers(updateSetup(current, state.video.id, result.setup), groups ? { bib: "", ids: [] } : { exerciseId: "" }) : current);
    });
  if (groups) {
    readAssignments = match ? bindLineup(dialog, state, ms) : bindDrillGroups(dialog, state, ms);
    if (addSub) dialog.querySelector("[data-add-sub]")?.click();
    return;
  }
  if (match) return bindMatchFields(dialog);
  const refresh = () => refreshParallelFields(dialog);
  const setEdge = (row, edge, atMs) => {
    const input = row.elements.namedItem(edge);
    input.value = Math.round(atMs / 1000);
    input.focus();
    input.select();
    refresh();
  };
  if (adjustment) {
    const row = [...dialog.querySelectorAll(".fs-exercise")].find(el => el.dataset.id === adjustment.id);
    if (row) setEdge(row, adjustment.edge, adjustment.atMs);
  }
  dialog.addEventListener("input", event => { if (event.target.type === "number") refresh(); });
  refresh();
  const add = dialog.querySelector("[data-add]");
  const manual = dialog.querySelector("[data-manual]");
  if (manual) manual.onclick = () => {
    dialog.querySelectorAll("fieldset").forEach(row => row.remove());
    manual.closest(".fs-plan-bar").remove();
    loaded = false;
    add.click();
  };
  const use = dialog.querySelector("[data-import]");
  if (use) use.onclick = () => {
    const rows = [...dialog.querySelectorAll("fieldset")];
    const incoming = planned();
    // Never replace saved timing, assignments, IDs or changes. Fill only unique matches.
    for (const row of rows) {
      const name = row.elements.namedItem("name").value.trim();
      const saved = draft.find(ex => ex.id === row.dataset.id);
      if (!saved && !name && rows.length === 1) row.remove();
      if (!saved || saved.groups || saved.bibChanges?.length || !name) continue;
      const matches = incoming.filter(ex => ex.name === name);
      if (matches.length !== 1 || rows.filter(other => other.elements.namedItem("name").value.trim() === name).length !== 1) continue;
      const groups = matches[0].groups;
      if (!groups.length) continue;
      draft[draft.indexOf(saved)] = { ...saved, groups };
      row.querySelector(".fs-plan-name").insertAdjacentHTML("beforeend", bibSummary(groups));
    }
    const names = new Set(rows.map(row => row.elements.namedItem("name").value.trim()));
    for (const ex of incoming.filter(ex => !names.has(ex.name))) {
      draft.push(ex);
      add.insertAdjacentHTML("beforebegin", exerciseFields(ex));
    }
    loaded = true;
    use.replaceWith("Planned times · Existing exercises kept");
    refresh();
  };
  add.onclick = () => {
    const ends = [...dialog.querySelectorAll("[name=end]")].map(el => el.valueAsNumber).filter(Number.isFinite);
    const startMs = (ends.length ? Math.max(...ends) : Math.floor(ms / 1000)) * 1000;
    add.insertAdjacentHTML("beforebegin", exerciseFields({
      name: "", pitch: "Pitch 1", id: doc.defaultView.crypto.randomUUID(),
      startMs, endMs: Math.min(Math.floor(clipEnd/1000)*1000, startMs + 300000),
    }));
    refresh();
    add.previousElementSibling.querySelector("input").focus();
  };
  dialog.addEventListener("click", event => {
    const clock = event.target.closest("[data-at-clock]");
    if (clock) return setEdge(clock.closest("fieldset"), clock.dataset.atClock, ms);
    if (event.target.closest("[data-remove]")) {
      event.target.closest("fieldset").remove();
      return refresh();
    }
    const row = event.target.closest("[data-parallel]")?.closest("fieldset");
    if (!row) return;
    const start = row.elements.namedItem("start");
    const end = row.elements.namedItem("end");
    if (!start.reportValidity() || !end.reportValidity()) return;
    const used = new Set([...dialog.querySelectorAll("[name=pitch]")].map(el => el.value.trim().toLowerCase()));
    let number = 1;
    while (used.has("pitch " + number)) number++;
    row.insertAdjacentHTML("afterend", exerciseFields({
      name: "", pitch: "Pitch " + number, id: doc.defaultView.crypto.randomUUID(),
      startMs: start.valueAsNumber * 1000, endMs: end.valueAsNumber * 1000,
    }));
    refresh();
    row.nextElementSibling.querySelector("input").focus();
  });
  if (!draft.length) add.click();
}

export function reviewExerciseTime(doc, run, ms, adjustment) {
  editPlan(doc, run, false, ms, false, adjustment);
}

export function handlePlan(target, run, getTime, seek) {
  if (target.closest("[data-exercise-edge]")) return true;
  const node = target.closest("[data-fs-session]");
  if (!node) return false;
  const state = run.store.getState();
  const action = node.dataset.fsSession;
  if (!isTraining(state) && !isMatch(state)) return false;
  if (action === "sub" && isMatch(state)) {
    if (!state.canEdit) return true;
    const ms = getTime();
    node.closest("[data-video-analysis-fs-player-workstation]")?.querySelector("[data-video-analysis-video]")?.pause();
    editPlan(node.ownerDocument, run, true, ms, true);
    return true;
  }
  if (action === "groups" || action === "exercises") {
    if (!state.canEdit) return true;
    const ms = getTime();
    if (isTraining(state)) {
      node.closest("[data-video-analysis-fs-player-workstation]")?.querySelector("[data-video-analysis-video]")?.pause();
      run.store.update(current => moveSessionClock(current, ms));
    }
    editPlan(node.ownerDocument, run, action === "groups", ms);
    return true;
  }
  if ((action === "switch-pitch" || action === "focus") && isTraining(state)) {
    const next = setupFor(state).exercises.find(ex => ex.id === node.dataset.id);
    if (!next || state.savingPlayers) return true;
    let ms = getTime();
    const active = exercisesAt(state, ms);
    if (active.length < 2 || !active.includes(next)) {
      if (action !== "focus") return true;
      ms = next.startMs;
      seek(ms);
      if (exercisesAt(state, ms).length < 2) return true;
    }
    if (selectedExercise(state)?.id === next.id) return true;
    run.store.update(current => {
      const scoped = selectStaff(current, current.timeline?.staffIds);
      return selectPlayers({ ...scoped, timeline: { ...scoped.timeline, playheadMs: ms },
        error: current.error === pitchRequired ? "" : current.error },
      { exerciseId: next.id, ids: [], bib: "" });
    });
    return true;
  }
  if (action !== "focus" && action !== "clear") return false;
  const ex = setupFor(state).exercises.find(e => e.id === node.dataset.id && e.id !== selectedExercise(state)?.id);
  run.store.update(current => selectPlayers(selectStaff(current, current.timeline?.staffIds), {
    exerciseId: ex?.id || "", ids: [], bib: "",
  }));
  if (ex && (isMatch(state) || !exercisesAt(state, getTime()).includes(ex))) seek(ex.startMs);
  return true;
}
