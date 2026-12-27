import { mountReviewForm } from "./idp-review.mjs";
import { mountGoalLogging } from "./idp-goal-logging.mjs";
import { mountProfileMeeting } from "./idp-profile-meeting.mjs";
import { mountFollowUp } from "./idp-follow-up-form.mjs";
import { mountPositionRating } from "./idp-position-ratings.mjs";
import { mountObservationForm } from "./idp-observation-form.mjs";

export function mountIdpFormDialog(root) {
  const dialog = root?.querySelector?.("[data-idp-form-dialog]");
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
  dialog.addEventListener("invalid", (event) => {
    const options = event.target.closest("details");
    if (options) options.open = true;
  }, true);
  const focusPicker = dialog.querySelector("[data-idp-form-focus]");
  if (focusPicker) {
    const select = focusPicker.querySelector("select");
    const title = focusPicker.querySelector(".idp-form-focus-title");
    select.addEventListener("change", () => {
      title.textContent = select.selectedOptions[0]?.textContent.trim() || "Choose focus";
    });
  }
  mountReviewForm(dialog);
  mountObservationForm(dialog);
  mountGoalLogging(dialog);
  mountProfileMeeting(dialog);
  mountFollowUp(dialog);
  mountPositionRating(dialog);
  dialog.showModal();
}

export async function saveIdpDialogForm(form, save, errorMessage) {
  if (form.dataset.saving === "true") return;
  const formData = new FormData(form);
  const ratingOptions = form.querySelector("[data-idp-save-position] fieldset");
  const meetingFields = form.matches("[data-idp-save-follow-up], [data-idp-save-conversation-date]")
    ? form.querySelector(".idp-form-dialog-body") : null;
  // Reuse the same insert ID when retrying after a lost response.
  if (form.matches("[data-idp-add-goal-checkin], [data-idp-complete-review]")) {
    form.dataset.submissionId ||= globalThis.crypto?.randomUUID?.() || "";
    formData.set("submissionId", form.dataset.submissionId);
  }
  const submit = form.querySelector('button[type="submit"]');
  const feedback = form.querySelector("[data-idp-form-dialog-error]");
  const closeButtons = form.closest("[data-idp-form-dialog]").querySelectorAll("[data-idp-close-action]");
  const submitLabel = submit.textContent;
  form.dataset.saving = "true";
  if (ratingOptions) ratingOptions.disabled = true;
  if (meetingFields) meetingFields.inert = true;
  submit.disabled = true;
  submit.textContent = "Saving…";
  feedback.hidden = true;
  closeButtons.forEach((button) => { button.disabled = true; });
  try {
    await save(formData);
  } catch (error) {
    if (!form.isConnected) throw error;
    feedback.textContent = error?.message || errorMessage;
    feedback.hidden = false;
    feedback.focus();
  } finally {
    delete form.dataset.saving;
    if (ratingOptions) ratingOptions.disabled = false;
    if (meetingFields) meetingFields.inert = false;
    submit.disabled = false;
    submit.textContent = submitLabel;
    closeButtons.forEach((button) => { button.disabled = false; });
  }
}
