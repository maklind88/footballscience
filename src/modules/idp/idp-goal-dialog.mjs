export function mountIdpGoalDialog(root) {
  const dialog = root?.querySelector?.("[data-idp-goal-dialog]");
  if (!dialog?.showModal || dialog.open) return;
  const closeButton = dialog.querySelector("[data-idp-close-action]");
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeButton.click();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const { left, top, right, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) closeButton.click();
  });
  dialog.showModal();
}

export async function saveIdpGoalForm(form, save) {
  if (form.dataset.saving === "true") return;
  const formData = new FormData(form);
  const submit = form.querySelector('button[type="submit"]');
  const feedback = form.querySelector("[data-idp-goal-save-error]");
  const closeButtons = form.closest("[data-idp-goal-dialog]").querySelectorAll("[data-idp-close-action]");
  form.dataset.saving = "true";
  submit.disabled = true;
  submit.textContent = "Saving…";
  feedback.hidden = true;
  closeButtons.forEach((button) => { button.disabled = true; });
  try {
    await save(formData);
  } catch (error) {
    if (!form.isConnected) throw error;
    feedback.textContent = error?.message || "Could not save the goal. Please try again.";
    feedback.hidden = false;
    feedback.focus();
  } finally {
    delete form.dataset.saving;
    submit.disabled = false;
    submit.textContent = "Save goal";
    closeButtons.forEach((button) => { button.disabled = false; });
  }
}
