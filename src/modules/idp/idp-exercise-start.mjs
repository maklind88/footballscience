import { activeProfileFocuses } from "./domain/idp-focus-selection.mjs";
import { canEdit, getRoot, getDraftDetailForCurrentPlayer } from "./idp-board-session.mjs";
import { escapeHtml as esc, isInactiveIdpProfile } from "./idp-view-helpers.mjs";

function choice(key, title, text, icon) {
  return `<button type="button" class="idp-start-choice" data-start="${key}" aria-label="${title}">
    <svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>
    <span><strong>${title}</strong><small>${esc(text)}</small></span>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
  </button>`;
}

function startOptions(focus, draft) {
  const hint = focus ? `Start with ${focus.title} or choose a technical skill.`
    : "Choose a Game Model skill and preview a practice.";
  return `<div class="idp-form-dialog-body">
    ${draft ? `<p class="idp-start-warning">Starting a new exercise replaces the unsaved draft “${esc(draft.title)}”.</p>` : ""}
    ${choice("suggest", "Suggest an exercise", hint,
      '<circle cx="11" cy="13" r="9"/><circle cx="11" cy="13" r="5"/><path d="m11 13 8-8m-3 3V5l4-4v3h3l-4 4z"/>')}
    ${choice("blank", "Start from scratch", "Draw your own exercise on a blank pitch.",
      '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M12 4v16M2 9h3v6H2m20-6h-3v6h3"/><circle cx="12" cy="12" r="3"/>')}
    <p role="alert" hidden></p>
  </div>`;
}

// The modal lives outside the repainted workspace so a training refresh never
// resets the selection. Recheck player, permissions and focus before handing off.
export function chooseExerciseStart(runtime, trigger, start) {
  const { playerDetail, ui } = runtime.store.getState();
  const { profile } = playerDetail || {};
  const doc = trigger.ownerDocument;
  const actorId = runtime.context.currentUser?.id;
  const teamId = runtime.context.team?.id;
  function current() {
    const state = runtime.store.getState();
    return profile?.playerId && canEdit(runtime) && !runtime.idpPlayerBoardSaving
      && actorId === runtime.context.currentUser?.id && teamId === runtime.context.team?.id
      && state.ui.profileView === "player-board" && state.ui.selectedPlayerId === profile.playerId
      && state.playerDetail?.profile?.playerId === profile.playerId && !state.playerDetail.pending
      && !isInactiveIdpProfile(state.playerDetail.profile);
  }
  if (!current() || doc.querySelector(".idp-new-exercise[open]")) return;

  const focuses = activeProfileFocuses(playerDetail);
  const preferred = focuses.find(f => f.id === ui.linkedFocusId) || focuses[0];
  const draft = getDraftDetailForCurrentPlayer(runtime, playerDetail)?.interventions?.find(item => item.id === "draft-idp-player-board");
  const dialog = doc.createElement("dialog");
  dialog.className = "idp-form-dialog idp-new-exercise";
  dialog.setAttribute("aria-labelledby", "idp-start-title");
  dialog.innerHTML = `<header class="idp-form-dialog-header">
    <div><h2 id="idp-start-title" tabindex="-1" autofocus>New exercise</h2>
    <p>${esc([profile.playerName, profile.role || profile.position].filter(Boolean).join(" · "))}</p></div>
    <button type="button" class="idp-dialog-close" aria-label="Cancel">×</button>
  </header><div class="idp-start-content"></div>`;
  const heading = dialog.querySelector("h2");
  const content = dialog.querySelector(".idp-start-content");
  function showOptions() {
    heading.textContent = "New exercise";
    dialog.classList.remove("is-suggesting");
    content.innerHTML = startOptions(preferred, draft);
    if (dialog.open) content.querySelector("button").focus();
  }

  function accept(suggestion) {
    if (!dialog.open || !current()) return dialog.close();
    if (suggestion?.focusId && !activeProfileFocuses(runtime.store.getState().playerDetail)
      .some(f => f.id === suggestion.focusId && f.rowVersion === focuses.find(old => old.id === f.id)?.rowVersion)) {
      content.innerHTML = '<p class="idp-form-dialog-body" role="alert">This focus has changed. Close and reopen New exercise.</p>';
      return;
    }
    dialog.close();
    start(suggestion);
  }

  async function suggest(button) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      const { showSuggestions } = await import("./idp-exercise-suggestions.mjs");
      if (!dialog.open || !current()) return dialog.close();
      heading.textContent = "Exercise suggestions";
      dialog.classList.add("is-suggesting");
      showSuggestions(content, { profile, focuses, preferred, catalog: runtime.context.getGameModelCatalog?.(), accept, back: showOptions });
    } catch {
      if (!dialog.open) return;
      showOptions();
      const alert = content.querySelector('[role="alert"]');
      alert.textContent = "Suggestions could not load. Try again or start from scratch.";
      alert.hidden = false;
    }
  }

  dialog.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (event.target === dialog || button?.matches(".idp-dialog-close")) dialog.close();
    else if (button?.dataset.start === "blank") accept();
    else if (button?.dataset.start === "suggest") void suggest(button);
  });
  const unsubscribe = runtime.store.subscribe(() => {
    if (dialog.open && !current()) dialog.close();
  });
  dialog.addEventListener("close", () => {
    unsubscribe();
    dialog.remove();
    if (!runtime.store.getState().ui.idpPlayerBoardOpen) {
      getRoot(runtime)?.querySelector("[data-idp-board-new]")?.focus({ preventScroll: true });
    }
  }, { once: true });
  showOptions();
  doc.body.append(dialog);
  dialog.showModal();
}
