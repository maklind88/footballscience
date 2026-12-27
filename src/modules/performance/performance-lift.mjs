import { dateLabel, isValidDate, shiftDate, weekDates } from "./performance-overview.mjs";
import { canEdit, createEditor, liftPayload, maxExercises, newExercise, requestLift } from "./performance-lift-data.mjs";
import { teamLiftDays } from "./performance-lift-schedule.mjs";
import { renderLift } from "./performance-lift-renderer.mjs";
import { editMedia, previewMedia, uploadFiles } from "./performance-lift-media.mjs";

// Squad supplies display order and photos. Only the Lift response determines membership.
function rosterPlayers(players, squad) {
  if (!Array.isArray(squad)) return players;
  const profiles = new Map(squad.map(({ id, photoUrl }, order) => [id, { order, photoUrl }]));
  const rank = player => profiles.get(player.id)?.order ?? squad.length;
  return players.map(({ id, name }) => {
    const profile = profiles.get(id);
    return { id, name, portrait: profile && { id, name, photoUrl: profile.photoUrl } };
  }).sort((left, right) => rank(left) - rank(right));
}

export function createLift({ getToken, escape, active, getLiftSquad, openDate }) {
  let state;
  let playerId = "";
  const current = s => s === state && active() && s.host.isConnected;

  function reset() {
    state?.host.querySelector("dialog")?.close();
    state?.controller.abort();
    state = null;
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
      Object.assign(s, { data: null, saved: null, editor: null, player: null, dirty: false });
      s.error = "Lift access is unavailable. Check your sign-in and team permissions.";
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
      if (action === "draft" || action === "publish") await uploadFiles(s, token);
      if (!current(s)) return;
      const body = action ? liftPayload(s, action) : undefined;
      const data = await requestLift(week, token, s.controller.signal, body);
      if (!current(s)) return;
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
      }
      s.data = { ...data, players: rosterPlayers(data.players, getLiftSquad?.()) };
      // During the first read the date picker may move within this week.
      select(s, copy ? day : s.day, copy);
      if (action) s.notice = {
        draft: "Draft saved. Only staff can see this session.",
        publish: `Published to FS Player for ${s.player.name}.`,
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
    if (action === "preview") {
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
    } else if (action === "withdraw" && s.saved?.status === "published" && s.day >= s.data.today) {
      if (window.confirm(`Withdraw the ${dateLabel(s.day)} session from FS Player for ${s.player.name}?`)) {
        void request(s, { action });
      }
    } else if (canEdit(s)) {
      if (action === "file") {
        control.closest("fieldset").querySelector("[data-lift-file]").click();
      } else if (["youtube", "cancel-link", "attach", "detach"].includes(action)) {
        changeMedia(s, control, action);
      } else if (action === "draft" || action === "publish") {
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

  function choosePlayer(s, id) {
    if (s.playerId === id || !canLeave()) return;
    playerId = id;
    select(s, s.day);
    draw(s, '[data-lift-action="player"][aria-pressed=true]');
  }

  function input(s, field) {
    if (!current(s) || s.busy) return;
    if (field.matches("[data-lift-copy-day]")) s.copyDay = field.value;
    const isLink = field.matches("[data-youtube]");
    if ((!field.dataset.liftField && !isLink) || !canEdit(s)) return;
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
    if (!state || weekDates(state.day)[0] !== weekDates(day)[0]) {
      state?.controller.abort();
      state = { day, controller: new AbortController() };
    }
    const s = state;
    s.host = host;
    s.teamDays = teamLiftDays(calendar);
    host.onclick = event => click(s, event);
    host.oninput = event => input(s, event.target);
    host.onchange = ({ target }) => {
      if (!current(s) || s.busy) return;
      if (target.matches("[data-lift-file]") && canEdit(s) && target.files[0]) {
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
      if (event.key === "Enter" && event.target.matches("[data-youtube]") && current(s) && !s.busy && canEdit(s)) {
        event.preventDefault();
        changeMedia(s, event.target, "attach");
      }
    };
    host.onsubmit = event => event.preventDefault();
    if (s.day !== day && s.data) select(s, day);
    s.day = day;
    if (!s.data && !s.busy && !s.error) void request(s);
    else draw(s);
  }

  return { mount, reset, canLeave, selectPlayer: id => { playerId = id; } };
}
