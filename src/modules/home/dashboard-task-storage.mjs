import { canViewHomeTask } from "./tasks.mjs";

export function createDashboardTaskStorage({
  createId, getCurrentUser, readJson, taskStorageKey, writeJson,
}) {
  function normalizeTask(task) {
    const currentUser = getCurrentUser();
    const title = String(task?.title ?? "").trim();
    const assignedTo = task?.assignedTo || currentUser?.id || "";
    const createdBy = task?.createdBy || currentUser?.id || assignedTo;
    return {
      id: task?.id || createId("task"),
      title,
      note: String(task?.note ?? "").trim(),
      assignedTo,
      createdBy,
      scope: task?.scope === "personal" ? "personal" : "team",
      status: task?.status === "done" ? "done" : "open",
      createdAt: task?.createdAt || new Date().toISOString(),
      completedAt: task?.completedAt || "",
    };
  }

  function readTasks() {
    const parsed = readJson(taskStorageKey, []);
    const actorId = getCurrentUser()?.id;
    return Array.isArray(parsed)
      ? parsed
          .filter(task => canViewHomeTask(task, actorId))
          .map(normalizeTask)
          .filter((task) => task.title && task.assignedTo)
          .sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt))
      : [];
  }

  function writeTasks(tasks) {
    writeJson(taskStorageKey, tasks.map(normalizeTask));
  }

  function createTask(values) {
    const currentUser = getCurrentUser();
    const title = String(values?.title ?? "").trim();
    if (!currentUser || !title) {
      return null;
    }
    const task = normalizeTask({
      title,
      note: values?.note ?? "",
      assignedTo: values?.assignedTo || currentUser.id,
      createdBy: currentUser.id,
      scope: values?.scope ?? "team",
    });
    writeTasks([task, ...readTasks()]);
    return task;
  }

  function updateTask(taskId, patch) {
    const nextTasks = readTasks().map((task) => {
      if (task.id !== taskId) {
        return task;
      }
      const nextStatus = patch?.status ?? task.status;
      return normalizeTask({
        ...task,
        ...patch,
        completedAt: nextStatus === "done" ? patch?.completedAt || task.completedAt || new Date().toISOString() : "",
      });
    });
    writeTasks(nextTasks);
  }

  function removeTask(taskId) {
    writeTasks(readTasks().filter((task) => task.id !== taskId));
  }

  return { createTask, readTasks, removeTask, updateTask };
}
