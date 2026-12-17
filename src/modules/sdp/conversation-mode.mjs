import { sameFocus } from "./process.mjs";
import { readPriorities } from "./priorities.mjs";
import { prepareConversation } from "./guidance.mjs";
import { avatar, displayDate, e, unique } from "./ui.mjs";

function conversation(model, row, meeting, questions) {
  const { plan, staff } = row;
  const brief = prepareConversation({ plan, staff, meeting, ...model.library, today: model.today, actorId: model.actorId });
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
  function syncDeadline() {
    const target = el.querySelector("[data-step-due]");
    if (!target) return;
    const f = target.closest("form").elements;
    const next = f.nextDate.value;
    const steps = f.theirStep.value.trim() || f.myStep.value.trim();
    target.hidden = f.stepDue.disabled = Boolean(next || !steps);
    const finish = el.querySelector("[name=finish]");
    const hint = el.querySelector("[data-booking]");
    if (!next) {
      finish.textContent = "Complete without booking";
      hint.textContent = steps ? "Choose a due date for the steps." : "No follow-up will be booked.";
      return;
    }
    const date = displayDate(next);
    const existing = editor.row.scheduled.some(m => m.id !== ref && m.date === next && sameFocus(m, { areaId: f.areaId.value }));
    finish.textContent = existing ? "Complete · next meeting " + date : "Complete & book next meeting · " + date;
    hint.textContent = (existing ? "Already scheduled. " : "") +
      (steps ? "Steps are due on this date. " : "") + "Clear the date to skip booking.";
  }
  editor.syncDeadline = syncDeadline;
  const syncChanged = ({ target }) => {
    if (["theirStep", "myStep", "nextDate", "areaId"].includes(target.name)) syncDeadline();
  };
  el.addEventListener("input", syncChanged);
  el.addEventListener("change", syncChanged);
  syncDeadline();
  function toggle(mode) {
    const live = el.querySelector("[data-live-view]");
    if (!live) return;
    const form = live.closest("form");
    const start = mode === "start";
    if (start) {
      const meeting = { ...Object.fromEntries(new FormData(form)), id: ref };
      live.innerHTML = conversation(model, editor.row, meeting, readPriorities(el));
    }
    el.classList.remove("sd-closing");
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
      if (!form.elements.date.value || form.elements.date.value > model.today) {
        el.querySelector("[data-booking-settings]").open = true;
        el.querySelector("[data-error]").textContent = "This booking is in the future. Check the date before completing the meeting.";
        form.elements.date.focus();
        return;
      }
      el.classList.add("sd-closing");
      el.querySelector("#sd-editor-title").textContent = "Finish conversation";
      el.scrollTop = 0;
      form.elements.discovery.focus({ preventScroll: true });
    } else {
      el.querySelector("[data-outcome]").open = false;
      el.querySelector("[data-conversation]").open = true;
      el.querySelector("#sd-editor-title").textContent = "Prepare Conversation";
      el.querySelector("[data-conversation] > summary").textContent = "Questions & guide";
      el.querySelector("footer [data-mode=start]").focus({ preventScroll: true });
      el.scrollTop = 0;
    }
  }
  el.addEventListener("click", event => {
    const control = event.target.closest("[data-mode]");
    if (control && !control.form.inert) toggle(control.dataset.mode);
  });
  el.addEventListener("cancel", event => {
    if (!el.matches(".sd-in-session, .sd-closing")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    toggle("back");
  });
  if (launch) toggle("start");
}
