import { activeFocusStatuses } from "./domain/idp-focus-selection.mjs";
import { renderFormFocus, renderFocusSelect } from "./idp-focus-controls.mjs";

const decisions = new Map([["continue", "Continue"], ["adjust", "Adjust"], ["complete", "Complete"]]);
const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

function dateLabel(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? dateFormatter.format(time) : "";
}

function escape(value = "") {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function reviewContext(detail, focusId) {
  const playerId = detail.profile?.playerId;
  const matches = (item) => focusId && item?.focusId === focusId && (!playerId || !item.playerId || item.playerId === playerId)
    && !item.deletedAt && !item.deleted_at && item.status !== "archived";
  const recentFirst = (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
  const previous = (detail.reviews || []).filter(matches).sort(recentFirst)[0];
  const since = Date.parse(previous?.createdAt);
  const observations = (detail.evidence || [])
    .filter((item) => matches(item) && (!Number.isFinite(since) || Date.parse(item.createdAt) > since))
    .sort(recentFirst);
  return { previous, observations };
}

function renderContext(detail, focus, selectedId, coach) {
  const { previous, observations } = reviewContext(detail, focus.id);
  const decision = decisions.get(previous?.decision);
  const count = observations.length;
  const label = `${count} observation${count === 1 ? "" : "s"}`;
  const context = previous ? `${label} since ${dateLabel(previous.createdAt) || "the last review"}` : label;
  const note = (item) => `<li><strong>${escape(item.evidenceType || "Observation")}</strong>
    ${dateLabel(item.createdAt)}<p>${escape(item.note || "Observation logged")}</p></li>`;
  return `<section class="idp-review-context" data-review-focus="${escape(focus.id)}"
    data-review-date="${escape(focus.reviewDate)}" ${focus.id === selectedId ? "" : "hidden"}>
    <div class="idp-review-context-head"><strong>${context}</strong>
      ${coach ? `<span>Coach · ${escape(coach)}</span>` : ""}</div>
    ${previous && (decision || previous.nextAction) ? `<p>Last review · ${[decision, escape(previous.nextAction)].filter(Boolean).join(" · ")}</p>` : ""}
    ${count ? `<ul>${note(observations[0])}</ul>` : ""}
    ${count > 1 ? `<details><summary>Show ${count - 1} more</summary>
      <ul>${observations.slice(1).map(note).join("")}</ul></details>` : ""}
  </section>`;
}

export function renderReviewForm(focus, detail, footer, coachName) {
  const focuses = (detail.focuses || []).filter((item) => item.id && !item.id.startsWith("legacy-") && activeFocusStatuses.includes(item.status));
  const focusId = focuses.find((item) => item.id === focus?.id)?.id || "";
  const picker = focusId ? renderFormFocus({ focuses }, focusId)
    : focuses.length ? renderFocusSelect({ focuses }, "", { required: true })
      : '<p class="idp-form-note">Add an active focus before completing a review.</p>';
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  return `
    <form class="idp-action-form" data-idp-complete-review>
      <div class="idp-form-dialog-body">
        ${picker}
        <div aria-live="polite">
          ${focuses.map((item) => renderContext(detail, item, focusId, coachName(item.ownerId || detail.profile?.ownerId))).join("")}
        </div>
        <div class="idp-review-notes">
          <label>
            <span>Progress</span>
            <textarea name="progressSummary" maxlength="1200" rows="3" placeholder="What has improved, and what still needs work?"></textarea>
          </label>
          <label>
            <span>Observation summary</span>
            <textarea name="evidenceSummary" maxlength="1200" rows="3" placeholder="Which training or match moments support the review?"></textarea>
          </label>
        </div>
        <div class="idp-review-plan">
          <fieldset>
            <legend>Decision</legend>
            <div>${[...decisions].map(([value, label]) => `<label>
              <input type="radio" name="decision" value="${value}" ${value === "continue" ? "checked" : ""}>
              <span>${label}</span></label>`).join("")}</div>
          </fieldset>
          <label><span>Follow-up date</span>
            <input type="date" name="followUpOn" min="${tomorrow}">
          </label>
        </div>
        <label class="idp-review-next-action">
          <span>Next action</span>
          <input name="nextAction" maxlength="180" placeholder="What should the player work on next?">
        </label>
        <p class="idp-form-note" data-review-impact aria-live="polite"></p>
      </div>
      ${footer("Complete review", !focuses.length)}
    </form>
  `;
}

export function mountReviewForm(dialog) {
  const form = dialog.querySelector("[data-idp-complete-review]");
  if (!form?.elements.focusId) return;
  const { focusId, decision, followUpOn, nextAction } = form.elements;
  const impact = form.querySelector("[data-review-impact]");
  const submit = form.querySelector('[type="submit"]');
  const updateFocus = () => {
    let date = "";
    for (const row of form.querySelectorAll("[data-review-focus]")) {
      row.hidden = row.dataset.reviewFocus !== focusId.value;
      if (!row.hidden) date = row.dataset.reviewDate;
    }
    followUpOn.value = date >= followUpOn.min ? date : "";
  };
  const updateDecision = () => {
    const complete = decision.value === "complete";
    nextAction.required = decision.value === "adjust";
    nextAction.placeholder = complete ? "What comes next?" : nextAction.required
      ? "Describe what should change." : "What should the player work on next?";
    followUpOn.disabled = complete;
    followUpOn.closest("label").hidden = complete;
    submit.textContent = complete ? "Complete focus" : "Complete review";
    impact.textContent = complete
      ? "This moves the focus to Previous focuses and hides it and any dependent items in the Player App."
      : "Staff only. Share the focus separately to update the player’s next step.";
  };
  focusId.addEventListener("change", updateFocus);
  for (const radio of decision) radio.addEventListener("change", updateDecision);
  updateFocus();
  updateDecision();
}

export function reviewHistoryRows(review, focus) {
  return [
    { label: "Focus", value: review.focusTitle || focus?.title },
    { label: "Decision", value: decisions.get(review.decision) },
    { label: "Progress", value: review.progressSummary },
    { label: "Observations", value: review.evidenceSummary },
    { label: "Next action", value: review.nextAction },
    { label: "Follow-up", value: dateLabel(review.followUpOn) },
  ].filter((row) => row.value);
}

// A review is authoritative even if its milestone could not be written.
export function reviewMilestones(milestones = [], reviews = []) {
  const byId = new Map(reviews.filter((review) => review.id).map((review) => [review.id, review]));
  const entries = milestones.filter(Boolean).map((milestone) => {
    if (milestone.milestoneType !== "First Review Completed") return milestone;
    const review = byId.get(milestone.sourceId);
    if (!review || (milestone.focusId && review.focusId !== milestone.focusId)) return milestone;
    byId.delete(review.id);
    return { ...milestone, review };
  });
  for (const review of byId.values()) {
    entries.push({ title: "Review completed", createdBy: review.createdBy, createdAt: review.createdAt, review });
  }
  return entries;
}
