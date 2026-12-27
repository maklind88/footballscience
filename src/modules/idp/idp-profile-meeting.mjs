import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { dayLabel } from "./idp-conversation-plan.mjs";
import { initialsFromName } from "./idp-view-helpers.mjs";

export const meetingTopics = [
  { key: "identity", label: "My identity", question: "When do you feel most like yourself on the pitch?" },
  { key: "strength", label: "What I bring to the team", question: "Which of your strengths do your teammates rely on?" },
  { key: "feedback", label: "How I like feedback", question: "How do you like to receive feedback?" },
  { key: "life", label: "Away from football", question: "What do you enjoy doing away from football?" },
];

export function renderAgreement(meeting, firstName, { previous, playerName } = {}) {
  const initials = (name) => playerName
    ? `<b aria-hidden="true" class="idp-agreement-avatar">${escapeHtml(initialsFromName(name).slice(0, 2))}</b>` : "";
  function commitment(role) {
    const step = meeting[role + "Step"];
    const prior = previous?.[role + "Step"];
    const decision = meeting[role + "Decision"];
    const label = decision === "close" ? "Closed" : decision === "adjust" ? (prior ? "Adjusted" : "Added") : "Kept";
    const status = previous && decision && (step || prior) ? `<b>${label} · </b>` : "";
    return status + escapeHtml(step || (decision === "close" && prior) || "No open commitment.");
  }
  return `<div class="idp-meeting-pair">
    <div><h4>${initials(playerName)}${escapeHtml(firstName)} <span>· Player</span></h4><p>${commitment("player")}</p></div>
    <div><h4>${initials(meeting.coachName || "Coach")}${meeting.coachName && meeting.coachName !== "Coach"
      ? escapeHtml(meeting.coachName) + " <span>· Coach</span>" : "Coach"}</h4><p>${commitment("coach")}</p></div>
  </div>`;
}

export function renderMeetingSummary(meeting, firstName, previous) {
  const fields = meeting.reflection ? [
    { key: "reflection", label: `In ${firstName}’s words` },
    { key: "support", label: meeting.updateFeedback ? "Feedback for coach · Added to profile" : "Feedback for coach" },
  ] : [...meetingTopics, { key: "strongFoot", label: "Strong foot" }];
  const items = fields.filter(({ key }) => meeting[key]).map(({ key, label }) =>
    `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(meeting[key])}</dd></div>`).join("");
  const date = meeting.nextConversationDate ? `<p class="idp-bio-empty">Next date agreed · ${dayLabel(meeting.nextConversationDate)}</p>` : "";
  return `${items ? `<dl class="idp-meeting-answers">${items}</dl>` : ""}${renderAgreement(meeting, firstName, { previous })}${date}`;
}

function questionCard(latest) {
  return `<div class="idp-meeting-guide">
    <div class="idp-meeting-guide-head">
      <strong aria-live="polite" data-meeting-question-number>Conversation starter 1 of ${meetingTopics.length}</strong>
      <div>
        <button type="button" data-meeting-prev aria-label="Previous question" disabled>←</button>
        <button type="button" data-meeting-next>Next question <span aria-hidden="true">→</span></button>
      </div>
    </div>
    ${meetingTopics.map(({ key, question }, i) => `<label data-meeting-question${i ? " hidden" : ""}>
      <span>${escapeHtml(question)}</span>
      <textarea rows="2" maxlength="240" name="${key}" placeholder="Player’s answer (optional)">${escapeHtml(latest[key] || "")}</textarea>
    </label>`).join("")}
    ${latest.createdAt ? '<small>Review the answers and agree on new steps together. Previous conversations stay in history.</small>' : ""}
  </div>`;
}

export function renderMeetingForm({ meetings = [] }, firstName) {
  const latest = meetings[0] || {};
  const footChoices = ["", "Right", "Left", "Both"].map((item) =>
    `<option value="${item}"${item === latest.strongFoot ? " selected" : ""}>${item || "Not set"}</option>`).join("");
  return `<form class="idp-action-form" data-idp-save-meeting data-first-name="${escapeHtml(firstName)}" autocomplete="off">
    <div class="idp-form-dialog-body">
      <section data-meeting-editor>
        ${questionCard(latest)}
        <label class="idp-meeting-foot"><span>Strong foot</span><select name="strongFoot">${footChoices}</select></label>
        <div class="idp-meeting-steps">
          <label><span>${escapeHtml(firstName)}’s next step</span>
            <textarea name="playerStep" maxlength="280" rows="3" required placeholder="What will the player do?"></textarea>
          </label>
          <label><span>My next step as coach</span>
            <textarea name="coachStep" maxlength="280" rows="3" required placeholder="How will I support them?"></textarea>
          </label>
        </div>
      </section>
      <section data-meeting-review hidden>
        <h3 tabindex="-1">What we agreed</h3>
        <p>Does this reflect what you both agreed to?</p>
        <div data-meeting-summary></div>
      </section>
    </div>
    <footer class="idp-form-dialog-footer">
      <p class="idp-form-dialog-error" data-idp-form-dialog-error role="alert" tabindex="-1" hidden></p>
      <div class="idp-form-dialog-actions">
        <small>Staff only · Nothing is sent to FS Player</small>
        <button type="button" class="idp-secondary-action" data-idp-close-action>Cancel</button>
        <button type="button" data-meeting-review-button>Review together</button>
        <button type="button" data-meeting-edit class="idp-secondary-action" hidden>Edit</button>
        <button type="submit" hidden>Save conversation</button>
      </div>
      <div data-meeting-discard class="idp-form-dialog-actions" hidden>
        <strong>Discard this conversation?</strong>
        <button type="button" class="idp-secondary-action" data-meeting-keep>Keep editing</button>
        <button type="button" data-meeting-confirm-discard data-idp-close-action>Discard</button>
      </div>
    </footer>
  </form>`;
}

export function meetingValues(data) {
  const fields = [...meetingTopics.map(({ key }) => key), "strongFoot", "playerStep", "coachStep"];
  return Object.fromEntries(fields.map((key) => [key, String(data.get(key) || "").trim()]));
}

export function mountProfileMeeting(dialog) {
  const form = dialog.querySelector("[data-idp-save-meeting]");
  if (!form) return;
  const find = (selector) => form.querySelector(selector);
  const initial = JSON.stringify(meetingValues(new FormData(form)));
  const questions = [...form.querySelectorAll("[data-meeting-question]")];
  const prev = find("[data-meeting-prev]");
  const next = find("[data-meeting-next]");
  const review = find("[data-meeting-review]");
  const editor = find("[data-meeting-editor]");
  const edit = find("[data-meeting-edit]");
  const reviewButton = find("[data-meeting-review-button]");
  const submit = find('button[type="submit"]');
  const actions = find(".idp-form-dialog-actions");
  const discard = find("[data-meeting-discard]");
  let index = 0;

  function showQuestion(i) {
    index = i;
    questions.forEach((item, n) => { item.hidden = n !== i; });
    find("[data-meeting-question-number]").textContent = `Conversation starter ${i + 1} of ${questions.length}`;
    prev.disabled = i === 0;
    next.disabled = i === questions.length - 1;
    questions[i].querySelector("textarea").focus();
  }
  prev.onclick = () => showQuestion(index - 1);
  next.onclick = () => showQuestion(index + 1);

  function showReview(show) {
    editor.hidden = show;
    reviewButton.hidden = show;
    actions.querySelector("[data-idp-close-action]").hidden = show;
    review.hidden = !show;
    edit.hidden = !show;
    submit.hidden = !show;
    find(".idp-form-dialog-body").scrollTop = 0;
    (show ? review.querySelector("h3") : questions[index].querySelector("textarea")).focus();
  }
  for (const field of editor.querySelectorAll("[required]")) {
    field.oninput = () => field.setCustomValidity("");
  }
  reviewButton.onclick = () => {
    for (const field of editor.querySelectorAll("[required]")) {
      field.setCustomValidity(field.value.trim() ? "" : "Enter a next step.");
    }
    if (!form.reportValidity()) return;
    const meeting = meetingValues(new FormData(form));
    find("[data-meeting-summary]").innerHTML = renderMeetingSummary(meeting, form.dataset.firstName);
    showReview(true);
  };
  edit.onclick = () => {
    if (form.dataset.saving !== "true") showReview(false);
  };
  form.addEventListener("submit", (event) => {
    if (review.hidden || !discard.hidden || form.dataset.saving === "true") {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  dialog.addEventListener("click", (event) => {
    const close = event.target.closest("[data-idp-close-action]");
    if (!close || close.hasAttribute("data-meeting-confirm-discard")) return;
    if (initial === JSON.stringify(meetingValues(new FormData(form)))) return;
    event.preventDefault();
    event.stopPropagation();
    actions.hidden = true;
    discard.hidden = false;
    find("[data-meeting-keep]").focus();
  });
  find("[data-meeting-keep]").onclick = () => {
    discard.hidden = true;
    actions.hidden = false;
    (review.hidden ? reviewButton : edit).focus();
  };
}
