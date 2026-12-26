import { renderStaffRecipients } from "../components/PlaylistShare.js";
import { playlistReference } from "../services/playlistLibraryService.js";

export function bindPlaylistStaff({ dialog, entry, repository, current }) {
  const section = dialog.querySelector("[data-staff]");
  const options = section.querySelector("[data-staff-options]");
  const retry = section.querySelector("[data-staff-retry]");
  const submit = section.querySelector("[data-staff-send]");
  const status = section.querySelector('[role="status"]');
  let requestId, sending = false, done = false;
  const inputs = () => [...options.querySelectorAll('[name="staffMember"]')];
  const selected = () => inputs().filter(item => item.checked);
  const names = people => people.map(item => item.nextElementSibling.textContent).join(", ");
  function notice(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function update() {
    requestId = null;
    const people = selected();
    notice(people.length > 100 ? "Select up to 100 people." : "");
    submit.disabled = !people.length || people.length > 100;
    submit.textContent = people.length ? "Share with " + people.length : "Share";
    const summary = options.querySelector("[data-selected-staff]");
    summary.hidden = !people.length;
    summary.textContent = names(people);
    options.querySelector("[data-clear-staff]").disabled = !people.length;
    for (const button of options.querySelectorAll("[data-staff-role]")) {
      const group = inputs().filter(item => item.dataset.role === button.dataset.staffRole);
      button.setAttribute("aria-pressed", String(group.length > 0 && group.every(item => item.checked)));
    }
  }

  async function load() {
    retry.hidden = true;
    notice("Loading team staff...");
    try {
      const { staff } = await repository.playlistStaff();
      if (!current()) return;
      if (!Array.isArray(staff)) throw new Error();
      if (!staff.length) {
        notice("No other active staff in this FS Player library.");
        return;
      }
      options.innerHTML = renderStaffRecipients(staff);
      options.hidden = false;
      const search = options.querySelector('[type="search"]');
      const filter = () => {
        const text = search.value.trim().toLowerCase();
        const members = inputs();
        for (const member of members) member.parentElement.hidden = !member.parentElement.textContent.toLowerCase().includes(text);
        options.querySelector("[data-no-staff]").hidden = members.some(item => !item.parentElement.hidden);
      };
      search.oninput = filter;
      options.onclick = event => {
        const button = event.target.closest("button");
        if (!button) return;
        const role = button.dataset.staffRole;
        for (const item of inputs()) {
          if (!role || role === item.dataset.role) item.checked = Boolean(role && button.getAttribute("aria-pressed") !== "true");
        }
        search.value = "";
        filter();
        update();
      };
      options.onchange = event => { if (event.target.type === "checkbox") update(); };
      update();
    } catch (error) {
      if (!current()) return;
      notice(error.message || "Could not load team staff.");
      retry.hidden = false;
    }
  }

  function busy(value) {
    sending = value;
    options.disabled = submit.disabled = value;
    for (const button of dialog.querySelectorAll("[data-mode], [data-dismiss], [data-copy], [data-native]")) {
      button.disabled = value;
    }
  }

  dialog.addEventListener("cancel", event => { if (sending) event.preventDefault(); });
  retry.onclick = load;
  submit.onclick = async () => {
    if (done) return dialog.close();
    if (sending || section.hidden || submit.disabled) return;
    if (!current()) return notice("Team access changed. Reopen sharing.");
    const people = selected();
    requestId ||= crypto.randomUUID();
    busy(true);
    notice("Sharing...");
    try {
      const result = await repository.sharePlaylist({
        requestId, reference: playlistReference(entry), rowId: entry.row?.id, recipientIds: people.map(item => item.value),
      });
      if (!current()) return;
      if (result.shared !== people.length) throw new Error("Sharing could not be confirmed.");
      done = true;
      notice("Shared with " + names(people) + ".");
      options.hidden = true;
      submit.textContent = "Done";
    } catch (error) {
      notice(error.message || "Could not share this playlist. Try again.");
    } finally {
      busy(false);
      submit.focus();
    }
  };
  void load();
}
