import { dateLabel, isValidDate, shiftDate, weekDates } from "./performance-overview.mjs";
import { canEdit, createEditor, liftPayload, maxExercises, newExercise, requestLift, liftRequest } from "./performance-lift-data.mjs";
import { teamLiftDays } from "./performance-lift-schedule.mjs";
import { positionGroup } from "./performance-squad-roster.mjs";
import { filterBoard } from "./performance-lift-board.mjs";
import { filledRows } from "./performance-lift-program-data.mjs";
import { openLiftLibrary } from "./performance-lift-library.mjs";
import { renderLift } from "./performance-lift-renderer.mjs";
import { editMedia, previewMedia, uploadFiles } from "./performance-lift-media.mjs";

// Use the same club day as FS Player, regardless of which day was being
// reviewed in another tab. Only an individual session has a selected date.
export const liftToday = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" }).format(new Date());

// Squad supplies display order and photos. Only the Lift response determines membership.
function rosterPlayers(players, squad) {
  if (!Array.isArray(squad)) return players;
  const profiles = new Map(squad.map((p, order) => [p.id, { order, photoUrl: p.photoUrl, position: positionGroup(p) }]));
  const rank = player => profiles.get(player.id)?.order ?? squad.length;
  return players.map(({ id, name }) => {
    const profile = profiles.get(id);
    return { id, name, position: profile?.position, portrait: profile && { id, name, photoUrl: profile.photoUrl } };
  }).sort((left, right) => rank(left) - rank(right));
}

export function createLift({ getToken, escape, active, getLiftSquad, openDate }) {
  let state;
  let playerId = "";
  let detail = false;
  const current = s => s === state && active() && s.host.isConnected;

  function reset() {
    state?.host.querySelector("dialog")?.close();
    state?.controller.abort();
    state = null;
    detail = false;
    playerId = "";
  }

  function canLeave() {
    if (state?.busy && state.data) return false;
    return !state?.dirty || window.confirm("Discard unsaved changes to this Lift session?");
  }

  function select(s, day, copy) {
    s.day = day;
    s.player = s.data.players.find(p => p.id === playerId) || s.data.players[0];
    s.playerId = playerId = s.player?.id || "";
    s.saved = s.data.sessions.find(session => session.playerId === playerId && session.day === day);
    s.editor = createEditor(copy || s.saved, Boolean(copy));
    if (copy?.programId) s.editor.title = copy.title;
    s.dirty = Boolean(copy);
    s.copyPlayer = playerId;
    s.copyDay = day < s.data.today ? s.data.today : shiftDate(day, 1);
    s.copyOpen = false;
    s.error = "";
    s.notice = copy ? "Copied as an unsaved draft. Review the exercises before sharing." : "";
  }

  function draw(s, focus) {
    if (!current(s)) return;
    const { host } = s;
    const scrollTop = host.querySelector("[data-lift-roster]")?.scrollTop;
    host.querySelector("dialog")?.close();
    host.toggleAttribute("data-lift-detail", s.screen === "editor");
    host.innerHTML = renderLift(s, escape);
    const roster = host.querySelector("[data-lift-roster]");
    if (roster) {
      if (scrollTop != null) roster.scrollTop = scrollTop;
      const selected = roster.querySelector("[aria-pressed=true]");
      if (selected && (selected.offsetTop < roster.scrollTop ||
          selected.offsetTop + selected.offsetHeight > roster.scrollTop + roster.clientHeight)) {
        roster.scrollTop = selected.offsetTop - 32;
      }
    }
    if (s.busy) for (const el of host.querySelectorAll("input,textarea,select,button")) el.disabled = true;
    if (focus) host.querySelector(focus)?.focus();
  }

  function failure(s, error, action) {
    if ([401, 403].includes(error.status)) {
      detail = false;
      Object.assign(s, { screen: "board", data: null, nextWeek: null, saved: null, editor: null, player: null, dirty: false });
      s.error = "Lift access is unavailable. Check your sign-in and team permissions.";
    } else if (action === "save-program") {
      s.error = error.reason || "Could not confirm the program was saved. Check the library before trying again.";
    } else if (error.status === 409) {
      s.error = error.reason || "The session changed. Refresh Lift before continuing.";
    } else {
      s.error = error.reason || (action
        ? "Could not confirm the change. Refresh Lift to check the saved session."
        : "Could not load Lift. Try again.");
    }
  }

  // Retain the source during a cross-week copy. Never open an existing session as the destination.
  async function request(s, { action, copy } = {}) {
    const day = copy ? s.copyDay : s.day;
    const week = weekDates(day)[0];
    s.busy = true;
    s.error = s.notice = "";
    draw(s);
    try {
      const token = await getToken();
      if (!current(s)) return;
      if (["draft", "publish", "save-program"].includes(action)) await uploadFiles(s, token);
      if (!current(s)) return;
      const body = action ? liftPayload(s, action) : undefined;
      if (action === "save-program") {
        const saved = await liftRequest(week, token, s.controller.signal, body);
        if (!current(s)) return;
        if (!saved.id || saved.title !== body.title) throw Error();
        detail = false;
        s.screen = "board";
        select(s, day);
        s.notice = `“${saved.title}” saved to the program library.`;
        return;
      }
      // Never extend a write or a player-specific read. Only the roster
      // needs both weeks, including the next Monday when today is Sunday.
      const boardRead = s.screen === "board" && !copy && !body;
      const [data, nextWeek] = await Promise.all([
        requestLift(week, token, s.controller.signal, body),
        boardRead ? requestLift(shiftDate(week, 7), token, s.controller.signal) : null,
      ]);
      if (!current(s)) return;
      if (nextWeek) {
        const roster = new Set(data.players.map(p => p.id));
        // A team change between reads must not open a different player.
        if (data.today !== nextWeek.today || roster.size !== nextWeek.players.length ||
            nextWeek.players.some(p => !roster.has(p.id))) throw new Error("Lift roster changed");
      }
      if (copy) {
        if (day < data.today || !data.players.some(p => p.id === s.copyPlayer)) {
          s.error = "Choose a current player and a date from today onward.";
          return;
        }
        if (data.sessions.some(session => session.playerId === s.copyPlayer && session.day === day)) {
          s.error = "This player already has a session on that date. Choose an empty day.";
          return;
        }
        playerId = s.copyPlayer;
        detail = true;
        s.screen = "editor";
      }
      s.nextWeek = nextWeek;
      s.data = { ...data, players: rosterPlayers(data.players, getLiftSquad?.()) };
      // During the first read the date picker may move within this week.
      select(s, copy ? day : s.day, copy);
      if (action) s.notice = {
        draft: "Draft saved. Only staff can see this session.",
        publish: `Published to FS Player for ${s.player.name}.`,
        archive: "Session moved to the player’s Archive.",
        withdraw: "Withdrawn from FS Player.",
      }[action];
      if (copy) openDate(day);
    } catch (error) {
      if (current(s)) failure(s, error, action);
    } finally {
      s.busy = false;
      draw(s, s.error ? "[role=alert]" : copy ? '[data-lift-field="name"]' : action ? "[role=status]" : "");
    }
  }

  function editRows(s, control, action) {
    const rows = s.editor.exercises;
    let index = Number(control.closest("[data-lift-row]")?.dataset.liftRow);
    if (action === "add" && rows.length < maxExercises) {
      index = rows.length;
      rows.push(newExercise());
    } else if (action === "remove" && rows.length > 1 && rows[index]) {
      rows.splice(index, 1);
      index = Math.min(index, rows.length - 1);
    } else if (["up", "down"].includes(action)) {
      const next = index + (action === "up" ? -1 : 1);
      if (!rows[index] || !rows[next]) return;
      [rows[next], rows[index]] = [rows[index], rows[next]];
      index = next;
    } else return;
    s.dirty = true;
    s.notice = "";
    draw(s, `[data-lift-row="${index}"] [data-lift-field="name"]`);
  }

  function changeMedia(s, control, action, file) {
    const index = Number(control.closest("[data-lift-row]").dataset.liftRow);
    const row = s.editor.exercises[index];
    if (editMedia(row, action, file)) {
      s.dirty = true;
      s.copyOpen = false;
      s.notice = "";
    }
    const target = row.link !== undefined ? "[data-youtube]" : row.file || row.media
      ? ".pr-lift-media :is(a,button)" : '[data-lift-action="file"]';
    draw(s, `[data-lift-row="${index}"] ${target}`);
  }

  function click(s, event) {
    const control = event.target.closest("[data-lift-action]");
    if (!control || !current(s) || s.busy) return;
    const action = control.dataset.liftAction;
    if (action === "board" && canLeave()) {
      detail = false;
      s.screen = "board";
      select(s, s.data.today);
      if (s.nextWeek) draw(s, "[data-lift-search]");
      else {
        s.data = s.player = null;
        void request(s);
      }
    } else if (action === "open") {
      const day = control.dataset.sessionDay || s.data.today;
      const week = weekDates(day)[0];
      if (week === s.nextWeek.week) {
        s.data = { ...s.nextWeek, players: rosterPlayers(s.nextWeek.players, getLiftSquad?.()) };
        s.nextWeek = null;
      }
      detail = true;
      s.screen = "editor";
      playerId = control.value;
      select(s, day);
      openDate(day);
    } else if (action === "create") {
      startProgram(s);
    } else if (["library", "exercises", "csv"].includes(action)) {
      openLiftLibrary(s, action, { escape, getToken, current,
        apply: (source, destination) => useProgram(s, source, destination),
        denied: error => { failure(s, error); draw(s); },
      });
    } else if (action === "preview") {
      const row = s.editor.exercises[Number(control.dataset.mediaIndex)];
      if (row?.file || row?.origin) void previewMedia(s, row, getToken);
    } else if (action === "refresh") {
      if (canLeave()) void request(s);
    } else if (action === "player") {
      choosePlayer(s, control.value);
    } else if (action === "toggle-copy" && s.saved && !s.dirty) {
      s.copyOpen = !s.copyOpen;
      draw(s, s.copyOpen ? "[data-lift-copy-player]" : '[data-lift-action="toggle-copy"]');
    } else if (action === "copy" && s.saved && !s.dirty) {
      if (control.form.reportValidity() && isValidDate(s.copyDay)) void request(s, { copy: s.saved });
    } else if (action === "archive" && s.saved?.status === "published") {
      if (window.confirm(`Archive the ${dateLabel(s.day)} session for ${s.player.name}? They’ll still see a read-only summary in Archive.`)) {
        void request(s, { action });
      }
    } else if (action === "withdraw" && (s.saved?.status === "archived" ||
        (s.saved?.status === "published" && s.day >= s.data.today))) {
      if (window.confirm(`Withdraw the ${dateLabel(s.day)} session from FS Player for ${s.player.name}?`)) {
        void request(s, { action });
      }
    } else if (s.screen === "builder" || canEdit(s)) {
      if (action === "file") {
        control.closest("fieldset").querySelector("[data-lift-file]").click();
      } else if (["youtube", "cancel-link", "attach", "detach"].includes(action)) {
        changeMedia(s, control, action);
      } else if (["draft", "publish", "save-program"].includes(action)) {
        if ((action === "save-program") !== (s.screen === "builder")) return;
        if (action === "save-program") {
          const name = s.host.querySelector("[data-program-name]");
          name.setCustomValidity(name.value.trim() ? "" : "Enter a program name.");
          if (!name.reportValidity()) return;
        }
        if (!control.form.reportValidity()) return;
        for (const [index, row] of s.editor.exercises.entries()) {
          if (row.link === undefined) continue;
          if (!editMedia(row, "attach")) {
            draw(s, `[data-lift-row="${index}"] [data-youtube]`);
            return;
          }
          s.dirty = true;
        }
        void request(s, { action });
      } else editRows(s, control, action);
    }
  }

  function startProgram(s, source) {
    s.screen = "builder";
    s.editor = { ...createEditor(source, true), title: source?.csvTitle || "" };
    s.dirty = !!source;
    s.copyOpen = false;
    s.notice = s.error = "";
    draw(s, "[data-program-name]");
  }

  function useProgram(s, source, destination) {
    if (!current(s) || s.busy) return;
    if (destination) {
      s.copyPlayer = destination.playerId;
      s.copyDay = destination.day;
      void request(s, { copy: source });
      return;
    }
    if (s.screen === "board") return startProgram(s, source);
    if (s.screen !== "builder" && !canEdit(s)) return;
    const existing = filledRows(s.editor);
    if (existing.length + source.exercises.length > maxExercises) return;
    s.editor.exercises = [...existing, ...createEditor(source, true).exercises];
    if (s.screen === "builder") s.editor.title ||= source.csvTitle || "";
    else if (!existing.length && source.programId) s.editor.title = source.title;
    s.dirty = true;
    s.copyOpen = false;
    s.notice = "Exercises added. Review the loads before saving.";
    draw(s, `[data-lift-row="${existing.length}"] [data-lift-field="name"]`);
  }

  function choosePlayer(s, id) {
    if (s.playerId === id || !canLeave()) return;
    playerId = id;
    select(s, s.day);
    draw(s, '[data-lift-action="player"][aria-pressed=true]');
  }

  function input(s, field) {
    if (!current(s) || s.busy) return;
    if (field.matches("[data-lift-search]")) {
      s.query = field.value;
      return filterBoard(s, escape);
    }
    if (field.matches("[data-program-name]")) {
      field.setCustomValidity("");
      s.editor.title = field.value;
      s.dirty = true;
      s.host.querySelector("[data-lift-dirty]").hidden = false;
      return;
    }
    if (field.matches("[data-lift-copy-day]")) s.copyDay = field.value;
    const isLink = field.matches("[data-youtube]");
    if ((!field.dataset.liftField && !isLink) || (s.screen !== "builder" && !canEdit(s))) return;
    const row = field.closest("[data-lift-row]");
    if (!row) return;
    const target = s.editor.exercises[Number(row.dataset.liftRow)];
    target[isLink ? "link" : field.dataset.liftField] = field.value;
    s.dirty = true;
    s.notice = "";
    s.copyOpen = false;
    const copy = s.host.querySelector("[data-lift-copy]");
    if (copy) copy.hidden = true;
    s.host.querySelector("[data-lift-dirty]").hidden = false;
    const notice = s.host.querySelector("[role=status]");
    if (notice?.textContent) notice.replaceChildren();
  }

  function mount(host, day, calendar = []) {
    if (!host || !active()) {
      if (state) reset();
      return;
    }
    if (!detail) day = state?.data?.today || liftToday();
    if (!state || weekDates(state.day)[0] !== weekDates(day)[0]) {
      state?.controller.abort();
      state = { day, screen: detail ? "editor" : "board", query: state?.query, filter: state?.filter,
        controller: new AbortController() };
    }
    const s = state;
    s.host = host;
    if (s.data && s.screen === "board" && !s.busy) s.data.players = rosterPlayers(s.data.players, getLiftSquad?.());
    s.teamDays = teamLiftDays(calendar);
    host.onclick = event => click(s, event);
    host.oninput = event => input(s, event.target);
    host.onchange = ({ target }) => {
      if (!current(s) || s.busy) return;
      if (target.matches("[data-lift-filter]")) {
        s.filter = target.value;
        return filterBoard(s, escape);
      }
      if (target.matches("[data-lift-file]") && (s.screen === "builder" || canEdit(s)) && target.files[0]) {
        changeMedia(s, target, "file", target.files[0]);
        return;
      }
      if (target.matches("[data-lift-player]")) {
        choosePlayer(s, target.value);
        target.value = s.playerId;
      }
      if (target.matches("[data-lift-copy-player]")) s.copyPlayer = target.value;
    };
    host.onkeydown = event => {
      if (event.key === "Enter" && event.target.matches("[data-youtube]") && current(s) && !s.busy && (s.screen === "builder" || canEdit(s))) {
        event.preventDefault();
        changeMedia(s, event.target, "attach");
      }
    };
    host.onsubmit = event => event.preventDefault();
    if (s.day !== day && s.data) {
      if (s.screen === "builder") s.screen = "board";
      select(s, day);
    }
    s.day = day;
    if (!s.data && !s.busy && !s.error) void request(s);
    else draw(s);
  }

  const canRefreshBoard = () => state?.screen === "board" && !state.busy && !state.dirty &&
    !state.host.querySelector("dialog[open], :focus");
  return { mount, reset, canLeave, canRefreshBoard, selectPlayer: id => { playerId = id; detail = Boolean(id); } };
}
