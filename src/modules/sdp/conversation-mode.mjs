import { prepareConversation } from "./guidance.mjs";
import { avatar, displayDate, e, unique } from "./ui.mjs";

function conversation(model, row, meeting) {
  const { plan, staff } = row;
  const brief = prepareConversation({ plan, staff, meeting, ...model.library, today: model.today, actorId: model.actorId });
  const questions = unique([brief.questionsToRevisit.find(q => q.endsWith("?")), ...brief.questions]).slice(0, 3);
  const focus = plan.areas.find(a => a.id === meeting.areaId);
  const agreements = unique([...brief.agreements, ...row.open.filter(c =>
    !meeting.areaId || c.areaId === meeting.areaId).map(c => c.action)]);
  return `<div class="sd-line"><div class="sd-person">${avatar(staff)}
    <div><h2 id="sd-live-title">${e(staff.name)}</h2><small>${e(focus?.name || "General development")} · ${displayDate(meeting.date)}</small></div></div>
    <button type="button" class="quiet" data-mode="back">Back to preparation</button></div>
    <ol class="sd-live-questions">${questions.map(q => `<li>${e(q)}</li>`).join("")}</ol>
    <div class="sd-agreements"><small>${agreements.length ? "Previous agreements" : "First step"}</small>
      ${agreements.slice(0, 2).map(a => `<p>${e(a)}</p>`).join("") || "<p>Agree together on one step to try.</p>"}
      ${agreements.length > 2 ? `<details><summary>${agreements.length - 2} more</summary>${agreements.slice(2).map(a =>
        `<p>${e(a)}</p>`).join("")}</details>` : ""}</div>`;
}

// Reuse the same form and notes field throughout. Changing mode never writes a draft.
export function bindConversation(editor, model, launch) {
  const { el, ref } = editor;
  function toggle(mode) {
    const live = el.querySelector("[data-live-view]");
    if (!live) return;
    const form = live.closest("form");
    const start = mode === "start";
    if (start) {
      const meeting = { ...Object.fromEntries(new FormData(form)), id: ref };
      live.innerHTML = conversation(model, editor.row, meeting);
    }
    el.classList.toggle("sd-in-session", start);
    el.setAttribute("aria-labelledby", start ? "sd-live-title" : "sd-editor-title");
    live.hidden = !start;
    el.querySelector("[data-mode=finish]").hidden = !start;
    if (start) {
      el.scrollTop = 0;
      form.elements.notes.focus({ preventScroll: true });
    } else if (mode === "finish") {
      const outcome = el.querySelector("[data-outcome]");
      outcome.open = true;
      if (form.elements.date.value > model.today) {
        el.querySelector("[data-error]").textContent = "This booking is in the future. Check the date before completing the meeting.";
        form.elements.date.focus();
        return;
      }
      outcome.querySelector("textarea").focus({ preventScroll: true });
      outcome.scrollIntoView({ block: "start" });
    } else {
      el.querySelector("[data-mode=start]").focus();
    }
  }
  el.addEventListener("click", event => {
    const control = event.target.closest("[data-mode]");
    if (control && !control.form.inert) toggle(control.dataset.mode);
  });
  el.addEventListener("cancel", event => {
    if (!el.classList.contains("sd-in-session")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    toggle("back");
  });
  if (launch) toggle("start");
}
