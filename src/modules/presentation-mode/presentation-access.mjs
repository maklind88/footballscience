import { createPresentationAccessClient } from "./presentation-access-client.mjs";
import { openPresentationAccessDialog } from "./presentation-access-dialog.mjs";
import { normalizeDeck } from "./presentation-deck-normalization.mjs";

function prompt(doc, text, pending = false) {
  const dialog = doc.createElement("dialog");
  dialog.className = "dashboard-meeting-loading";
  dialog.setAttribute("aria-label", "Presentation");
  const message = doc.createElement("span");
  message.setAttribute("role", pending ? "status" : "alert");
  message.textContent = text;
  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = pending ? "Cancel" : "Close";
  button.onclick = () => dialog.close();
  dialog.addEventListener("keydown", event => event.stopPropagation());
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.append(message, button);
  doc.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export function createPresentationAccess(editor) {
  const { win, documentRef, state, view, storageKey, dependencies } = editor;
  const services = dependencies.accessServices;
  if (!services) return null;
  const client = createPresentationAccessClient({ services, win, storageKey });
  let active = null;
  let opening = null;
  let closeDialog;

  function reset() {
    opening?.abort();
    opening = null;
    active?.controller.abort();
    active = null;
    closeDialog?.();
    closeDialog = null;
  }

  function current(session) {
    return session && active === session && client.scope() === session.scope &&
      session.dateValue === state.dateValue && session.meetingType === state.meetingType;
  }

  function matching(session, access) {
    if (session.mode === "open") return !access;
    return session.mode === access?.mode && session.version === access.version && session.userId === access.userId;
  }

  function stop(session) {
    if (active !== session) return;
    editor.text.textEditing.preserveDrafts();
    editor.navigation.close();
    if (session.scope === client.scope()) prompt(documentRef, "Access changed or could not be verified. Reopen this meeting.");
  }

  function canRender() {
    if (!active || active.saving) return false;
    if (current(active) && (active.mode === "viewer" || matching(active, editor.decks.getDeckForDate().access))) return true;
    stop(active);
    return false;
  }

  // Replace a former writer's cached copy with the server's access marker.
  // Closing or entering view-only mode never waits on this background sync.
  function refreshRestrictedCache({ mode, revision }) {
    if ((mode === "viewer" || mode === "blocked") && !services.pending() && client.revision() < revision) {
      client.refresh(revision).catch(() => {}); // Regular sync retries without discarding pending edits.
    }
  }

  async function recheck(session) {
    if (!current(session)) return stop(session);
    if (session.checking || session.saving) return;
    session.checking = true;
    const previous = session.version;
    try {
      const data = await client.check(session, session.controller.signal);
      if (session.saving || previous !== session.version) return;
      if (!current(session)) return stop(session);
      if (data.mode !== session.mode || data.version !== previous || Boolean(data.readOnly) !== session.readOnly) {
        stop(session);
        refreshRestrictedCache(data);
      }
    } catch {
      if (!session.saving && (!current(session) || session.mode !== "open" || !client.canManage())) stop(session);
    } finally {
      session.checking = false;
    }
  }

  function observe(session) {
    const { signal } = session.controller;
    const check = () => recheck(session);
    win.addEventListener("focus", check, { signal });
    documentRef.addEventListener("visibilitychange", () => {
      if (!documentRef.hidden) check();
    }, { signal });
    win.addEventListener("pagehide", () => editor.navigation.close(), { signal });
    const timer = win.setInterval(check, 30000);
    signal.addEventListener("abort", () => win.clearInterval(timer), { once: true });
  }

  async function authorize(target, ready) {
    if (state.isOpen) editor.navigation.close();
    reset();
    const controller = new AbortController();
    opening = controller;
    const { signal } = controller;
    const scope = client.scope();
    const dialog = prompt(documentRef, "Opening presentation…", true);
    const dismiss = () => dialog.close();
    signal.addEventListener("abort", dismiss, { once: true });
    dialog.addEventListener("close", () => {
      if (opening === controller) controller.abort();
    }, { once: true });
    let session;
    try {
      const access = await client.check(target, signal);
      const { mode, userId, version, revision } = access;
      refreshRestrictedCache(access);
      if (mode === "blocked") throw new Error("This presentation is private. Contact the meeting owner for access.");
      session = { ...target, scope, controller, mode, userId, version, readOnly: Boolean(access.readOnly) };
      if (mode === "viewer") {
        session.deck = normalizeDeck(access.deck, target.dateValue, target.meetingType);
      } else {
        const read = () => editor.decks.getDeckForDate(target.dateValue, target.meetingType).access;
        if (!matching(session, read()) || (!services.pending() && client.revision() < revision)) await client.refresh(revision);
        if (!matching(session, read())) throw new Error("Meeting access changed. Reload before opening it.");
      }
    } catch (error) {
      if (dialog.open) {
        dismiss();
        if (!signal.aborted && scope === client.scope()) prompt(documentRef, error.message);
      }
      return;
    }
    if (signal.aborted || !dialog.open || scope !== client.scope()) return dismiss();
    opening = null;
    dismiss();
    active = session;
    observe(session);
    ready();
  }

  function canManage() {
    return current(active) && (active.mode === "open" || active.mode === "owner") && client.canManage();
  }

  function manage() {
    const session = active;
    if (!canManage() || state.presenting || closeDialog) return;
    editor.text.textEditing.leave();
    const controller = new AbortController();
    const request = async change => {
      if (!current(session)) throw new Error("Reopen the meeting.");
      if (editor.text.textEditing.hasPendingChanges()) throw new Error("Resolve your pending text edit first.");
      session.saving = Boolean(change);
      try {
        const result = await client.settings(session, controller.signal, change);
        if (!current(session)) throw new Error("Reopen the meeting.");
        if (change) {
          const access = await client.check(session, controller.signal);
          await client.refresh(result.revision);
          if (!current(session) || access.mode !== (result.restricted ? "owner" : "open")
            || !matching(access, editor.decks.getDeckForDate().access)) {
            throw new Error("Access changed. Reopen this meeting to confirm.");
          }
          session.mode = access.mode;
          session.version = access.version;
        }
        return result;
      } finally {
        session.saving = false;
        if (change && current(session)) editor.stage.render();
      }
    };
    closeDialog = openPresentationAccessDialog({
      documentRef, dateLabel: view.renderedModel.dateLabel, meetingLabel: view.renderedModel.meetingLabel,
      load: () => request(), save: request, onClose() {
        controller.abort();
        closeDialog = null;
        view.root?.querySelector("[data-presentation-slide-actions-menu] > summary")?.focus();
      },
    });
  }

  function viewerDeck(date, type) {
    return active?.mode === "viewer" && current(active) && active.dateValue === date && active.meetingType === type
      ? active.deck : null;
  }
  return { authorize, reset, canRender, manage, viewerDeck,
    viewing: () => active?.mode === "viewer" || active?.readOnly === true,
    canManage };
}
