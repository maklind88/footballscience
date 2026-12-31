import { dateLabel, isValidDate, shiftDate, weekDates } from "./performance-overview.mjs";
import { liftRequest, maxExercises, newExercise, requestLift } from "./performance-lift-data.mjs";
import { filledRows, parseProgram, programCsv, startingExercises } from "./performance-lift-program-data.mjs";
import { icon, normalize, sessionLabel } from "./performance-lift-board.mjs";

function control(action, label, style = "") {
  return `<button type="button" data-library="${action}" class="${style}">${label}</button>`;
}

function sources(data) {
  const players = new Map(data.players.map(p => [p.id, p.name]));
  return data.sessions.filter(row => !["withdrawn", "archived"].includes(row.status)).map(row => ({
    title: players.get(row.playerId),
    info: `${dateLabel(row.day)} · ${sessionLabel(row)} · ${row.exercises.map(ex => ex.name).join(", ")}`,
    source: row,
  }));
}

function exercises(programs) {
  const custom = programs.flatMap(p => p.names.map((title, index) =>
    ({ title, info: p.title, id: p.id, index })));
  return [...custom, ...startingExercises.map(title =>
    ({ title, info: "Exercise name", source: { exercises: [{ ...newExercise(), name: title }] } }))];
}

export function openLiftLibrary(s, action, { escape, current, getToken, apply, denied }) {
  const board = s.screen === "board";
  const singles = action === "exercises";
  const week = weekDates(s.day)[0];
  const used = board ? 0 : filledRows(s.editor).length;
  const dialog = document.createElement("dialog");
  dialog.className = "pr-lift-library";
  dialog.setAttribute("aria-label", singles ? "Browse exercises" : "Program library");
  let tab = action === "csv" ? "CSV" : "Team programs";
  let first = week, query = "", choices = [], selection, controller;
  const open = () => dialog.open && current(s);
  const find = selector => dialog.querySelector(selector);
  const close = () => dialog.close();
  dialog.onclose = () => { controller?.abort(); dialog.remove(); };
  s.host.append(dialog);

  function frame(heading, html, back = false) {
    dialog.innerHTML = `<header><h3>${escape(heading)}</h3>${control("close", "Close")}</header>
      ${back ? control("back", "‹ Back") : singles ? "" : `<div class="pr-lift-tabs">
        ${["Team programs", "Player sessions", "CSV"].map(name =>
          `<button type="button" data-library="${name}" aria-pressed="${name === tab}">${name === "CSV" ? "Upload CSV" : name}</button>`).join("")}</div>`}
      ${html}<p role="alert" tabindex="-1" hidden></p>`;
  }
  function error(message) {
    const node = find("[role=alert]");
    node.textContent = message;
    node.hidden = false;
    node.focus();
  }
  // Cancellation also covers quick week / tab changes and workspace switches.
  async function read(work, show) {
    controller?.abort();
    controller = new AbortController();
    const signal = AbortSignal.any([s.controller.signal, controller.signal]);
    try {
      const token = await getToken();
      if (!open() || signal.aborted) return;
      const value = await work(token, signal);
      if (open() && !signal.aborted) show(value);
    } catch (err) {
      if (!open() || signal.aborted) return;
      if ([401, 403].includes(err.status)) return denied(err);
      if (singles && find("[data-results]")) list(exercises([]));
      else if (find("[data-results]")) find("[data-results]").innerHTML = control("retry", "Try again");
      error("Could not load the saved programs. Try again.");
    }
  }

  function filter() {
    const value = normalize(query);
    const results = choices.map(({ title, info }, index) =>
      !normalize(title + " " + info).includes(value) ? "" :
        `<button type="button" data-choice="${index}"><span><strong>${escape(title)}</strong>
          <small>${escape(info)}</small></span>${icon("arrow")}</button>`).join("");
    find("[data-results]").innerHTML = results || `<p>${value ? "No matches." : tab === "Player sessions"
      ? "No saved sessions this week." : "No team programs yet. Create a program or upload a CSV."}</p>`;
  }
  function list(rows) {
    choices = rows;
    filter();
  }

  function browse() {
    controller?.abort();
    selection = null;
    const title = singles ? "Browse exercises" : board ? "Program library" : "Load program";
    if (tab === "CSV") {
      frame(title, `<div class="pr-lift-file"><label>Choose a program (CSV)<input type="file" accept=".csv,text/csv" data-import></label>
        <p>One row per exercise, up to ${maxExercises}. Include exercise, sets and reps.</p>
        <a download="Lift-program.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent(programCsv)}">Download CSV template</a></div>`);
      return;
    }
    const sessions = !singles && tab === "Player sessions";
    frame(title, `${sessions ? `<div class="pr-lift-history">
      ${control("previous", "‹ Previous")}<input aria-label="Session week" type="date" value="${first}">
      ${control("next", "Next ›")}</div>` : ""}
      <input type="search" aria-label="Search library" placeholder="${sessions ? "Search player or exercise" : "Search by name"}"
        value="${escape(query)}"><div data-results><p>Loading…</p></div>`);
    choices = [];
    if (sessions) {
      if (first === week) list(sources(s.data));
      else void read((token, signal) => requestLift(first, token, signal), data => list(sources(data)));
    } else {
      void read((token, signal) => liftRequest(week, token, signal, null, "list"), ({ programs }) =>
        list(singles ? exercises(programs) : programs.map(p => ({ id: p.id, title: p.title, info: p.names.join(", ") }))));
    }
  }

  function preview(source, title) {
    selection = source;
    const rows = source.exercises;
    const playerSession = Boolean(source.playerId);
    const destination = board && !singles;
    const samePlayer = playerSession && s.screen === "editor" && source.playerId === s.playerId;
    const canApply = used + rows.length <= maxExercises;
    const name = s.screen === "editor" ? `${s.player.name} · ${dateLabel(s.day)}` : "";
    frame(title, `<ol>${rows.map(row => {
      const details = [row.sets && `${row.sets} × ${row.reps}`, row.load, row.rest && "Rest " + row.rest,
        row.media?.kind === "youtube" ? "YouTube" : row.media?.kind].filter(Boolean);
      return `<li><strong>${escape(row.name)}</strong><small>${escape(details.join(" · "))}</small>
        ${row.note ? `<small>${escape(row.note)}</small>` : ""}</li>`;
    }).join("")}</ol>
    ${playerSession && rows.some(row => row.load || row.note)
      ? `<label class="pr-lift-include"><input type="checkbox" data-personal${samePlayer ? " checked" : ""}>Include loads and coaching cues</label>` : ""}
    ${name ? `<p>${escape(name)}</p>` : ""}
    ${!canApply ? `<p>This would exceed ${maxExercises} exercises. Remove an exercise first.</p>` : ""}
    ${destination ? `<form class="pr-lift-assign">
      <label>Player<select required data-target><option value="">Select player</option>${s.data.players.map(p =>
        `<option value="${escape(p.id)}">${escape(p.name)}</option>`).join("")}</select></label>
      <label>Lift date<input type="date" required data-day min="${s.data.today}" value="${s.day < s.data.today ? s.data.today : s.day}"></label></form>` : ""}
    <footer>${destination ? control("build", "Edit as new program") : ""}
      ${canApply ? control("apply", destination ? "Prepare draft" : board ? "Create with exercise" : singles ? "Add exercise"
        : used ? "Append exercises" : "Use program", "pr-lift-primary") : ""}</footer>`, true);
    find("[data-library=back]").focus();
  }

  function choose(item) {
    if (item.source) return preview(item.source, item.title);
    frame(item.title, "<p>Loading…</p>", true);
    void read((token, signal) => liftRequest(week, token, signal, null, item.id), ({ program }) => {
      if (!program || program.id !== item.id || !program.exercises?.length || program.exercises.length > maxExercises) throw Error();
      preview({ programId: program.id, title: singles ? "" : program.title,
        exercises: singles ? [program.exercises[item.index]] : program.exercises }, item.title);
    });
  }

  function accept(build) {
    let destination;
    if (!build && find("form")) {
      if (!find("form").reportValidity()) return;
      destination = { playerId: find("[data-target]").value, day: find("[data-day]").value };
      if (s.data.sessions.some(row => row.playerId === destination.playerId && row.day === destination.day)) {
        return error("There is already a session on this date. Open it to add exercises.");
      }
    }
    let source = selection;
    if (source.playerId && !find("[data-personal]")?.checked) {
      source = { ...source, exercises: source.exercises.map(row => ({ ...row, load: "", note: "" })) };
    }
    close();
    apply(source, destination);
  }

  dialog.onclick = event => {
    const button = event.target.closest("button");
    if (!button || !open()) return;
    if (button.dataset.choice) return choose(choices[Number(button.dataset.choice)]);
    const key = button.dataset.library;
    if (key === "close") return close();
    if (key === "apply" || key === "build") return accept(key === "build");
    if (key === "next" || key === "previous") first = shiftDate(first, key === "next" ? 7 : -7);
    if (["Team programs", "Player sessions", "CSV"].includes(key)) {
      tab = key;
      query = "";
    }
    browse();
  };
  dialog.oninput = ({ target }) => {
    if (target.type === "search") { query = target.value; filter(); }
  };
  dialog.onchange = async ({ target }) => {
    if (target.matches('[aria-label="Session week"]') && isValidDate(target.value)) {
      first = weekDates(target.value)[0];
      browse();
    }
    if (!target.matches("[data-import]") || !target.files.length) return;
    const file = target.files[0];
    target.value = "";
    if (file.size > 160000 || !/\.csv$/i.test(file.name)) return error("Choose a CSV file up to 160 kB.");
    try {
      const source = parseProgram(await file.text(), file.name);
      if (open() && target.isConnected) preview(source, source.csvTitle || "Uploaded program");
    } catch (err) {
      if (open() && target.isConnected) error(err.message);
    }
  };
  browse();
  dialog.showModal();
  find('input[type="search"]')?.focus();
}
