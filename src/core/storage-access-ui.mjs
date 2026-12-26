// Keep diagnostics and manual backup tools private. Save failures still need
// to reach the person doing the work, even with the profile menu closed.
export function renderStorageAccess(ui, allowed) {
  const blocked = !allowed;
  for (const control of [ui.dataSafetyHealthButton, ui.profileStorageButton]) {
    if (!control) continue;
    if (control.hidden !== blocked) control.hidden = blocked;
    if (control.disabled !== blocked) control.disabled = blocked;
  }
  for (const item of [ui.dataSafetyImportButton, ui.dataSafetyImportInput, ui.dataSafetyExportButton]) {
    if (item && item.disabled !== blocked) item.disabled = blocked;
  }
  if (blocked) {
    if (ui.profileStorageButton?.getAttribute("aria-expanded") === "true") ui.profileStorageButton.setAttribute("aria-expanded", "false");
    if (ui.profileBackupOptions && !ui.profileBackupOptions.hidden) ui.profileBackupOptions.hidden = true;
    if (ui.dataSafetyImportInput?.value) ui.dataSafetyImportInput.value = "";
  }
}

export function renderSaveWarning(warning, { save, sync, offline }) {
  if (!warning) return;
  // Never show raw error messages. They can include private data or
  // instructions for opening the administrator's storage tools.
  let message = "";
  if (save || sync) {
    const problem = save && sync ? "Saving and sync failed." : save ? "Could not save changes." : "Sync failed.";
    message = problem + " Keep this tab open and contact your team admin.";
  } else if (offline) {
    message = "Offline. Keep this tab open until your changes sync.";
  }
  if (message === warning.textContent) return;
  warning.hidden = !message;
  warning.textContent = message;
}
