const sections = [
  ["medicalPlanEditor", "Injury &amp; dates"],
  ["medicalPlanAvailability", "Availability"],
  ["medicalPlanNotes", "Notes &amp; sharing"],
  ["medicalPlanRtp", "RTP program"],
  ["medicalPlanClearance", "Clearance"],
  ["medicalSavedPlans", "Saved plans"],
];

export function renderPlanNavigation() {
  return `<nav class="medical-plan-jumps" aria-label="Medical plan sections">
    <label>Section
      <select aria-label="Medical plan section">
        ${sections.map(([target, label]) => `<option value="${target}">${label}</option>`).join("")}
      </select>
    </label>
    ${sections.map(([target, label], index) => `
      ${index === 0 ? "<strong>Plan details</strong>" : index === 4 ? "<strong>Saved records</strong>" : ""}
      <button type="button" data-medical-plan-jump aria-controls="${target}"${index === 0 ? ' aria-current="location"' : ""}>${label}</button>`).join("")}
  </nav>`;
}

// Keep the forms mounted when moving between sections so jumping never resets a draft.
export function mountPlanNavigation(panel) {
  const scroll = panel?.querySelector?.(".medical-plan-scroll");
  if (!scroll) return;
  const menu = panel.querySelector(".medical-plan-jumps select");
  const links = [...panel.querySelectorAll(".medical-plan-jumps button")].map(button => ({
    button, target: scroll.querySelector("#" + button.getAttribute("aria-controls")),
  })).filter(link => link.target);
  let current = links[0];
  let jumpPosition;
  function markCurrent(link) {
    if (!link || link === current) return;
    current.button.removeAttribute("aria-current");
    link.button.setAttribute("aria-current", "location");
    menu.value = link.target.id;
    current = link;
  }
  function jumpTo(id) {
    const link = links.find(item => item.target.id === id);
    if (!link) return;
    const section = link.target;
    if (section.tagName === "DETAILS") section.open = true;
    section.tabIndex = -1;
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: "start", behavior: "instant" });
    // Record the destination before the platform restores the previous focus position.
    scroll.ownerDocument.defaultView.footballScienceOverlayStability?.capture?.(scroll);
    jumpPosition = scroll.scrollTop;
    markCurrent(link);
  }
  function updateLocation() {
    // Short final sections can share the same scroll position.
    if (scroll.scrollTop === jumpPosition) return;
    jumpPosition = undefined;
    const start = scroll.getBoundingClientRect().top + Math.min(64, scroll.clientHeight / 4);
    const atEnd = scroll.scrollTop > 0 && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 1;
    const next = atEnd ? links.at(-1) : links.findLast(link => link.target.getBoundingClientRect().top <= start) || links[0];
    markCurrent(next);
  }
  panel.addEventListener("click", event => {
    const jump = event.target.closest("[data-medical-plan-jump]");
    if (jump) jumpTo(jump.getAttribute("aria-controls"));
  });
  menu.addEventListener("change", () => jumpTo(menu.value));
  scroll.addEventListener("scroll", updateLocation, { passive: true });
}
