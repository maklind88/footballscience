import { filterDashboardChatDirectCreateUsers } from "./chat-direct-create.mjs";
import { syncDashboardChatGroupCreateForm } from "./chat-group-create.mjs";

export function createChatWidgetDrafts({ documentRef, focusDashboardChatElement }) {
  function readInputDraft(input = null) {
    if (!input) {
      return null;
    }
    return {
      value: input.value || "",
      wasFocused: Boolean(documentRef?.activeElement === input),
      selectionStart: input.selectionStart,
      selectionEnd: input.selectionEnd,
    };
  }

  function restoreInputDraft(input = null, draft = null) {
    if (!input || !draft) {
      return;
    }
    input.value = draft.value || "";
    if (draft.wasFocused) {
      input.focus();
      if (draft.selectionStart !== null && draft.selectionEnd !== null) {
        input.setSelectionRange(draft.selectionStart, draft.selectionEnd);
      }
    }
  }

  function readDashboardChatDialogDrafts(root = null) {
    const groupForm = root?.querySelector("[data-dashboard-chat-group-create-form]");
    const directForm = root?.querySelector("[data-dashboard-chat-direct-create-form]");
    const activeElement = documentRef?.activeElement;
    const settingsForm = root?.querySelector("[data-dashboard-chat-settings-form]");
    return {
      group: groupForm
        ? {
            title: readInputDraft(groupForm.querySelector("[data-dashboard-chat-group-name-input]")),
            filter: readInputDraft(groupForm.querySelector("[data-dashboard-chat-group-user-filter]")),
            participantIds: Array.from(groupForm.querySelectorAll("input[name='participantIds']:checked"))
              .map((input) => String(input.value || "").trim())
              .filter(Boolean),
          }
        : null,
      direct: directForm
        ? {
            filter: readInputDraft(directForm.querySelector("[data-dashboard-chat-direct-user-filter]")),
            focusedRecipientId: directForm.contains(activeElement) ? activeElement.dataset.dashboardChatDirectRecipient : "",
            scrollTop: directForm.querySelector("[data-dashboard-chat-direct-results]")?.scrollTop || 0,
          }
        : null,
      settings: settingsForm
        ? {
            type: String(settingsForm.dataset.dashboardChatSettingsType || "").trim(),
            threadId: String(settingsForm.dataset.dashboardChatThread || "").trim(),
            value: readInputDraft(settingsForm.querySelector("[data-dashboard-chat-settings-input]")),
          }
        : null,
    };
  }

  function applyDashboardChatUserFilter(form = null, selector = "", query = "") {
    const normalizedQuery = String(query || "").trim().toLowerCase();
    form?.querySelectorAll(selector).forEach((row) => {
      const searchableText =
        row.dataset.dashboardChatGroupUserSearch ||
        row.textContent ||
        "";
      row.hidden = Boolean(normalizedQuery) && !searchableText.toLowerCase().includes(normalizedQuery);
    });
  }

  function restoreDashboardChatDialogDrafts(root = null, drafts = {}) {
    const groupForm = root?.querySelector("[data-dashboard-chat-group-create-form]");
    if (groupForm && drafts.group) {
      restoreInputDraft(groupForm.querySelector("[data-dashboard-chat-group-name-input]"), drafts.group.title);
      restoreInputDraft(groupForm.querySelector("[data-dashboard-chat-group-user-filter]"), drafts.group.filter);
      const selectedIds = new Set(drafts.group.participantIds || []);
      groupForm.querySelectorAll("input[name='participantIds']").forEach((input) => {
        input.checked = selectedIds.has(String(input.value || "").trim());
      });
      applyDashboardChatUserFilter(groupForm, "[data-dashboard-chat-group-user-search]", drafts.group.filter?.value || "");
      syncDashboardChatGroupCreateForm(groupForm);
    }

    const directForm = root?.querySelector("[data-dashboard-chat-direct-create-form]");
    if (directForm && drafts.direct) {
      restoreInputDraft(directForm.querySelector("[data-dashboard-chat-direct-user-filter]"), drafts.direct.filter);
      filterDashboardChatDirectCreateUsers(directForm);
      const results = directForm.querySelector("[data-dashboard-chat-direct-results]");
      if (results) results.scrollTop = drafts.direct.scrollTop;
      if (drafts.direct.focusedRecipientId) {
        const recipient = Array.from(directForm.querySelectorAll("[data-dashboard-chat-direct-user-search]:not([hidden]) > button"))
          .find((button) => button.dataset.dashboardChatDirectRecipient === drafts.direct.focusedRecipientId);
        focusDashboardChatElement(recipient || directForm.querySelector("[data-dashboard-chat-direct-user-filter]"));
      }
    }

    const settingsForm = root?.querySelector("[data-dashboard-chat-settings-form]");
    if (
      settingsForm &&
      drafts.settings &&
      String(settingsForm.dataset.dashboardChatSettingsType || "").trim() === drafts.settings.type &&
      String(settingsForm.dataset.dashboardChatThread || "").trim() === drafts.settings.threadId
    ) {
      restoreInputDraft(settingsForm.querySelector("[data-dashboard-chat-settings-input]"), drafts.settings.value);
    }
  }

  return {
    readInputDraft, restoreInputDraft, readDashboardChatDialogDrafts, restoreDashboardChatDialogDrafts,
  };
}
