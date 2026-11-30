export function createDashboardChatSavedTasksRenderer({ escapeHtml, formatUserName, formatTime }) {
  function renderSavedTask(task, users) {
    const id = String(task.id || task.actionItemId || "").trim();
    if (!id || ["archived", "deleted"].includes(task.status)) return "";

    const done = task.status === "done";
    const title = String(task.title || "").trim() || "Untitled task";
    const owner = users.find((user) => task.ownerId && user.id === task.ownerId);
    const metadata = [
      task.ownerLabel || (owner && formatUserName(owner)),
      task.dueLabel || (task.dueAt && formatTime(task.dueAt)),
    ].filter(Boolean).join(" · ");

    return `
      <li class="dashboard-chat-saved-task${done ? " is-done" : ""}" data-dashboard-chat-action-item data-dashboard-chat-action-item-id="${escapeHtml(id)}">
        <div><span>${escapeHtml(title)}</span>${metadata ? `<small>${escapeHtml(metadata)}</small>` : ""}</div>
        <button type="button" data-dashboard-chat-action-item-status="${done ? "open" : "done"}" data-dashboard-chat-action-item-id="${escapeHtml(id)}">${done ? "Reopen" : "Done"}</button>
      </li>
    `;
  }

  return function renderSavedTasks({ activeThreadId, users, actionItems }) {
    const rows = (Array.isArray(actionItems) ? actionItems : [])
      .filter((task) => task && String(task.threadId || activeThreadId) === String(activeThreadId))
      .map((task) => renderSavedTask(task, users))
      .join("");
    return rows ? `
      <div class="dashboard-chat-details-section">
        <strong>Tasks</strong>
        <ul class="dashboard-chat-saved-tasks">${rows}</ul>
      </div>
    ` : "";
  };
}
