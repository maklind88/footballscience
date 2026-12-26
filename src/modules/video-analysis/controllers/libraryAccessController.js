import { canManageLibrary, renderAccessConfirmation, renderLibraryAccess, renderMembers } from "../components/LibraryAccess.js";
import { createVideoRequest } from "../repositories/videoRequest.js";

const url = "/api/admin-users?action=fs-player-library";

export function openLibraryAccess(run, trigger, active, onChanged) {
  const { context } = run;
  if (!canManageLibrary(context) || !active()) return;
  const actorId = context.currentUser.id;
  const request = createVideoRequest("Library access", context.getAuthToken);
  const doc = trigger.ownerDocument;
  const dialog = doc.createElement("dialog");
  dialog.className = "fs-library-access";
  dialog.setAttribute("aria-labelledby", "fs-access-title");
  dialog.innerHTML = renderLibraryAccess(context.teamName);
  const find = selector => dialog.querySelector(selector);
  const directory = find("[data-directory]");
  const members = find("[data-members]");
  const confirm = find("[data-confirmation]");
  const search = find("input");
  const status = find('[role="status"]');
  const retry = find("[data-retry]");
  const close = find("[data-close]");
  let staff = [], saving = false, touched = false;
  const current = () => dialog.open && active() && canManageLibrary(run.context) && run.context.currentUser.id === actorId;

  function message(text) {
    status.textContent = text;
    status.hidden = !text;
  }

  function list(focusId) {
    confirm.hidden = true;
    confirm.replaceChildren();
    directory.hidden = false;
    members.innerHTML = renderMembers(staff, search.value);
    if (focusId) {
      const button = [...members.querySelectorAll("[data-change]")].find(item => item.dataset.change === focusId);
      (button || search).focus();
    }
  }

  function failed(error) {
    directory.hidden = confirm.hidden = true;
    retry.hidden = false;
    message(error.message || "Could not verify staff access.");
    retry.focus();
  }

  async function load() {
    retry.hidden = true;
    directory.hidden = true;
    message("Loading staff...");
    try {
      const result = await request(url, { method: "GET", cache: "no-store" });
      if (!dialog.open) return;
      if (!current() || result.actorId !== actorId || !Array.isArray(result.staff)) {
        throw new Error("Check your account and reopen library access.");
      }
      staff = result.staff;
      list();
      search.focus();
      message("");
    } catch (error) {
      if (dialog.open) failed(error);
    }
  }

  async function apply(person) {
    if (saving) return;
    if (!current()) return dialog.close();
    saving = touched = true;
    const grant = !person.hasAccess;
    close.disabled = true;
    for (const button of confirm.querySelectorAll("button")) button.disabled = true;
    message("Saving access...");
    try {
      const { member } = await request(url, { method: "PATCH", body: JSON.stringify({ actorId, id: person.id, grant }) });
      if (!current()) return dialog.close();
      if (member?.id !== person.id || member.hasAccess !== grant) throw new Error("Refresh to verify access.");
      staff = staff.map(row => row.id === member.id ? member : row);
      list(member.id);
      message(member.name + (grant ? " now has access." : " no longer has access."));
    } catch (error) {
      if (dialog.open) failed(error);
    } finally {
      close.disabled = saving = false;
    }
  }

  members.onclick = event => {
    const id = event.target.closest("[data-change]")?.dataset.change;
    const person = staff.find(row => row.id === id);
    if (!person || saving) return;
    if (!current()) return dialog.close();
    directory.hidden = true;
    message("");
    confirm.innerHTML = renderAccessConfirmation(person);
    confirm.hidden = false;
    find("[data-confirm]").onclick = () => apply(person);
    find("[data-cancel]").onclick = () => list(id);
    find("[data-cancel]").focus();
  };
  search.oninput = () => { list(); message(""); };
  retry.onclick = load;
  close.onclick = () => dialog.close();
  dialog.oncancel = event => {
    if (saving || !confirm.hidden) event.preventDefault();
    if (!saving && !confirm.hidden) find("[data-cancel]").click();
  };
  dialog.onclose = () => {
    dialog.remove();
    if (touched && active()) onChanged?.();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  };
  doc.body.append(dialog);
  dialog.showModal();
  void load();
}
