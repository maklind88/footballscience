import { escapeHtml, isInactiveIdpProfile } from "./idp-view-helpers.mjs";
import { leadershipSelected } from "./idp-leadership.mjs";
import { createFeedbackDialog, populateFeedbackDialog } from "./idp-feedback-dialog.mjs";

function refresh(runtime, message = "") {
  const current = runtime.store.getState();
  if (!current.leadership || current.ui.selectedPlayerId) return;
  runtime.store.setState({ ui: { message, error: "" } });
  runtime.actions.refreshSelectedPlayer({ background: true }).catch(() => {
    if (!runtime.store.getState().ui.selectedPlayerId) {
      runtime.store.setState({ ui: { error: "Could not refresh Leadership. Please refresh before editing." } });
    }
  });
}

function teamScope({ currentUser, team, teamName }) {
  return JSON.stringify([currentUser?.id || currentUser?.userId, currentUser?.role, team?.id || teamName]);
}

function bindDialog(dialog, trigger, runtime, profile) {
  const scope = teamScope(runtime.context);
  const controller = new AbortController();
  const current = () => {
    const state = runtime.store.getState();
    return dialog.open && scope === teamScope(runtime.context) && !state.ui.selectedPlayerId
      && leadershipSelected(state, runtime.context) && state.dashboardPlayers.some(entry =>
        entry.profile.playerId === profile.playerId && !isInactiveIdpProfile(entry.profile));
  };
  const unsubscribe = runtime.store.subscribe(() => {
    if (!current()) dialog.close();
  });
  dialog.addEventListener("close", () => {
    unsubscribe();
    controller.abort();
    dialog.remove();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  }, { once: true });
  dialog.querySelector("[aria-label=Close]").addEventListener("click", () => dialog.close());
  trigger.ownerDocument.body.append(dialog);
  dialog.showModal();
  return { signal: controller.signal, current };
}

function observeReflections(dialog, cards, session) {
  const doc = dialog.ownerDocument;
  const Observer = doc.defaultView?.IntersectionObserver;
  if (!Observer || !cards.size) return;
  const pending = new Map(cards);
  const observer = new Observer(entries => {
    if (doc.hidden || !session.current()) return;
    const ids = [];
    for (const entry of entries) {
      const target = entry.target;
      if (!entry.isIntersecting || target.parentElement?.hidden || !pending.has(target)) continue;
      if (entry.intersectionRatio < .5 && entry.intersectionRect.height < dialog.clientHeight / 2) continue;
      ids.push(pending.get(target));
      pending.delete(target);
      observer.unobserve(target);
    }
    if (!ids.length) return;
    session.api.markStaffPlayerFeedbackRead(session.playerId, ids).then(() => {
      if (session.current()) session.update();
    }).catch(() => {
      for (const [card, id] of cards) if (ids.includes(id)) pending.set(card, id);
    });
  }, { threshold: [0, .01, .02, .04, .08, .16, .25, .375, .5] });
  function observe() {
    observer.disconnect();
    if (!doc.hidden && session.current()) for (const card of pending.keys()) observer.observe(card);
  }
  doc.addEventListener("visibilitychange", observe, { signal: session.signal });
  session.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  observe();
}

function openThread(trigger, runtime, profile, goal) {
  const dialog = createFeedbackDialog(trigger.ownerDocument, profile);
  dialog.querySelector("h2").textContent = "Leadership reflection";
  const { current, signal } = bindDialog(dialog, trigger, runtime, profile);
  const { playerId } = profile;
  const status = dialog.querySelector("[role=status]");
  const retry = dialog.querySelector("[data-player-feedback-retry]");
  const session = { api: runtime.api, playerId, signal, current, update: () => refresh(runtime) };
  async function load() {
    status.textContent = "Loading reflection…";
    retry.hidden = true;
    try {
      const data = await runtime.api.loadStaffPlayerFeedback(playerId, signal);
      if (!current()) return;
      const latest = goal.latestReflection.id;
      const entries = data.feedback.filter(item => item.leadership === true
        && item.context?.kind === "goal" && item.context.goalId === goal.id)
        .sort((a, b) => Number(b.id === latest) - Number(a.id === latest));
      const cards = populateFeedbackDialog(dialog, { profile, goals: [goal] }, entries, session, true);
      const composer = dialog.querySelector(".idp-thread-composer");
      if (composer && entries[0].id === latest && !goal.latestReflection.hasCoachReply) composer.open = true;
      observeReflections(dialog, cards, session);
    } catch {
      if (!current()) return;
      status.textContent = "Could not load the reflection.";
      retry.hidden = false;
    }
  }
  retry.addEventListener("click", load);
  void load();
}

function openEditor(trigger, runtime, profile, goal) {
  const dialog = trigger.ownerDocument.createElement("dialog");
  const published = goal?.shared === true;
  dialog.className = "idp-form-dialog idp-goal-dialog idp-leader-editor";
  dialog.setAttribute("aria-labelledby", "idp-leader-heading");
  dialog.innerHTML = `<header class="idp-form-dialog-header"><div>
    <h2 id="idp-leader-heading">${goal ? "Edit leadership focus" : "Assign leadership focus"}</h2>
    <p>${escapeHtml(profile.playerName)}</p></div>
    <button type="button" class="idp-dialog-close" aria-label="Close">×</button></header>
    <form class="idp-action-form">
      <div class="idp-form-dialog-body idp-goal-dialog-body">
        <label class="idp-goal-title-field"><span>Leadership focus</span>
          <input name="title" maxlength="180" placeholder="Recognize a teammate’s effort" required autofocus value="${escapeHtml(goal?.title)}"></label>
        <label><span>Action for the player</span>
          <textarea name="description" rows="3" maxlength="1200" required placeholder="When a teammate sprints back to defend, call out their name and acknowledge the run.">${escapeHtml(goal?.description)}</textarea></label>
        <label><span>Reflection question</span>
          <textarea name="reflectionPrompt" rows="2" maxlength="400" required placeholder="Who did you encourage, and how did they respond?">${escapeHtml(goal?.reflectionPrompt)}</textarea></label>
      </div>
      <footer class="idp-form-dialog-footer">
        <p class="idp-form-dialog-error" role="alert" hidden></p>
        <div class="idp-form-dialog-actions">
          ${published ? "" : '<button type="submit" value="draft" class="idp-secondary-action">Save draft</button>'}
          <button type="submit" value="share">${published ? "Update shared focus" : "Share with player"}</button>
        </div>
      </footer>
    </form>`;
  const { current } = bindDialog(dialog, trigger, runtime, profile);
  const form = dialog.querySelector("form");
  const error = form.querySelector("[role=alert]");
  let saving = false;
  dialog.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!current() || saving || !event.submitter) return;
    const share = event.submitter.value === "share";
    const fields = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
    if (!fields.title || !fields.description || !fields.reflectionPrompt) {
      error.textContent = "Enter a focus, action and reflection question.";
      error.hidden = false;
      return;
    }
    saving = true;
    error.hidden = true;
    const buttons = dialog.querySelectorAll("button, input, textarea");
    buttons.forEach(el => el.disabled = true);
    try {
      const saved = await runtime.api.saveLeadershipGoal({
        playerId: profile.playerId, ...fields, share,
        ...(goal ? { id: goal.id, rowVersion: goal.rowVersion, publishedRevision: goal.publishedRevision } : {}),
      });
      if (!current()) return;
      if (saved.ok !== true || !saved.goal?.id || (goal && saved.goal.id !== goal.id)
          || saved.shared !== share) throw new Error("Unconfirmed save");
      dialog.close();
      refresh(runtime, share ? "Leadership focus shared." : "Leadership draft saved.");
    } catch (cause) {
      if (!current()) return;
      error.hidden = false;
      const rejected = cause.status >= 400 && cause.status < 500;
      error.textContent = rejected ? cause.message : "Could not confirm the save. Close and refresh Leadership before trying again.";
      buttons.forEach(el => el.disabled = !rejected && el.type === "submit");
    } finally {
      saving = false;
    }
  });
}

export function handleLeadershipClick(event, runtime) {
  const trigger = event?.target?.closest?.("[data-idp-overview-mode], [data-idp-leadership-action]");
  if (!runtime || !trigger) return false;
  const state = runtime.store.getState();
  if (!state.leadership || state.ui.selectedPlayerId) return true;
  const { idpOverviewMode: mode, idpLeadershipAction: action } = trigger.dataset;
  if (mode === "leadership" || mode === "plans") {
    runtime.store.setState({ ui: { overviewMode: mode, searchQuery: "", openFilterMenu: "", message: "" } });
    runtime.context.ui.idpWorkspace?.querySelector(`[data-idp-overview-mode="${mode}"]`)?.focus({ preventScroll: true });
    if (mode === "leadership") refresh(runtime);
    return true;
  }
  if (!leadershipSelected(state, runtime.context)) return true;
  if (action === "refresh") { refresh(runtime); return true; }
  const row = trigger.closest("[data-idp-leader-player]");
  if (!row) return true;
  const entry = state.dashboardPlayers.find(item => item.profile.playerId === row.dataset.idpLeaderPlayer);
  if (!entry || isInactiveIdpProfile(entry.profile)) return true;
  const id = row.dataset.idpLeaderGoal;
  const goal = entry.leadershipGoals?.find(item => item.id === id);
  if (id && !goal) return true;
  if (action === "edit") openEditor(trigger, runtime, entry.profile, goal);
  if (action === "thread" && goal?.latestReflection?.id) openThread(trigger, runtime, entry.profile, goal);
  return true;
}
