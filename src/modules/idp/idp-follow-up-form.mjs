import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";

function lastConversation(latest, firstName, lastDate) {
  const words = latest.reflection || latest.identity;
  const coach = latest.coachName && latest.coachName !== "Coach" ? latest.coachName : "";
  return `<details class="idp-follow-up-context" open>
    <summary>Last conversation <span>${escapeHtml(lastDate)}</span></summary>
    ${words ? `<div class="idp-follow-up-quote">
      <strong>In ${escapeHtml(firstName)}’s words</strong>
      <p>“${escapeHtml(words)}”</p>
    </div>` : ""}
    <h3>What we agreed</h3>
    <div class="idp-meeting-pair">
      <div><h4>${escapeHtml(firstName)} <span>· Player</span></h4>
        <p>${escapeHtml(latest.playerStep || "No open commitment.")}</p></div>
      <div><h4>${coach ? escapeHtml(coach) + " <span>· Coach</span>" : "Coach"}</h4>
        <p>${escapeHtml(latest.coachStep || "No open commitment.")}</p></div>
    </div>
  </details>`;
}

function commitment(person, previous) {
  const role = person === "player" ? "Player" : "Coach";
  const choices = previous
    ? [["keep", "Keep"], ["adjust", "Adjust"], ["close", "Close"]]
    : [["keep", "None"], ["adjust", "Add"]];
  return `<section class="idp-follow-up-decision" data-follow-up-person="${person}">
    <div class="idp-follow-up-line">
      <h3>${role}</h3>
      <div class="idp-follow-up-options" role="group" aria-label="${role} commitment">
        ${choices.map(([value, label]) => `<label>
          <input type="radio" name="${person}Decision" value="${value}"${value === "keep" ? " checked" : ""}>
          <span>${label}</span>
        </label>`).join("")}
      </div>
    </div>
    <p data-follow-up-keep>${escapeHtml(previous || "No open commitment.")}</p>
    <p data-follow-up-close hidden>This commitment will close and stay in conversation history.</p>
    <textarea rows="2" name="${person}Step" maxlength="280" aria-label="New ${person} commitment"
      placeholder="What will the ${person} do next?" hidden disabled required>${escapeHtml(previous || "")}</textarea>
  </section>`;
}

export function renderFollowUpForm({ latest, firstName, question, tomorrow, nextDate, lastDate }) {
  return `<form class="idp-action-form" data-idp-save-follow-up autocomplete="off">
    <div class="idp-form-dialog-body">
      ${lastConversation(latest, firstName, lastDate)}
      <div class="idp-follow-up-editor">
        <div class="idp-follow-up-progress" aria-live="polite">
          <span aria-current="step">1 · Reflect</span><span>2 · Agree</span>
        </div>
        <section data-follow-up-reflect>
          <label><span>${escapeHtml(question)}</span>
            <textarea rows="4" name="reflection" maxlength="480" required autofocus
              placeholder="In the player’s own words"></textarea>
          </label>
          <label><span>What did I do that helped you? What could I do differently?</span>
            <textarea rows="3" name="support" maxlength="240"
              placeholder="How the player wants to be supported (optional)"></textarea>
          </label>
          <label class="idp-follow-up-preference">
            <input type="checkbox" name="updateFeedback" autocomplete="off">
            <span>Use this answer for “How I like feedback” on the profile</span>
          </label>
        </section>
        <section data-follow-up-agree hidden>
          ${commitment("player", latest.playerStep)}
          ${commitment("coach", latest.coachStep)}
          <label class="idp-follow-up-date"><span>Next conversation</span>
            <input type="date" name="nextConversationDate" min="${escapeHtml(tomorrow)}" value="${escapeHtml(nextDate)}" required>
          </label>
        </section>
      </div>
    </div>
    <footer class="idp-form-dialog-footer">
      <p class="idp-form-dialog-error" data-idp-form-dialog-error role="alert" tabindex="-1" hidden></p>
      <div class="idp-form-dialog-actions">
        <small>Staff only · Nothing is sent to FS Player</small>
        <button type="button" class="idp-secondary-action" data-idp-close-action>Cancel</button>
        <button type="button" data-follow-up-next>Next <span aria-hidden="true">→</span></button>
        <button type="button" data-follow-up-back class="idp-secondary-action" hidden>Back</button>
        <button type="submit" hidden>Save follow-up</button>
      </div>
      <div class="idp-form-dialog-actions" data-follow-up-discard hidden>
        <strong>Discard this follow-up?</strong>
        <button type="button" class="idp-secondary-action" data-follow-up-resume>Keep editing</button>
        <button type="button" data-confirm-discard data-idp-close-action>Discard</button>
      </div>
    </footer>
  </form>`;
}

export function followUpValues(data) {
  const text = (key) => String(data.get(key) || "").trim();
  const values = {
    reflection: text("reflection"),
    support: text("support"),
    updateFeedback: data.has("updateFeedback"),
    nextConversationDate: text("nextConversationDate"),
  };
  for (const role of ["player", "coach"]) {
    const decision = text(`${role}Decision`);
    values[`${role}Decision`] = decision;
    if (decision === "adjust") values[`${role}Step`] = text(`${role}Step`);
  }
  return values;
}

function mountDecision(section) {
  const field = section.querySelector("textarea");
  section.addEventListener("change", ({ target }) => {
    if (target.type !== "radio") return;
    section.querySelector("[data-follow-up-keep]").hidden = target.value !== "keep";
    section.querySelector("[data-follow-up-close]").hidden = target.value !== "close";
    field.disabled = field.hidden = target.value !== "adjust";
  });
}

function guardDraft(dialog, form) {
  const actions = form.querySelector(".idp-form-dialog-actions");
  const discard = form.querySelector("[data-follow-up-discard]");
  const resume = form.querySelector("[data-follow-up-resume]");
  const body = form.querySelector(".idp-form-dialog-body");
  const snapshot = () => JSON.stringify(followUpValues(new FormData(form)));
  const initial = snapshot();
  dialog.addEventListener("click", (event) => {
    const close = event.target.closest("[data-idp-close-action]");
    if (!close || close.hasAttribute("data-confirm-discard") || initial === snapshot()) return;
    event.preventDefault();
    event.stopPropagation();
    body.inert = actions.hidden = true;
    discard.hidden = false;
    resume.focus();
  });
  resume.onclick = () => {
    discard.hidden = true;
    body.inert = actions.hidden = false;
    actions.querySelector("[data-follow-up-next]:not([hidden]), [data-follow-up-back]:not([hidden])").focus();
  };
}

function validText(section) {
  for (const field of section.querySelectorAll("textarea:enabled")) {
    field.setCustomValidity(field.required && !field.value.trim() ? "Enter a response to continue." : "");
    if (!field.reportValidity()) return false;
  }
  return true;
}

export function mountFollowUp(dialog) {
  const form = dialog.querySelector("[data-idp-save-follow-up]");
  if (!form) return;
  const find = (selector) => form.querySelector(selector);
  const reflect = find("[data-follow-up-reflect]");
  const agree = find("[data-follow-up-agree]");
  const next = find("[data-follow-up-next]");
  const back = find("[data-follow-up-back]");
  const submit = find('button[type="submit"]');
  const progress = form.querySelectorAll(".idp-follow-up-progress span");
  const { updateFeedback, support, reflection } = form.elements;
  if (window.matchMedia("(max-width: 720px)").matches) find(".idp-follow-up-context").open = false;
  guardDraft(dialog, form);
  form.querySelectorAll("[data-follow-up-person]").forEach(mountDecision);
  form.addEventListener("input", ({ target }) => target.setCustomValidity(""));
  updateFeedback.onchange = () => {
    support.required = updateFeedback.checked;
    support.setCustomValidity("");
  };

  function showAgreement(show) {
    reflect.hidden = next.hidden = show;
    agree.hidden = back.hidden = submit.hidden = !show;
    progress[show ? 0 : 1].removeAttribute("aria-current");
    progress[show ? 1 : 0].setAttribute("aria-current", "step");
    find(".idp-form-dialog-body").scrollTop = 0;
    (show ? agree.querySelector("input:checked") : reflection).focus();
  }
  next.onclick = () => {
    if (validText(reflect)) showAgreement(true);
  };
  back.onclick = () => {
    if (form.dataset.saving !== "true") showAgreement(false);
  };
  form.addEventListener("submit", (event) => {
    if (agree.hidden || !find("[data-follow-up-discard]").hidden || form.dataset.saving === "true" || !validText(agree)) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
}
