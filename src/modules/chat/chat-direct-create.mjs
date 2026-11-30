function normalizeRecipientSearch(value = "") {
  return value.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
}

function renderRecipient({ user, name }, { escapeHtml, findExistingThread, renderPresenceAvatar }) {
  const role = user.teamRole || user.role || "";
  const searchText = normalizeRecipientSearch(`${name} ${role} ${user.email || ""} ${user.username || ""}`);
  const existingThread = findExistingThread(user);
  const existingThreadId = existingThread?.threadId || existingThread?.legacyThreadId || existingThread?.metadata?.legacyThreadId || "";
  return `
    <li data-dashboard-chat-direct-user-search="${escapeHtml(searchText)}">
      <button type="button" class="dashboard-chat-direct-user" aria-label="${escapeHtml(name)}"
        data-dashboard-chat-direct-recipient="${escapeHtml(user.id)}"
        data-dashboard-chat-direct-existing-thread="${escapeHtml(existingThreadId)}"
        data-dashboard-chat-direct-participant-email="${escapeHtml(user.email || "")}"
        data-dashboard-chat-direct-participant-username="${escapeHtml(user.username || "")}">
        ${renderPresenceAvatar(user, "dashboard-chat-group-member-avatar")}
        <span class="dashboard-chat-direct-user-name"><strong>${escapeHtml(name)}</strong>${role ? `<small>${escapeHtml(role)}</small>` : ""}</span>
        <span class="dashboard-chat-direct-user-chevron" aria-hidden="true"></span>
      </button>
    </li>`;
}

export function renderDashboardChatDirectCreate({ users, rooms, formatUserName, ...options }) {
  const { escapeHtml } = options;
  const recipients = users.map((user) => ({ user, name: formatUserName(user) }))
    .sort((first, second) => first.name.localeCompare(second.name, undefined, { sensitivity: "base" }));
  return `
    <div class="dashboard-chat-direct-create-form" data-dashboard-chat-direct-create-form>
      <div class="dashboard-chat-direct-create-fields">
        ${recipients.length ? '<input type="search" placeholder="Search by name" aria-label="Search by name" autocomplete="off" data-dashboard-chat-direct-user-filter>' : ""}
        <p class="dashboard-chat-direct-create-feedback" data-dashboard-chat-direct-opening role="status" hidden></p>
        <p class="dashboard-chat-group-create-error dashboard-chat-direct-create-feedback" data-dashboard-chat-group-create-error role="alert" hidden></p>
      </div>
      <div class="dashboard-chat-direct-results" data-dashboard-chat-direct-results>
        <ul class="dashboard-chat-direct-recipient-list" data-dashboard-chat-direct-recipient-list aria-label="Teammates">
          ${recipients.map((recipient) => renderRecipient(recipient, options)).join("")}
        </ul>
        ${recipients.length
          ? '<p class="dashboard-chat-direct-empty" role="status" data-dashboard-chat-direct-no-matches hidden>No teammates match your search.</p>'
          : '<p class="dashboard-chat-direct-empty">No teammates to message.</p>'}
      </div>
      ${rooms.length ? `
        <details class="dashboard-chat-new-message-rooms" data-dashboard-chat-new-message-rooms>
          <summary>Rooms and groups</summary>
          <div class="dashboard-chat-new-message-room-list">
            ${rooms.map((room) => `<button type="button" data-dashboard-chat-thread="${escapeHtml(room.threadId)}">${escapeHtml(room.label || room.title || "Room")}</button>`).join("")}
          </div>
        </details>` : ""}
    </div>`;
}

export function filterDashboardChatDirectCreateUsers(picker) {
  const search = picker.querySelector("[data-dashboard-chat-direct-user-filter]");
  if (!search) return;
  const terms = normalizeRecipientSearch(search.value).split(/\s+/).filter(Boolean);
  let hasMatches = false;
  for (const row of picker.querySelectorAll("[data-dashboard-chat-direct-user-search]")) {
    row.hidden = !terms.every((term) => row.dataset.dashboardChatDirectUserSearch.includes(term));
    if (!row.hidden) hasMatches = true;
  }
  picker.querySelector("[data-dashboard-chat-direct-no-matches]").hidden = hasMatches;
  picker.querySelector("[data-dashboard-chat-direct-results]").scrollTop = 0;
}

export function setDashboardChatDirectCreateBusy(picker, recipient, busy) {
  const dialog = picker.closest("[role='dialog']");
  if (!dialog) return;
  if (busy) {
    picker.dataset.busy = "true";
    picker.setAttribute("aria-busy", "true");
  } else {
    delete picker.dataset.busy;
    picker.removeAttribute("aria-busy");
  }
  for (const control of dialog.querySelectorAll("button, input")) control.disabled = busy;
  const rooms = picker.querySelector("[data-dashboard-chat-new-message-rooms]");
  if (rooms) rooms.inert = busy;
  const status = picker.querySelector("[data-dashboard-chat-direct-opening]");
  status.hidden = !busy;
  status.textContent = busy ? `Opening chat with ${recipient.getAttribute("aria-label")}…` : "";
  recipient.classList.toggle("is-opening", busy);
  if (picker.isConnected) (busy ? dialog : recipient).focus({ preventScroll: true });
}
