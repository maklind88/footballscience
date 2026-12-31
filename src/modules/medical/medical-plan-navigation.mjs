import { showPlanDays } from "./medical-plan-window.mjs";
import { mountRtpProgram } from "./medical-plan-program-renderer.mjs";

const sections = [
  ["medicalPlanInjury", "Injury &amp; dates", "Medical plan"],
  ["medicalPlanAvailability", "Availability"],
  ["medicalPlanReview", "Review plan"],
  ["medicalPlanNotes", "Notes &amp; sharing", "Optional"],
  ["medicalPlanRtp", "RTP program"],
  ["medicalPlanClearance", "Clearance", "Saved records"],
  ["medicalSavedPlans", "Saved plans"],
];

export function renderPlanNavigation() {
  return `<nav class="medical-plan-jumps" aria-label="Medical plan sections">
    <label><span>Section</span>
      <select aria-label="Medical plan section">
        ${sections.map(([target, label, group], index) =>
          `${group ? (index ? "</optgroup>" : "") + '<optgroup label="' + group + '">' : ""}<option value="${target}">${label}</option>`
        ).join("")}</optgroup>
      </select>
    </label>
    ${sections.map(([target, label, group], index) => `
      ${group ? "<strong>" + group + "</strong>" : ""}
      <button type="button" data-medical-plan-jump aria-controls="${target}">
        ${index < 3 ? `<i aria-hidden="true" data-step="${index + 1}"></i>` : ""}${label}</button>`).join("")}
  </nav>`;
}

function describePlan(form) {
  const fields = form.elements;
  const date = field => field.valueAsDate?.toLocaleDateString("en-GB", {
    timeZone: "UTC", day: "numeric", month: "short", year: "numeric",
  });
  const label = field => field.selectedOptions[0]?.textContent.trim();
  const reason = [fields.injuryType.value.trim(), fields.bodyArea.value.trim()].filter(Boolean).join(" / ");
  const unit = label(fields.durationUnit).toLowerCase();
  const duration = fields.duration.value + " " + (fields.duration.value === "1" ? unit.replace(/s$/, "") : unit);
  const review = date(fields.reviewDate);
  const coach = fields.coachNote.value.trim();
  const sharing = fields.shareWithCoach.checked
    ? (coach ? "For coaches: " + coach : "Sharing enabled, no coach note")
    : "No note shared with coaches";
  const hasNotes = fields.phase.value.trim() || fields.comment.value.trim();
  const hasProgram = [...form.querySelectorAll('textarea[name^="rtpProgram"]')].some(field => field.value.trim());
  const values = {
    medicalPlanInjury: reason + "\n" + date(fields.startDate) + " \u2013 " + date(fields.endDate) + " \u00b7 " + duration,
    medicalPlanAvailability: [label(fields.status), label(fields.participation), label(fields.rtpPhase)].join(" \u00b7 ")
      + "\n" + (review ? "Review on " + review : "No review scheduled"),
    medicalPlanNotes: (hasNotes ? "Private notes added\n" : "") + sharing,
    medicalPlanRtp: fields.rtpLibraryProfileName.value || (hasProgram ? "Custom program" : "Add program (optional)"),
  };
  form.querySelectorAll("[data-plan-value]").forEach(node => { node.textContent = values[node.dataset.planValue]; });
}

// Switch panels in place: the original form remains the sole source for the draft and submission.
export function mountPlanNavigation(panel, previousPanel, savedForPlayer) {
  const form = panel?.querySelector?.("#medicalInjuryPlanForm");
  if (!form) return;
  const scroll = panel.querySelector(".medical-plan-scroll");
  const menu = panel.querySelector(".medical-plan-jumps select");
  const main = scroll.querySelector(".medical-modal-main");
  const records = scroll.querySelector(".medical-modal-side");
  const next = form.querySelector("[data-plan-next]");
  const progress = form.querySelector("[data-plan-step]");
  showPlanDays(form);
  mountRtpProgram(form);
  const back = form.querySelector("[data-plan-back]");
  const submit = form.querySelector('[type="submit"]');
  const links = [...panel.querySelectorAll(".medical-plan-jumps button")].map(button => ({
    button, target: scroll.querySelector("#" + button.getAttribute("aria-controls")),
  }));
  const previous = previousPanel?.querySelector("#medicalInjuryPlanForm");
  const sameDraft = previous?.elements.playerId.value === form.elements.playerId.value
    && previous.elements.planId.value === form.elements.planId.value;
  const requested = panel.querySelector("[data-medical-rtp-focus-target], [data-medical-rtp-focus-row]");
  const focused = requested && links.find(({ target }) => target.contains(requested));
  const initial = focused?.target.id || (savedForPlayer === form.elements.playerId.value && "medicalSavedPlans")
    || (sameDraft && previousPanel.dataset.planSection) || "medicalPlanInjury";

  function show(id, focus = true) {
    const section = links.find(({ target }) => target.id === id)?.target;
    if (!section) return;
    const reviewing = id === "medicalPlanReview";
    // A central refresh must never trigger browser validation or interrupt typing.
    if (reviewing && focus && !form.reportValidity()) {
      menu.value = panel.dataset.planSection;
      return;
    }
    panel.dataset.planSection = menu.value = id;
    const step = menu.selectedIndex + 1;
    menu.previousElementSibling.textContent = step <= 3 ? "Step " + step + " of 3" : "Section";
    progress.textContent = step <= 3 ? menu.previousElementSibling.textContent : "";
    main.hidden = !main.contains(section);
    records.hidden = !main.hidden;
    records.querySelector(":scope > .medical-plan-return").hidden = id !== "medicalPlanClearance";
    for (const { button, target } of links) {
      target.hidden = target !== section;
      if (target === section) button.setAttribute("aria-current", "location");
      else button.removeAttribute("aria-current");
    }
    if (section.tagName === "DETAILS") section.open = true;
    if (reviewing) describePlan(form);
    form.querySelector("[data-plan-context]").textContent = form.elements.injuryType.value;
    const first = id === "medicalPlanInjury";
    back.hidden = !["medicalPlanAvailability", "medicalPlanReview"].includes(id);
    next.hidden = reviewing;
    next.textContent = first ? "Next: Availability" : "Review plan";
    // A hidden submit button can still be activated by Enter in a text field.
    submit.hidden = !reviewing;
    submit.disabled = !reviewing || form.elements.injuryType.disabled;
    scroll.scrollTop = 0;
    if (focus) {
      section.tabIndex = -1;
      section.focus({ preventScroll: true });
      scroll.ownerDocument.defaultView.footballScienceOverlayStability?.capture?.(scroll);
    }
  }
  form.addEventListener("invalid", event => {
    const destination = links.find(({ target }) => target.contains(event.target));
    if (destination?.target.hidden && event.target === form.querySelector(":invalid")) show(destination.target.id);
  }, true);
  back.addEventListener("click", () => show(menu.value === "medicalPlanReview" ? "medicalPlanAvailability" : "medicalPlanInjury"));
  next.addEventListener("click", () => {
    if (menu.value !== "medicalPlanInjury") show("medicalPlanReview");
    else if (form.reportValidity()) show("medicalPlanAvailability");
  });
  panel.addEventListener("click", event => {
    // Reopening this same plan must not reload its saved values over a live draft.
    const edit = event.target.closest("#medicalSavedPlans [data-medical-edit-injury-plan]");
    if (edit && edit.dataset.medicalEditInjuryPlan === form.elements.planId.value) {
      event.stopPropagation();
      if (edit.dataset.medicalRtpFocus === "review-date") {
        show("medicalPlanAvailability");
        form.elements.reviewDate.focus();
      } else show("medicalPlanInjury");
      return;
    }
    const jump = event.target.closest("[data-medical-plan-jump]");
    if (jump) show(jump.getAttribute("aria-controls"));
  });
  menu.addEventListener("change", () => show(menu.value));
  show(initial, false);
}
