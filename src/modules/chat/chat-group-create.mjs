// The chat API accepts 80 participants, including the person creating the group.
export const maxChatGroupInvitees = 79;

export function normalizeDashboardChatGroupNameInput(value = "") {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

export function renderDashboardChatGroupCreateForm({ users, groupNameMinLength, escapeHtml, formatUserName, renderPresenceAvatar, searchIconMarkup }) {
  if (!users.length) return '<p class="dashboard-chat-group-create-empty">No teammates to add.</p>';

  const people = users.map((user) => ({ user, name: formatUserName(user) }))
    .sort((first, second) => first.name.localeCompare(second.name, undefined, { sensitivity: "base" }));

  return `
    <form class="dashboard-chat-group-create-form" data-dashboard-chat-group-create-form>
      <div class="dashboard-chat-group-create-fields">
        <label class="dashboard-chat-group-name">
          <span>Group name</span>
          <input name="title" type="text" minlength="${escapeHtml(groupNameMinLength)}" maxlength="80" required autocomplete="off" autocapitalize="words" enterkeyhint="next" data-dashboard-chat-group-name-input>
          <small id="dashboardChatGroupNameHint" data-dashboard-chat-group-name-hint hidden>Use at least ${escapeHtml(groupNameMinLength)} characters.</small>
        </label>
        <label class="dashboard-chat-group-search">
          <span>Add people</span>
          <span class="dashboard-chat-group-search-field">
            ${searchIconMarkup}
            <input type="search" placeholder="Search" autocomplete="off" data-dashboard-chat-group-user-filter>
          </span>
        </label>
        <div class="dashboard-chat-group-create-status" data-dashboard-chat-group-filter-status role="status">0 selected</div>
        <div class="dashboard-chat-group-selected-people" data-dashboard-chat-group-selected-list role="group" aria-label="Selected people" hidden></div>
      </div>
      <div class="dashboard-chat-group-create-users" data-dashboard-chat-group-member-list role="group" aria-label="Choose group members">
        ${people.map(({ user, name }) => {
          const role = user.teamRole || user.role || "";
          const searchableText = `${name} ${role} ${user.email || ""} ${user.username || ""}`.toLowerCase();
          return `
            <label class="dashboard-chat-group-user" data-dashboard-chat-group-user-search="${escapeHtml(searchableText)}">
              ${renderPresenceAvatar(user, "dashboard-chat-group-member-avatar")}
              <span class="dashboard-chat-group-member-name"><strong>${escapeHtml(name)}</strong>${role ? `<small>${escapeHtml(role)}</small>` : ""}</span>
              <input type="checkbox" name="participantIds" value="${escapeHtml(user.id)}" aria-label="${escapeHtml(name)}"
                data-dashboard-chat-group-participant-email="${escapeHtml(user.email || "")}"
                data-dashboard-chat-group-participant-username="${escapeHtml(user.username || "")}"
                data-dashboard-chat-group-participant-name="${escapeHtml(name)}">
            </label>`;
        }).join("")}
        <p class="dashboard-chat-group-create-empty" role="status" data-dashboard-chat-group-no-matches hidden>No teammates match your search.</p>
      </div>
      <footer class="dashboard-chat-group-create-footer">
        <p class="dashboard-chat-group-create-error" data-dashboard-chat-group-create-error role="alert" hidden></p>
        <button type="button" data-dashboard-chat-group-create-cancel>Cancel</button>
        <button type="submit" data-dashboard-chat-group-create-submit disabled aria-disabled="true">Create group</button>
      </footer>
    </form>`;
}

function renderSelectedPeople(container, inputs, busy) {
  const key = JSON.stringify([busy, ...inputs.map((input) => input.value)]);
  if (container.dataset.selectionKey === key) return;
  container.dataset.selectionKey = key;
  container.hidden = !inputs.length;
  container.replaceChildren(...inputs.map((input) => {
    const name = input.dataset.dashboardChatGroupParticipantName || input.value;
    const button = container.ownerDocument.createElement("button");
    button.type = "button";
    button.disabled = busy;
    button.dataset.dashboardChatRemoveGroupParticipant = input.value;
    button.setAttribute("aria-label", `Remove ${name}`);
    button.textContent = name;
    return button;
  }));
}

export function syncDashboardChatGroupCreateForm(form) {
  if (!form) return;

  const title = form.querySelector("[data-dashboard-chat-group-name-input]");
  const search = form.querySelector("[data-dashboard-chat-group-user-filter]");
  const inputs = Array.from(form.querySelectorAll("input[name='participantIds']"));
  const selected = inputs.filter((input) => input.checked);
  const busy = form.dataset.busy === "true";
  const full = selected.length >= maxChatGroupInvitees;
  const titleLength = normalizeDashboardChatGroupNameInput(title.value).length;
  const hasTitle = titleLength >= title.minLength;
  const submit = form.querySelector("[data-dashboard-chat-group-create-submit]");
  const cancel = form.querySelector("[data-dashboard-chat-group-create-cancel]");
  const close = form.closest("[role='dialog']")?.querySelector("[data-dashboard-chat-group-create-close]");
  const status = form.querySelector("[data-dashboard-chat-group-filter-status]");
  const empty = form.querySelector("[data-dashboard-chat-group-no-matches]");
  const nameHint = form.querySelector("[data-dashboard-chat-group-name-hint]");

  for (const input of inputs) input.disabled = busy || (full && !input.checked);
  title.disabled = search.disabled = cancel.disabled = busy;
  if (close) close.disabled = busy;
  submit.disabled = busy || !hasTitle || !selected.length || selected.length > maxChatGroupInvitees;
  submit.setAttribute("aria-disabled", String(submit.disabled));
  if (!busy) submit.textContent = "Create group";
  nameHint.hidden = !titleLength || hasTitle;
  if (nameHint.hidden) title.removeAttribute("aria-describedby");
  else title.setAttribute("aria-describedby", nameHint.id);
  status.textContent = `${selected.length} selected${full ? " · group limit reached" : ""}`;
  empty.hidden = inputs.some((input) => !input.closest("label").hidden);
  renderSelectedPeople(form.querySelector("[data-dashboard-chat-group-selected-list]"), selected, busy);
}

export function handleDashboardChatPickerKey(event) {
  const dialog = event.target.closest?.(".dashboard-chat-group-create-card");
  if (!dialog) return false;

  if (event.target.matches("[data-dashboard-chat-direct-user-filter]") && ["Enter", "ArrowDown"].includes(event.key) && !event.isComposing) {
    event.preventDefault();
    const first = dialog.querySelector("[data-dashboard-chat-direct-user-search]:not([hidden]) > button:not(:disabled)");
    if (event.key === "Enter" && event.target.value.trim()) first?.click();
    else first?.focus();
    return true;
  }

  if (event.key === "Enter" && !event.isComposing) {
    const name = event.target.matches("[data-dashboard-chat-group-name-input]");
    const search = event.target.matches("[data-dashboard-chat-group-user-filter]");
    if (name || search) {
      event.preventDefault();
      dialog.querySelector(name
        ? "[data-dashboard-chat-group-user-filter]"
        : "[data-dashboard-chat-group-user-search]:not([hidden]) input:not(:disabled)")?.focus();
      return true;
    }
  }

  if (event.key !== "Tab") return false;
  const controls = Array.from(dialog.querySelectorAll("button:not(:disabled), input:not(:disabled), details:not([inert]) > summary"))
    .filter((control) => control.getClientRects().length);
  if (!controls.length) {
    event.preventDefault();
    return true;
  }
  const first = controls[0];
  const last = controls.at(-1);
  if (event.shiftKey ? event.target !== first : event.target !== last) return false;
  event.preventDefault();
  (event.shiftKey ? last : first)?.focus();
  return true;
}
