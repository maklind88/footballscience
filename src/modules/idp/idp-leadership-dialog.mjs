import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { isInactiveIdpProfile } from "./idp-view-helpers.mjs";
import { leadershipRows, leadershipSelected, playerChallenges, waitingReplies } from "./idp-leadership.mjs";
import { examples, renderPanel } from "./idp-leadership-panel.mjs";
import { mountConversation } from "./idp-leadership-thread.mjs";

// Only retain unsent work in memory, scoped to this staff member, team, player and challenge.
const boards = new WeakMap();
function teamScope({ currentUser, team, teamName, win }) {
  return JSON.stringify([currentUser?.id || currentUser?.userId, currentUser?.role, team?.id || teamName,
    win?.footballScienceCentralState?.getReadScope?.()]);
}

function boardFor(runtime) {
  const scope = teamScope(runtime.context);
  let board = boards.get(runtime);
  if (board?.scope !== scope) {
    board?.session?.controller.abort();
    board = { scope, drafts: new Map(), threads: new Map(), seen: new Set() };
    boards.set(runtime, board);
  }
  return board;
}

function authorized(runtime, board) {
  const state = runtime.store.getState();
  return boards.get(runtime) === board && board.scope === teamScope(runtime.context)
    && !state.ui.selectedPlayerId && leadershipSelected(state, runtime.context);
}

function denied(runtime, cause) {
  if (![401, 403].includes(cause?.status)) return false;
  runtime.store.setState({ leadership: null, ui: {
    leaderPlayer: "", leaderGoal: "", message: "", error: "Leadership access is no longer available.",
  } });
  return true;
}

async function refresh(runtime, board, { message = "", id = "", playerId = "" } = {}) {
  if (!authorized(runtime, board)) return;
  const initial = board.session;
  const active = () => !playerId || runtime.store.getState().ui.leaderPlayer === playerId;
  try {
    let refreshed = await runtime.actions.refreshSelectedPlayer({ background: true });
    // A background read is discarded if the search, open player or dashboard changed while it ran.
    if (!refreshed && authorized(runtime, board)) refreshed = await runtime.actions.refreshSelectedPlayer({ background: true });
    if (!authorized(runtime, board)) return;
    if (!refreshed) throw new Error("Refresh superseded");
    board.uncertain = "";
    if (!active()) return;
    const ui = { message, error: "" };
    if (message) Object.assign(ui, { leaderNeeds: false, leaderGoal: id });
    runtime.store.setState({ ui });
    if (initial && board.session === initial) {
      const editing = !!initial.panel.querySelector(".idp-leader-editor") && board.drafts.has(initial.key);
      syncLeadershipBoard(runtime, runtime.context.ui.idpWorkspace, true, editing);
    }
  } catch (cause) {
    if (!authorized(runtime, board) || !active() || denied(runtime, cause)) return;
    runtime.store.setState({ ui: { message, error: "Could not refresh Leadership. Refresh before editing." } });
  }
}

function ask(session, title, message, confirmLabel) {
  return confirmPlatformAction({ win: session.panel.ownerDocument.defaultView, signal: session.signal,
    eyebrow: "Leadership", title, message, confirmLabel });
}

function version(goal) {
  return goal ? { id: goal.id, rowVersion: goal.rowVersion, publishedRevision: goal.publishedRevision } : {};
}

function bindEditor(session, changed) {
  const { panel, goal, profile, key, board, api } = session;
  const form = panel.querySelector("form");
  const fields = [...form.querySelectorAll("input, textarea")];
  const buttons = form.querySelectorAll("[type=submit]");
  const template = form.querySelector("[data-leader-template]");
  const cancel = form.querySelector("[data-leader-cancel]");
  const values = () => Object.fromEntries(fields.map(field => [field.name, field.value]));
  const check = () => {
    const invalid = changed || fields.some(field => !field.value.trim());
    buttons.forEach(btn => btn.disabled = invalid);
    if (cancel) cancel.hidden = !goal?.shared && !board.drafts.has(key);
  };
  function remember() {
    if (!session.current() || changed) return;
    board.drafts.set(key, { fields: values(), version: version(goal) });
    if (cancel) cancel.textContent = "Discard edits";
    session.error("");
    check();
  }
  check();
  if (changed) fields.forEach(field => field.readOnly = true);
  template.disabled = changed;
  form.addEventListener("input", event => {
    if (fields.includes(event.target)) remember();
  });
  template.addEventListener("change", async () => {
    const example = examples[template.value];
    template.value = "";
    if (!example || !session.current() || changed) return;
    if (fields.some(field => field.value.trim()) &&
      !await ask(session, "Use this template?", "Your current edits will be replaced by the example.", "Use template")) return;
    if (!session.current()) return;
    fields.forEach((field, index) => field.value = example[index]);
    remember();
    fields[0].focus({ preventScroll: true });
  });
  cancel?.addEventListener("click", async () => {
    if (board.drafts.has(key) &&
      !await ask(session, "Discard edits?", "Your unsaved changes to this challenge will be lost.", "Discard")) return;
    if (!session.current()) return;
    board.drafts.delete(key);
    session.remount();
    panel.querySelector("[data-leader-edit], input")?.focus({ preventScroll: true });
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!session.current() || changed || !event.submitter || event.submitter.disabled) return;
    const share = event.submitter.value === "share";
    const input = Object.fromEntries(fields.map(field => [field.name, field.value.trim()]));
    if (Object.values(input).some(value => !value)) return;
    void session.submit(async () => {
      const saved = await api.saveLeadershipGoal({ playerId: profile.playerId, ...input, share, ...version(goal) });
      if (saved.ok !== true || !saved.goal?.id || (goal && saved.goal.id !== goal.id)
          || saved.shared !== share) throw new Error("Unconfirmed save");
      board.drafts.delete(key);
      return { id: saved.goal.id, message: share ? "Challenge shared." : "Draft saved." };
    });
  });
}

async function finish(session) {
  const { api, goal, profile } = session;
  if (!goal?.shared || goal.completed || waitingReplies(goal)) return;
  if (!await ask(session, "Finish challenge?", `“${goal.title}” will move to ${profile.playerName}’s history. The conversation will be read-only.`, "Finish challenge")) return;
  if (!session.current()) return;
  await session.submit(async () => {
    const saved = await api.saveLeadershipGoal({ operation: "finish", playerId: profile.playerId, ...version(goal) });
    if (saved.ok !== true || saved.goal?.id !== goal.id || saved.completed !== true) throw new Error("Unconfirmed finish");
    return { message: "Challenge finished. You can find it in history." };
  });
}

async function submit(session, save, reply) {
  const { board, panel, profile, runtime } = session;
  if (!session.current() || board.saving || board.uncertain === session.key) return;
  const controls = [...panel.querySelectorAll("button:enabled, input:enabled, textarea:enabled, select:enabled")];
  controls.forEach(control => control.disabled = true);
  board.saving = true;
  panel.setAttribute("aria-busy", "true");
  session.error("");
  try {
    const result = await save();
    if (!authorized(runtime, board)) return;
    if (!reply) board.uncertain = session.key;
    await refresh(runtime, board, { ...result, playerId: profile.playerId });
  } catch (error) {
    if (!session.current() || session.denied(error)) return;
    if (error.status >= 400 && error.status < 500) session.error(error.message);
    else if (reply) session.error("Could not confirm your reply. Try again.");
    else {
      board.uncertain = session.key;
      session.error("Could not confirm this change. Refresh Leadership before trying again.");
    }
  } finally {
    board.saving = false;
    panel.removeAttribute("aria-busy");
    if (session.current()) controls.forEach(control => {
      control.disabled = board.uncertain === session.key && control.type === "submit";
    });
  }
}

function mount(session, editing) {
  const { board, panel, key, goal, runtime } = session;
  const draft = board.drafts.get(key);
  const changed = !!draft && JSON.stringify(draft.version) !== JSON.stringify(version(goal));
  panel.innerHTML = renderPanel({ ...session, editing, draft, changed });
  const selector = panel.querySelector("[data-leader-choose]");
  selector?.addEventListener("change", () => {
    if (!session.current() || board.saving) return;
    const leaderGoal = selector.value;
    if (leaderGoal && !session.goals.some(item => item.id === leaderGoal)) return;
    runtime.store.setState({ ui: { leaderGoal, message: "", error: "" } });
    runtime.context.ui.idpWorkspace.querySelector("[data-leader-choose]")?.focus({ preventScroll: true });
  });
  panel.querySelector("[data-leader-edit]")?.addEventListener("click", () => {
    if (!session.current()) return;
    session.remount(true);
    panel.querySelector("input")?.focus({ preventScroll: true });
  });
  panel.querySelector("[data-leader-finish]")?.addEventListener("click", () => void finish(session));
  if (panel.querySelector(".idp-leader-editor")) bindEditor(session, changed);
  else void mountConversation(session);
  if (board.uncertain === key) {
    panel.querySelectorAll("[type=submit], [data-leader-finish]").forEach(button => button.disabled = true);
    session.error("Refresh Leadership to confirm your last change.");
  }
}

export function syncLeadershipBoard(runtime, root, force = false, editing = false) {
  const state = runtime.store.getState();
  const previous = boards.get(runtime);
  if (!state.leadership) {
    previous?.session?.controller.abort();
    boards.delete(runtime);
    return;
  }
  const board = boardFor(runtime);
  const panel = root?.querySelector?.(".idp-leader-panel");
  const row = panel?.closest("[data-idp-leader-player]");
  const entry = row && state.dashboardPlayers.find(item => item.profile.playerId === row.dataset.idpLeaderPlayer);
  const goals = entry ? playerChallenges(entry) : [];
  const goal = goals.find(item => item.id === row?.dataset.idpLeaderGoal);
  const signature = JSON.stringify([entry?.profile?.playerName, goals, goal?.id]);
  if (!force && panel && board.session?.panel === panel && board.session.signature === signature) return;
  const wasEditing = !force && board.session?.profile.playerId === entry?.profile.playerId
    && board.session?.goal?.id === goal?.id && board.session?.panel.querySelector(".idp-leader-editor");
  board.session?.controller.abort();
  board.session = null;
  if (!entry || !authorized(runtime, board) || isInactiveIdpProfile(entry.profile)
    || (row.dataset.idpLeaderGoal && !goal)) return;
  const controller = new AbortController();
  const { signal } = controller;
  const key = JSON.stringify([entry.profile.playerId, goal?.id || ""]);
  const session = {
    runtime, api: runtime.api, board, key, signal, controller, panel, profile: entry.profile, goal, goals, signature,
    current: () => !signal.aborted && panel.isConnected && authorized(runtime, board),
    denied: cause => denied(runtime, cause),
    remount: edit => syncLeadershipBoard(runtime, root, true, edit),
    submit: (save, reply = false) => submit(session, save, reply),
    error: text => {
      const alert = panel.querySelector(".idp-leader-inner > [role=alert]");
      alert.hidden = !text;
      alert.textContent = text;
    },
  };
  board.session = session;
  mount(session, editing || (!!wasEditing && board.drafts.has(key)));
}

export function handleLeadershipClick(event, runtime) {
  const trigger = event?.target?.closest?.("[data-idp-overview-mode], [data-idp-leadership-action]");
  if (!runtime || !trigger) return false;
  const state = runtime.store.getState();
  const root = runtime.context.ui.idpWorkspace;
  if (!state.leadership || state.ui.selectedPlayerId || !root?.contains(trigger)) return true;
  const board = boardFor(runtime);
  if (board.saving) return true;
  const { idpOverviewMode: mode, idpLeadershipAction: action } = trigger.dataset;
  const select = ui => runtime.store.setState({ ui: { message: "", error: "", ...ui } });
  if (mode === "leadership" || mode === "plans") {
    select({ overviewMode: mode, searchQuery: "", openFilterMenu: "", leaderPlayer: "", leaderGoal: "", leaderNeeds: false });
    root.querySelector(`[data-idp-overview-mode="${mode}"]`)?.focus({ preventScroll: true });
    if (mode === "leadership") void refresh(runtime, board);
    return true;
  }
  if (!authorized(runtime, board)) return true;
  if (action === "refresh") { void refresh(runtime, board); return true; }
  if (action === "needs" || action === "all") {
    const pending = leadershipRows(state).filter(player => player.pending);
    const needs = action === "needs" && pending.length > 0;
    const player = pending.find(item => item.profile.playerId === state.ui.leaderPlayer) || pending[0];
    const previous = board.session;
    if (needs) board.threads.delete(JSON.stringify([player.profile.playerId, player.active.id]));
    select({ leaderNeeds: needs, searchQuery: "", ...(needs ? { leaderPlayer: player.profile.playerId, leaderGoal: player.active.id } : {}) });
    if (needs && previous && board.session === previous) previous.remount();
    root.querySelector('.idp-leader-filters [aria-pressed="true"]')?.focus({ preventScroll: true });
    return true;
  }
  const row = trigger.closest("[data-idp-leader-player]");
  if (!row || action !== "toggle") return true;
  const playerId = row.dataset.idpLeaderPlayer;
  const entry = state.dashboardPlayers.find(item => item.profile.playerId === playerId);
  if (!entry || isInactiveIdpProfile(entry.profile)) return true;
  const open = state.ui.leaderPlayer !== playerId;
  if (open && row.dataset.idpLeaderGoal) board.threads.delete(JSON.stringify([playerId, row.dataset.idpLeaderGoal]));
  select({ leaderPlayer: open ? playerId : "", leaderGoal: open ? row.dataset.idpLeaderGoal : "" });
  const target = [...root.querySelectorAll("[data-idp-leader-player]")].find(item => item.dataset.idpLeaderPlayer === playerId);
  target?.querySelector("button")?.focus({ preventScroll: true });
  if (open) target?.scrollIntoView({ block: "nearest" });
  return true;
}
