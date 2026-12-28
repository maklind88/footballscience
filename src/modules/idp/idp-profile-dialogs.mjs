import { gameModelTechnicalSkills } from "../game-model/technical-skills.mjs";
import { activeFocusStatuses, focusLevel, focusLevels } from "./domain/idp-focus-selection.mjs";
import {
  escapeHtml,
  optionList,
  goalCategories,
  primaryOwnerId,
  staffSelectOptions,
  renderPlayerHeaderMark,
  resolveStaffName,
} from "./idp-view-helpers.mjs";
import { renderFocusLevelSelect, renderFocusSelect } from "./idp-focus-controls.mjs";
import {
  idpDevelopmentCategories,
  idpFocusStatuses,
  idpGoalRoles,
  idpGoalCadences,
  idpGoalMetricTypes,
  idpGoalStatuses,
} from "./constants/idp-options.mjs";
import { coachLabel } from "./idp-status-presentation.mjs";
import { renderGameModelField } from "./game-model/action-renderer.mjs";
import { goalSlotRole, goalRoleLabel, goalMetricLabel } from "./idp-profile-goals.mjs";
import { renderGoalLogging } from "./idp-goal-logging.mjs";
import { formatGoalValue } from "./idp-goal-progress.mjs";
import { isPitchRole, positionRatingDialog } from "./idp-position-ratings.mjs";
import { renderMeetingForm } from "./idp-profile-meeting.mjs";
import { renderFollowUpForm } from "./idp-follow-up-form.mjs";
import { conversationPlan, profileAnswers } from "./idp-conversation-plan.mjs";
import { renderConversationForm } from "./idp-player-bio.mjs";
import { canSharePlayerDevelopment } from "./idp-player-sharing.mjs";
import { renderObservationForm } from "./idp-observation-form.mjs";
import { renderReviewForm } from "./idp-review.mjs";

// Keep the station catalogue on the staff API. The editor only needs Game Model IDs.
const skillGroups = new Map();
for (const skill of gameModelTechnicalSkills) {
  if (!skillGroups.has(skill.category)) skillGroups.set(skill.category, []);
  skillGroups.get(skill.category).push(skill);
}

function skillOptions(selected) {
  return Array.from(skillGroups, ([category, skills]) => {
    const options = skills.map(s =>
      `<option value="${escapeHtml(s.id)}" ${selected === s.id ? "selected" : ""}>${escapeHtml(s.title)}</option>`);
    return `<optgroup label="${escapeHtml(category)}">${options.join("")}</optgroup>`;
  }).join("");
}

function renderFocusDialog(title, focus = null, detail = {}, initialLevel = "") {
  const focusId = focus?.id && !String(focus.id).startsWith("legacy-focus-") ? focus.id : "";
  const nextLevel = focusId && activeFocusStatuses.includes(focus.status) ? focusLevel(focus) : "";
  // Archiving goes through its own confirmation and audit path, never a status edit.
  const statuses = idpFocusStatuses.filter(status => status !== "Archived" || focus?.status === "Archived");
  return `
    <section class="idp-action-layer is-focus-editor" data-idp-action-layer role="presentation">
      <article class="idp-action-dialog idp-focus-dialog" data-idp-focus-dialog role="dialog" aria-modal="true" aria-labelledby="idp-focus-dialog-title">
        <header>
          <div>
            <h2 id="idp-focus-dialog-title" tabindex="-1">${escapeHtml(title)}</h2>
            <p>${escapeHtml(detail.profile?.playerName || "Player")}</p>
          </div>
          <button type="button" class="idp-dialog-close" data-idp-close-action aria-label="Close">&times;</button>
        </header>
        <form class="idp-action-form idp-focus-form" data-idp-create-focus>
          <input type="hidden" name="focusId" value="${escapeHtml(focusId)}">
          <input type="hidden" name="rowVersion" value="${escapeHtml(focus?.rowVersion || 1)}">
          <div class="idp-focus-form-body">
            <label class="idp-form-wide">
              <span>Focus</span>
              <input name="title" value="${escapeHtml(focus?.title || "")}" placeholder="What should the player work on?" required>
            </label>
            <label class="idp-form-wide">
              <span>Focus areas</span>
              <textarea name="description" rows="4" placeholder="Add the coaching details">${escapeHtml(focus?.description || "")}</textarea>
            </label>
            ${renderFocusLevelSelect(detail, focus, initialLevel)}
            <label>
              <span>Category</span>
              <select name="category">${optionList(idpDevelopmentCategories, focus?.category || "Tactical")}</select>
            </label>
            <label>
              <span>Status</span>
              <select name="status">${optionList(statuses, focus?.status || "Active", coachLabel)}</select>
            </label>
            <label>
              <span>Review date</span>
              <input name="reviewDate" type="date" value="${escapeHtml(focus?.reviewDate || "")}">
            </label>
            <label class="idp-form-wide">
              <span>Technical skill (optional)</span>
              <select name="technicalSkillId">
                <option value="" ${!focus?.technicalSkillId ? "selected" : ""}>No skill selected</option>
                ${skillOptions(focus?.technicalSkillId)}
              </select>
            </label>
            <small class="idp-form-wide">Review the focus together in 4–6 weeks. Player Board suggests an exercise two days before IDP training for Main and Supporting focuses.</small>
            ${renderGameModelField(focus, detail.profile)}
            ${nextLevel ? `
              <details class="idp-form-wide idp-focus-management">
                <summary>More actions</summary>
                <div class="idp-focus-management-actions">
                  <button type="button" class="idp-secondary-action" data-idp-archive-focus="${escapeHtml(focusId)}">Archive focus</button>
                </div>
              </details>
            ` : ""}
          </div>
          <footer class="idp-focus-form-footer">
            <p role="alert" tabindex="-1" data-idp-focus-save-error hidden></p>
            <div class="idp-focus-footer-actions">
              ${focusId && focus.status !== "Archived" ? `<button type="button" class="idp-secondary-action"
                data-idp-archive-focus="${escapeHtml(focusId)}" data-idp-archive-next-level="${escapeHtml(nextLevel)}">${nextLevel ? "Archive &amp; add new" : "Archive focus"}</button>` : ""}
              <div class="idp-focus-form-actions">
                <button type="button" class="idp-secondary-action" data-idp-close-action>Cancel</button>
                <button type="submit">Save focus</button>
              </div>
            </div>
          </footer>
        </form>
      </article>
    </section>
  `;
}

function renderFormDialog({ title, playerName, form, className = "", playerMark = "", focusHeading = true }) {
  return `<dialog class="idp-form-dialog ${className}" data-idp-form-dialog aria-labelledby="idp-form-dialog-title">
    <header class="idp-form-dialog-header">
      ${playerMark}
      <div>
        <h2 id="idp-form-dialog-title" tabindex="-1"${focusHeading ? " autofocus" : ""}>${escapeHtml(title)}</h2>
        <p>${escapeHtml(playerName || "Player")}</p>
      </div>
      <button type="button" class="idp-dialog-close" data-idp-close-action aria-label="Close">&times;</button>
    </header>
    ${form}
  </dialog>`;
}

function renderFormDialogFooter(label, disabled = false, hint = "") {
  return `<footer class="idp-form-dialog-footer">
    <p class="idp-form-dialog-error" data-idp-form-dialog-error role="alert" tabindex="-1" hidden></p>
    <div class="idp-form-dialog-actions">
      ${hint}
      <button type="button" class="idp-secondary-action" data-idp-close-action>Cancel</button>
      <button type="submit"${disabled ? " disabled" : ""}>${escapeHtml(label)}</button>
    </div>
  </footer>`;
}

function goalFormValue(value = "") {
  return value === null || value === undefined ? "" : String(value);
}

function renderGoalForm(detail = {}, focus = null, goal = null, mode = "goal", initialRole = "", canShare = false) {
  const goalId = goal?.id || "";
  const isEditing = mode === "edit-goal";
  const preferredRole = mode === "leadership-goal" ? "leadership" : initialRole;
  const selectedRole = goalSlotRole(goal || { goalRole: preferredRole });
  const isLeadership = selectedRole === "leadership";
  const category = goal?.category || focus?.category;
  const selectedCategory = goalCategories.includes(category) ? category : "Tactical";
  const defaultFocusId = !isLeadership && focus?.id && !String(focus.id).startsWith("legacy-focus-") ? focus.id : "";
  const focusId = goal ? goal.focusId || "" : defaultFocusId;
  const target = isEditing ? goal?.targetValue : isLeadership ? 2 : 3;
  const description = `
    <label class="idp-goal-description-field idp-form-wide">
      <span>Why it matters</span>
      <textarea name="description" rows="3" placeholder="What should change in the player's game?">${escapeHtml(goal?.description ?? "")}</textarea>
    </label>
  `;
  const goalContext = `
    <div class="idp-goal-context">
      <label class="idp-goal-role-field">
        <span>Goal type</span>
        <select name="goalRole">${optionList(idpGoalRoles, selectedRole, goalRoleLabel)}</select>
      </label>
      <label class="idp-goal-category-field">
        <span>Category</span>
        <select name="category">${optionList(goalCategories, selectedCategory)}</select>
      </label>
      ${renderFocusSelect(detail, focusId)}
    </div>
  `;
  return `
    <form class="idp-action-form idp-goal-form" data-idp-save-goal>
      <input type="hidden" name="goalId" value="${escapeHtml(goalId)}">
      <input type="hidden" name="rowVersion" value="${escapeHtml(goal?.rowVersion || 1)}">
      <div class="idp-form-dialog-body idp-goal-dialog-body">
        <label class="idp-goal-title-field">
          <span>Goal</span>
          <input name="title" value="${escapeHtml(goal?.title || (isLeadership ? "Own the next on-pitch action" : ""))}" placeholder="Measurable player goal" required>
        </label>
        ${isEditing ? description : ""}
        ${isEditing ? "" : goalContext}
        <section class="idp-goal-tracking" aria-labelledby="idp-goal-tracking-title">
          <h3 id="idp-goal-tracking-title">Tracking</h3>
          <div class="idp-goal-measures">
            <label>
              <span>Metric</span>
              <input name="metricLabel" value="${escapeHtml(goal?.metricLabel || (isLeadership ? "Leadership moments" : "Coach observations"))}" placeholder="Metric label">
            </label>
            <label><span>Target</span><input name="targetValue" type="number" step="0.01" value="${escapeHtml(goalFormValue(target))}"></label>
            <label><span>Cadence</span><select name="cadence">${optionList(idpGoalCadences, goal?.cadence || "weekly", goalMetricLabel)}</select></label>
          </div>
          ${canShare ? renderGoalLogging(goal) : ""}
        </section>
        ${isEditing ? goalContext : ""}
        <details class="idp-goal-more">
          <summary>${isEditing ? "Advanced settings" : "More options"}</summary>
          <div class="idp-goal-extra-fields">
            ${isEditing ? "" : description}
            <label><span>Metric type</span><select name="metricType">${optionList(idpGoalMetricTypes, goal?.metricType || "observation", goalMetricLabel)}</select></label>
            <label><span>Unit</span><input name="unit" value="${escapeHtml(goal?.unit || "")}" placeholder="%, reps, /10"></label>
            <label><span>Baseline</span><input name="baselineValue" type="number" step="0.01" value="${escapeHtml(goalFormValue(goal?.baselineValue))}"></label>
            <label><span>Current</span><input name="currentValue" type="number" step="0.01" value="${escapeHtml(goalFormValue(goal?.currentValue))}"></label>
            <label><span>Due date</span><input name="dueOn" type="date" value="${escapeHtml(goal?.dueOn || "")}"></label>
            <label><span>Status</span><select name="status">${optionList(idpGoalStatuses, goal?.status || "active", goalMetricLabel)}</select></label>
          </div>
        </details>
      </div>
      ${renderFormDialogFooter("Save goal")}
    </form>
  `;
}

function renderGoalCheckinForm(goal = null) {
  if (!goal?.id) {
    return `<div class="idp-form-dialog-body">This goal is no longer available.</div>`;
  }
  const hasBaseline = goalFormValue(goal.baselineValue) !== "";
  const today = new Date();
  const checkinDate = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map((part) => String(part).padStart(2, "0")).join("-");
  return `
    <form class="idp-action-form idp-checkin-form" data-idp-add-goal-checkin>
      <input type="hidden" name="goalId" value="${escapeHtml(goal.id)}">
      <div class="idp-form-dialog-body">
        <section class="idp-checkin-goal" aria-labelledby="idp-checkin-goal-title">
          <h3 id="idp-checkin-goal-title">${escapeHtml(goal.title || "Development goal")}</h3>
          <p id="idp-checkin-metric">${escapeHtml(goal.metricLabel || goalMetricLabel(goal.metricType))}</p>
          <div class="idp-checkin-values${hasBaseline ? " has-baseline" : ""}">
            ${hasBaseline ? `<div class="idp-checkin-baseline">
              <span>Baseline</span>
              <strong>${escapeHtml(formatGoalValue(goal.baselineValue, goal.unit))}</strong>
            </div>` : ""}
            <label>
              <span>Current value${goal.unit ? ` (${escapeHtml(goal.unit)})` : ""}</span>
              <input name="value" type="number" step="0.01" value="${escapeHtml(goalFormValue(goal.currentValue))}" aria-describedby="idp-checkin-metric">
            </label>
            <div class="idp-checkin-target">
              <span>Target</span>
              <strong>${escapeHtml(formatGoalValue(goal.targetValue, goal.unit))}</strong>
            </div>
          </div>
        </section>
        <label>
          <span>Note</span>
          <textarea name="note" rows="3" placeholder="What changed since the last check-in?"></textarea>
        </label>
        <div class="idp-checkin-details">
          <label>
            <span>Date</span>
            <input name="checkinOn" type="date" value="${checkinDate}">
          </label>
          <label>
            <span>Status</span>
            <select name="statusSnapshot">${optionList(idpGoalStatuses, goal.status || "active", goalMetricLabel)}</select>
          </label>
          <label>
            <span>Confidence (1–5)</span>
            <input name="confidence" type="number" min="1" max="5" step="1">
          </label>
        </div>
      </div>
      ${renderFormDialogFooter("Save check-in")}
    </form>
  `;
}

function renderOwnershipForm(detail = {}, focus = null, options = {}) {
  const profile = detail.profile || {};
  const focusId = focus?.id && !String(focus.id).startsWith("legacy-focus-") ? focus.id : "";
  const selectedOwnerId = primaryOwnerId(profile, focus || {});
  return `
    <form class="idp-action-form" data-idp-assign-owner>
      <input type="hidden" name="focusId" value="${escapeHtml(focusId)}">
      <div class="idp-form-dialog-body">
        <label>
          <span>IDP Coach</span>
          <select name="ownerId"${focusId ? ' aria-describedby="idp-assignment-focus-note"' : ""}>${staffSelectOptions(options, selectedOwnerId)}</select>
        </label>
        ${focusId ? '<p class="idp-assignment-note" id="idp-assignment-focus-note">Saving also updates the coach for the selected focus.</p>' : ""}
      </div>
      ${renderFormDialogFooter("Save assignment")}
    </form>
  `;
}

export function renderActionOverlay(state = {}, focus = null, canEdit = false, options = {}) {
  const mode = state.ui?.actionMode || "";
  if (!canEdit || !mode) return "";
  const profile = state.playerDetail?.profile || {};
  if (mode === "position-rating") {
    const role = state.ui.actionDefault;
    if (state.ui.profileView !== "player-profile" || options.conversation?.status !== "ready" || !isPitchRole(role)) return "";
    return renderFormDialog(positionRatingDialog(profile, role, options.conversation.positionRatings, renderFormDialogFooter));
  }
  if (mode === "profile-meeting") {
    if (state.ui.profileView !== "player-profile" || options.conversation?.status !== "ready") return "";
    const firstName = profile.playerName?.trim().split(/\s+/)[0] || "Player";
    const answers = profileAnswers(options.conversation);
    if (answers && state.ui.actionDefault === "date") {
      const { day, tomorrow } = conversationPlan(options.conversation);
      return renderFormDialog({
        title: "Next conversation", playerName: profile.playerName, className: "idp-conversation-date-dialog",
        focusHeading: false, form: `<form class="idp-action-form" data-idp-save-conversation-date>
          <div class="idp-form-dialog-body">
            <label><span>Conversation date</span>
              <input type="date" name="nextConversationDate" min="${tomorrow}" value="${day < tomorrow ? tomorrow : day}" required autofocus>
            </label>
            <small>For coaching staff only. No invitation will be sent.</small>
          </div>
          ${renderFormDialogFooter("Save date")}
        </form>`,
      });
    }
    if (answers && !state.ui.actionDefault) {
      return renderFormDialog({
        title: `Follow-up with ${firstName}`, playerName: profile.playerName, className: "idp-follow-up-dialog",
        focusHeading: false, form: renderFollowUpForm({ ...conversationPlan(options.conversation), firstName }),
      });
    }
    return renderFormDialog({
      title: answers ? "Update profile" : "Start conversation", playerName: profile.playerName, className: "idp-meeting-dialog",
      focusHeading: false, form: renderMeetingForm({ meetings: answers ? [answers] : [] }, firstName),
    });
  }
  if (mode === "conversation") {
    if (state.ui.profileView !== "player-profile" || options.conversation?.status !== "ready") return "";
    return renderFormDialog({
      title: "Conversation notes", playerName: profile.playerName, className: "idp-conversation-dialog",
      focusHeading: false, form: renderConversationForm(options.conversation, renderFormDialogFooter),
    });
  }
  const editingEvidence = mode === "edit-evidence"
    ? (state.playerDetail?.evidence || []).find((item) => item.id === state.ui?.editEvidenceId) || null
    : null;
  const editingGoal = ["edit-goal", "goal-checkin"].includes(mode)
    ? (state.playerDetail?.goals || []).find((item) => item.id === state.ui?.editGoalId) || null
    : null;
  const hasSavedFocus = Boolean(focus?.id && !String(focus.id).startsWith("legacy-focus-"));
  const copy = {
    "new-focus": ["Add development focus"],
    ownership: ["Assign IDP Coach"],
    focus: [hasSavedFocus ? "Edit focus" : "Create focus"],
    goal: ["Create development goal"],
    "edit-goal": ["Edit development goal"],
    "goal-checkin": ["Goal check-in"],
    "leadership-goal": ["Create leadership goal"],
    evidence: ["Add observation"],
    "edit-evidence": ["Edit observation"],
    review: ["Complete review"],
  };
  const [title] = copy[mode] || copy.focus;
  if (mode === "new-focus") {
    const level = state.ui?.actionDefault;
    const levelLabel = Object.hasOwn(focusLevels, level) ? focusLevels[level] : "";
    return renderFocusDialog(levelLabel ? `Add ${levelLabel.toLowerCase()}` : title, null, state.playerDetail, level);
  }
  if (mode === "focus" || !copy[mode]) return renderFocusDialog(title, focus, state.playerDetail);
  if (mode === "ownership") {
    return renderFormDialog({
      title, playerName: profile.playerName, className: "idp-assign-coach-dialog",
      form: renderOwnershipForm(state.playerDetail, focus, options),
    });
  }
  if (["goal", "leadership-goal", "edit-goal"].includes(mode)) {
    const isEditing = mode === "edit-goal";
    return renderFormDialog({
      title, playerName: profile.playerName, className: `idp-goal-dialog${isEditing ? " idp-goal-edit-dialog" : ""}`,
      form: isEditing && !editingGoal?.id
        ? `<div class="idp-form-dialog-body">This goal is no longer available.</div>`
        : renderGoalForm(state.playerDetail, focus, editingGoal, mode, state.ui?.actionDefault, canSharePlayerDevelopment(options)),
    });
  }
  if (mode === "evidence" || mode === "edit-evidence") {
    const missing = mode === "edit-evidence" && !editingEvidence;
    const observationForm = missing
      ? `<div class="idp-form-dialog-body">Observation no longer available.</div>`
      : renderObservationForm(focus, editingEvidence, state.playerDetail, renderFormDialogFooter);
    return renderFormDialog({
      title, playerName: profile.playerName, form: observationForm, className: "idp-observation-dialog",
      playerMark: renderPlayerHeaderMark(profile), focusHeading: missing,
    });
  }
  if (mode === "review") {
    return renderFormDialog({
      title, playerName: profile.playerName, className: "idp-review-dialog",
      form: renderReviewForm(focus, state.playerDetail, renderFormDialogFooter, (id) => resolveStaffName(id, options)),
    });
  }
  return renderFormDialog({
    title, playerName: profile.playerName, className: "idp-checkin-dialog",
    form: renderGoalCheckinForm(editingGoal),
  });
}
