import { icon, pitch } from "./day-identity.mjs";
import { createListener } from "./listening.mjs";
import { meetingConflict, sameFocus } from "./process.mjs";
import { readPriorities } from "./priorities.mjs";
import { prepareConversation } from "./guidance.mjs";
import { avatar, button, displayDate, e, unique } from "./ui.mjs";

function identity(row, meeting) {
  const focus = row.plan.areas.find(a => a.id === meeting.areaId);
  return `<div class="sd-person">${avatar(row.staff)}
    <div><strong>${e(row.staff.name)}</strong>
      <small>${e(focus?.name || "General development")}<span> · </span><time>${displayDate(meeting.date)}</time></small>
    </div></div>`;
}

function lastTimePanel(lastTime, staff) {
  if (!lastTime?.items.length) return "";
  const name = staff.name.trim().split(/\s+/)[0];
  return `<section class="sd-last-time" aria-labelledby="sd-last-heading">
    <div class="sd-line"><h3 id="sd-last-heading">${lastTime.linked ? "Following up" : "Last time"}</h3>
      <small>${displayDate(lastTime.date)}</small></div>
    ${lastTime.items.map(item => {
      const who = item.owner === "Staff" ? name : item.owner === "Me" ? "You" : item.owner;
      const date = item.date && (item.status === "Open" ? "Due " : "") + displayDate(item.date);
      const label = [who, item.status, date].filter(Boolean).join(" · ");
      const marker = item.status === "Completed" ? "✓" : item.status === "Open" ? "○" : "–";
      return `<div class="sd-past-step"><span aria-hidden="true">${marker}</span>
        <div><strong>${e(label)}</strong> ${e(item.text)}</div></div>`;
    }).join("")}
  </section>`;
}

function conversation(model, row, meeting) {
  const { plan, staff } = row;
  const brief = prepareConversation({ plan, staff, meeting, ...model.library, today: model.today, actorId: model.actorId });
  const { lines, lastTime } = brief.followThrough;
  const shown = new Set(lastTime?.items.map(item => item.line));
  const agreements = unique([...lines,
    ...row.open.filter(c => !c.meetingId && sameFocus(c, meeting)).map(c => c.action)]);
  return `<div class="sd-line sd-live-header"><div id="sd-live-title">${identity(row, meeting)}</div>
    <button type="button" data-action="pauseConversation">${icon("pause")}Pause</button></div>
    ${lastTimePanel(lastTime, staff)}
    <div class="sd-prompt">
      ${pitch}
      <div aria-live="polite" aria-atomic="true">
        <div class="sd-progress-line"><span data-question-count></span><span data-progress aria-hidden="true"></span></div>
        <h2 class="sd-live-question"></h2>
      </div>
      <div class="sd-line sd-stepper">
        <button type="button" class="quiet" data-mode="previous">${icon("arrow")}Previous</button>
        <button type="button" class="primary" data-advance data-mode="next">Next question${icon("arrow")}</button>
      </div>
    </div>
    ${agreements.length ? `<details class="sd-agreements"><summary>Previous agreements</summary>
      ${agreements.map(a => `<p${shown.has(a) ? " data-last-line" : ""}>${e(a)}</p>`).join("")}</details>` : ""}`;
}

// Keep navigation and the close action in their own rows throughout
// recording. Only the emphasis and final label change.
function setListening(live, active) {
  live.toggleAttribute("data-listening", active);
  updateNavigation(live, live.querySelector("[data-advance]").hidden);
}

function updateNavigation(live, last) {
  const listening = live.hasAttribute("data-listening");
  const finish = live.closest("form").querySelector("[data-finish]");
  const advance = live.querySelector("[data-advance]");
  const moveFocus = last && advance === live.ownerDocument.activeElement;
  advance.hidden = last;
  advance.className = listening ? "quiet" : "primary";
  finish.className = last || listening ? "primary" : "quiet";
  finish.textContent = last && !listening ? "Agree next steps" : "Finish conversation";
  if (moveFocus) finish.focus({ preventScroll: true });
}

function displayQuestion(live, questions, direction = 0) {
  const position = Number(live.dataset.position || 0) + direction;
  const index = Math.max(0, Math.min(position, questions.length - 1));
  live.dataset.position = String(index);
  live.querySelector("[data-question-count]").textContent = `Question ${index + 1} of ${questions.length}`;
  live.querySelector("[data-progress]").innerHTML = questions.map((_, i) =>
    `<i${i <= index ? ' class="reached"' : ""}></i>`).join("");
  live.querySelector(".sd-live-question").textContent = questions[index];
  const recent = live.querySelector(".sd-last-time");
  if (recent) {
    recent.hidden = index !== 0;
    const history = live.querySelector(".sd-agreements");
    for (const line of history.querySelectorAll("[data-last-line]")) line.hidden = !recent.hidden;
    history.hidden = !history.querySelector("p:not([hidden])");
  }
  const previous = live.querySelector('[data-mode="previous"]');
  const advance = live.closest("form").querySelector("[data-advance]");
  const last = index === questions.length - 1;
  previous.disabled = index === 0;
  updateNavigation(live, last);
  if (direction) {
    if (previous.disabled) advance.focus({ preventScroll: true });
    live.querySelector("[data-question-count]").scrollIntoView({ block: "nearest" });
  }
}

// At spontaneous start we only know the first minute. Check the measured
// interval again on completion, just as the server does before a write.
export function checkSlot(editor, intent = "scheduled") {
  const { el, row, ref } = editor;
  const warning = el.querySelector("[data-slot-warning]");
  if (!warning || !row) return false;
  const f = warning.closest("form").elements;
  const entry = {
    id: ref || "", status: intent === "scheduled" ? "scheduled" : "completed",
    date: f.date.value, time: f.time.value, duration: Number(f.duration.value),
    templateId: f.templateId.value, areaId: f.areaId.value,
  };
  if (editor.clock && intent !== "scheduled") {
    entry.time = editor.clock.time;
    entry.duration = editor.clock.minutes;
  }
  const conflict = !f.cancelMeeting?.checked && entry.date && entry.time && entry.duration &&
    meetingConflict(row.plan.meetings, entry);
  warning.hidden = !conflict;
  warning.replaceChildren();
  if (!conflict) return false;
  const { meeting, message } = conflict;
  const when = displayDate(meeting.date) + " · " + meeting.time;
  warning.innerHTML = `<small>${e(when)} · ${e(message)}</small>` +
    (meeting.status === "scheduled" ? button("openBooked", "Open meeting", meeting.id, "quiet", row.staff.id) : "");
  return true;
}

function bindBooking(editor) {
  const { el, ref } = editor;
  function syncDeadline(changed) {
    const target = el.querySelector("[data-step-due]");
    if (!target) return;
    const f = target.closest("form").elements;
    const book = el.querySelector("[data-book-next]");
    const slot = editor.listener?.slot;
    if (changed === book) {
      editor.customNext = true;
      const suggested = book.checked && slot && !book.dataset.previous;
      editor.assistantSlot = Boolean(suggested);
      if (suggested) f.nextTime.dataset.chosen = slot.time;
      const fallback = editor.listener?.reviewing ? "" : book.dataset.suggestedDate;
      f.nextDate.value = book.checked ? book.dataset.previous || slot?.date || fallback || "" : "";
    }
    const next = f.nextDate.value;
    if (next) book.dataset.previous = next;
    else if (!changed) delete book.dataset.previous;
    if (!changed || (changed === f.nextDate && !f.nextDate.validity.badInput)) book.checked = Boolean(next);
    const steps = f.theirStep.value.trim() || f.myStep.value.trim();
    el.querySelector("[data-next-slot]").hidden = !book.checked;
    target.hidden = f.stepDue.disabled = Boolean(book.checked || !steps);
    const finish = el.querySelector("[name=finish]");
    const hint = el.querySelector("[data-booking]");
    const existing = editor.row.scheduled.find(m => m.id !== ref && m.date === next && sameFocus(m, { areaId: f.areaId.value }));
    const offer = slot && !book.checked && !book.dataset.previous;
    const saved = offer && editor.row.scheduled.find(m => m.id !== ref && m.date === slot.date && sameFocus(m, { areaId: f.areaId.value }));
    el.querySelector("[data-book-label]").textContent = existing ? "Use existing booking" :
      offer ? (saved ? "Use existing booking" : "Next conversation") + " · " + displayDate(slot.date) + " · " + (saved?.time || slot.time) :
      editor.listener?.reviewing ? "Next conversation" : "Book the next conversation";
    const time = f.nextTime;
    const corrected = el.querySelector(".sd-booking-correction");
    time.disabled = !book.checked || Boolean(existing);
    // Keep a hand-picked time when toggling booking or passing through an occupied date.
    if (changed === time) time.dataset.chosen = time.value;
    else time.value = existing?.time ?? time.dataset.chosen ?? (corrected ? "" : f.time.value);
    finish.textContent = editor.listener?.reviewing ? "Approve & save" : book.checked ? "Complete conversation" : "Complete without booking";
    if (!book.checked) {
      hint.textContent = editor.row.scheduled.some(m => m.id !== ref) ? "Existing bookings stay unchanged." : "";
    } else if (!next) {
      hint.textContent = "Choose a date for the next conversation.";
    } else {
      hint.textContent = [existing && "Already scheduled.", steps && "Steps are due on this date."].filter(Boolean).join(" ");
    }
    hint.hidden = !hint.textContent;
    if (changed === book && book.checked && !next) f.nextDate.focus();
  }
  editor.syncDeadline = syncDeadline;
  el.addEventListener("input", ({ target }) => {
    if (target.matches("[data-book-next]") || ["nextDate", "nextTime"].includes(target.name)) {
      if (editor.assistantSlot && target.matches("[data-book-next]") && !target.checked) {
        delete target.dataset.previous;
        delete target.form.elements.nextTime.dataset.chosen;
      }
      // Editing only the hour does not confirm a suggested day after a correction.
      if (target.name !== "nextTime") editor.assistantSlot = false;
      editor.customNext = true;
    }
    if (target.matches("[data-book-next]") || ["theirStep", "myStep", "nextDate", "nextTime", "areaId", "time"].includes(target.name)) {
      syncDeadline(target);
    }
  });
  el.addEventListener("submit", event => {
    if (event.submitter?.name !== "finish" || !el.querySelector("[data-book-next]")?.checked) return;
    const { date, nextDate, nextTime } = event.target.elements;
    const dateValid = nextDate.value && nextDate.value > date.value;
    if (dateValid && (nextTime.disabled || nextTime.value)) return;
    event.preventDefault();
    event.stopPropagation();
    const hint = el.querySelector("[data-booking]");
    hint.hidden = false;
    hint.textContent = dateValid ? "Choose a time for the next conversation." :
      nextDate.value ? "Choose a date after this meeting." : "Choose a date or uncheck the booking option.";
    (dateValid ? nextTime : nextDate).focus();
  });
  syncDeadline();
}

// Count only time in a spontaneous conversation, excluding pauses,
// speech processing, preparation and final review.
function startClock(editor, form, today) {
  if ((editor.ref && editor.ref !== "new") || editor.customTiming || form.elements.date.value !== today) return;
  const clock = editor.clock ??= {
    time: new Date().toTimeString().slice(0, 5), elapsed: 0, since: null,
    start() { this.since ??= Date.now(); },
    stop() {
      if (this.since === null) return;
      this.elapsed += Math.max(0, Date.now() - this.since);
      this.since = null;
    },
    get minutes() { return Math.max(1, Math.round(this.elapsed / 60000)); },
  };
  form.elements.time.value = clock.time;
  clock.start();
}

// Reuse the same form, notes and question position across the conversation and its close.
export function bindConversation(editor, model, launch) {
  const { el, ref } = editor;
  bindBooking(editor);
  function toggle(mode) {
    const live = el.querySelector("[data-live-view]");
    if (!live) return;
    const form = live.closest("form");
    const start = mode === "start";
    if (start && !el.classList.contains("sd-closing")) {
      startClock(editor, form, model.today);
      if (checkSlot(editor, "start")) {
        editor.clock = null;
        el.querySelector("[data-booking-settings]").open = true;
        form.elements.time.focus();
        return;
      }
    } else if (start) editor.clock?.start();
    const meeting = { ...Object.fromEntries(new FormData(form)), id: ref };
    if (start) {
      live.innerHTML = conversation(model, editor.row, meeting);
      displayQuestion(live, readPriorities(el));
      if (editor.row?.staff.canManage) {
        editor.listener ??= createListener(editor, model, setListening);
        live.append(editor.listener.panel);
        editor.stopSpeech = () => {
          editor.listener?.destroy();
          editor.listener = null;
        };
      }
    }
    el.classList.remove("sd-closing");
    el.classList.toggle("sd-in-session", start);
    el.setAttribute("aria-labelledby", start ? "sd-live-title" : "sd-editor-title");
    live.hidden = !start;
    el.querySelector("[data-live-actions]").hidden = !start;
    if (start) {
      el.scrollTop = 0;
      el.querySelector("[data-advance]:not([hidden]), [data-finish]").focus({ preventScroll: true });
    } else if (mode === "finish") {
      const outcome = el.querySelector("[data-outcome]");
      outcome.open = true;
      if (!meeting.date || meeting.date > model.today) {
        el.querySelector("[data-booking-settings]").open = true;
        el.querySelector("[data-error]").textContent = "This booking is in the future. Check the date before completing the meeting.";
        form.elements.date.focus();
        return;
      }
      el.classList.add("sd-closing");
      editor.listener?.review();
      editor.syncDeadline();
      el.setAttribute("aria-labelledby", "sd-agreement-title");
      const person = el.querySelector("[data-close-person]");
      person.innerHTML = identity(editor.row, meeting);
      if (editor.clock) {
        person.querySelector("small").textContent += ` · ${editor.clock.time} · ${editor.clock.minutes} min`;
      }
      el.scrollTop = 0;
      el.querySelector(".sd-close-heading button").focus({ preventScroll: true });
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
    if (!control || control.form.inert) return;
    const { mode } = control.dataset;
    if (mode === "finish" || mode === "back") editor.clock?.stop();
    if (mode === "previous" || mode === "next") {
      displayQuestion(el.querySelector("[data-live-view]"), readPriorities(el), mode === "next" ? 1 : -1);
    } else if (mode === "finish" && editor.listener) {
      const listener = editor.listener;
      listener.stop().then(ready => {
        if (!el.open || !el.isConnected || editor.listener !== listener || !el.classList.contains("sd-in-session")) return;
        if (ready) toggle(mode);
        else editor.clock?.start();
      });
    } else {
      if (mode === "back") editor.listener?.interrupt();
      toggle(mode);
      editor.syncDeadline();
    }
  });
  el.addEventListener("cancel", event => {
    if (!el.matches(".sd-in-session, .sd-closing")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (el.querySelector("form").inert) return;
    if (el.classList.contains("sd-closing")) {
      toggle("start");
      editor.syncDeadline();
    }
    else el.querySelector("[data-action=pauseConversation]").click();
  });
  if (launch) toggle("start");
}
