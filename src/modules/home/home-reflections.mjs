import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";
import { homeIcon as icon } from "./home-icons.mjs";

const prompts = [
  ["worked", "What worked well?"],
  ["adjust", "What would you change?"],
  ["next", "What should we focus on next time?"],
];
const trainingDay = new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});
const writtenAt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/New_York",
});
const reviewStatus = new Map([
  ["pending", "Pending"], ["same", "As planned"], ["adjusted", "Adjusted"], ["cancelled", "Cancelled"],
]);

function context({ notes = [], plan }) {
  const tags = (label, values) => values?.length
    ? `<dt>${label}</dt><dd>${values.map(esc).join(" · ")}</dd>` : "";
  const tactical = plan && reviewStatus.has(plan.status) && (plan.planned?.length || plan.delivered?.length)
    ? `<details><summary>${icon("cycle")}Planned vs delivered<small>${reviewStatus.get(plan.status)}</small>${icon("down")}</summary>
        <dl>${tags("Planned", plan.planned)}${tags("Delivered", plan.delivered)}</dl></details>` : "";
  const exercises = notes.length
    ? `<details><summary>${icon("pitch")}Exercise notes<small>${notes.length}</small>${icon("down")}</summary>
        <dl>${notes.map(({ label, note }) => `<dt>${esc(label)}</dt><dd>${esc(note)}</dd>`).join("")}</dl></details>` : "";
  return tactical || exercises ? `<section class="reflection-context" aria-label="Training context">${tactical}${exercises}</section>` : "";
}

function history(entries, expand) {
  if (!entries.length) return "";
  return `<section class="reflection-history" aria-label="Saved reflections">
    ${entries.map((entry, index) => `<details${expand && !index ? " open" : ""}>
      <summary>${icon("staff")}${entry.mine ? "You" : "Coaching staff"}
        <small>${writtenAt.format(entry.at)}</small>${icon("down")}</summary>
      <dl>${prompts.map(([key, question]) => `<dt>${question}</dt><dd>${esc(entry[key])}</dd>`).join("")}</dl>
    </details>`).join("")}
  </section>`;
}

function renderDay(data, draft, saved) {
  const editing = !data.entries.length || Boolean(draft);
  return `<label class="reflection-day">${icon("cal")}
    <select aria-label="Training day" name="date">
      ${data.days.map(day => `<option value="${esc(day.date)}"${day.date === data.date ? " selected" : ""}>
        ${trainingDay.format(new Date(day.date))}${day.saved ? " · Saved" : ""}
      </option>`).join("")}
    </select>${icon("down")}
  </label>
  <div class="reflection-content">
    ${saved ? `<p class="reflection-success" role="status">${icon("check")}Reflection saved</p>` : ""}
    ${editing ? `<form id="homeReflectionForm" autocomplete="off">
      ${prompts.map(([key, question]) => `<label>${question}
        <textarea name="${key}" rows="2" maxlength="1500" required></textarea>
      </label>`).join("")}
    </form>` : ""}
    ${history(data.entries, !editing || Boolean(draft))}
    ${context(data)}
  </div>
  <footer>
    <span role="status" data-message></span>
    ${editing ? '<button type="submit" form="homeReflectionForm">Save reflection</button>'
      : '<button type="button" data-add>Add reflection</button>'}
  </footer>`;
}

export function createHomeReflections({ doc, request, onSaved }) {
  const dialog = doc.createElement("dialog");
  dialog.className = "home-reflections";
  dialog.setAttribute("aria-labelledby", "homeReflectionsTitle");
  dialog.innerHTML = `<header><span>${icon("pitch")}</span>
    <div><h2 id="homeReflectionsTitle">Training reflections</h2><p>Shared with the coaching staff</p></div>
    <button type="button" data-close aria-label="Close">${icon("x")}</button></header>
    <div class="reflection-day-view"></div>`;
  const view = dialog.querySelector(".reflection-day-view");
  let day, generation = 0, writing = false, retryDate;

  function reset() {
    generation++;
    day = retryDate = undefined;
    writing = false;
    if (dialog.open) dialog.close();
    view.replaceChildren();
    dialog.remove();
  }

  function canLeave() {
    if (writing) return false;
    return !Array.from(view.querySelectorAll("textarea")).some(input => input.value.trim())
      || doc.defaultView.confirm("Discard your unsaved reflection?");
  }

  function setBusy(busy) {
    view.querySelectorAll("select, textarea, button").forEach(input => { input.disabled = busy; });
    dialog.querySelector("[data-close]").disabled = writing;
  }

  function message(text, retry = false) {
    const status = view.querySelector("[data-message]");
    status.textContent = text;
    if (retry) status.insertAdjacentHTML("beforeend", ' <button type="button" data-reload>Reload day</button>');
  }

  function render(draft, saved = false) {
    view.innerHTML = renderDay(day, draft, saved);
    if (draft) for (const [key] of prompts) view.querySelector("form").elements[key].value = draft[key] || "";
    setBusy(false);
  }

  async function load(date, { saved = false, preserve = false } = {}) {
    const token = ++generation;
    retryDate = date;
    if (preserve) {
      setBusy(true);
      message("Loading the latest reflection…");
    } else {
      day = undefined;
      view.innerHTML = `<p role="status">${saved ? "Reflection saved" : "Loading reflections…"}</p>`;
    }
    try {
      const data = await request(date);
      if (token !== generation) return;
      if (!data?.ok || !Array.isArray(data.days) || (date && date !== data.date)) throw new Error();
      if (!data.days.length) {
        view.innerHTML = '<p role="status">No completed training days yet.</p>';
        return;
      }
      const draft = preserve ? Object.fromEntries(Array.from(view.querySelectorAll("textarea"), field => [field.name, field.value])) : undefined;
      day = data;
      render(draft, saved);
      if (preserve) message("Another coach saved a reflection. Check it below before saving yours.");
    } catch {
      if (token !== generation) return;
      if (preserve) {
        setBusy(false);
        message("Couldn’t refresh. Your draft is still here.", true);
      } else {
        view.innerHTML = `<p role="status">${saved ? "Reflection saved. Couldn’t refresh the history." : "Couldn’t load reflections."}
          <button type="button" data-reload>Try again</button></p>`;
      }
    }
  }

  async function save(form) {
    if (writing || !day || !dialog.open) return;
    const answers = {};
    for (const [key] of prompts) {
      const input = form.elements[key];
      if (!input.value.trim()) {
        input.setCustomValidity("Add a reflection here.");
        input.reportValidity();
        return;
      }
      answers[key] = input.value.trim();
    }
    const token = ++generation;
    const { date, revision } = day;
    writing = true;
    setBusy(true);
    message("Saving…");
    try {
      const result = await request(date, { ...answers, revision });
      if (token !== generation) return;
      if (result?.ok !== true || !result.saved || result.date !== date) throw new Error();
    } catch (error) {
      if (token !== generation) return;
      writing = false;
      setBusy(false);
      if (error?.status === 409) return load(date, { preserve: true });
      message(error?.status === 413 ? "This training day is full." : "Save not confirmed. Your draft is still here.");
      return;
    }
    writing = false;
    setBusy(false);
    void load(date, { saved: true });
    onSaved(date);
  }

  dialog.addEventListener("submit", event => {
    event.preventDefault();
    void save(event.target);
  });
  dialog.addEventListener("input", event => event.target.setCustomValidity?.(""));
  dialog.addEventListener("change", event => {
    if (!event.target.matches("select") || !day) return;
    if (canLeave()) void load(event.target.value);
    else event.target.value = day.date;
  });
  dialog.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (button?.matches("[data-close]") && canLeave()) reset();
    if (button?.matches("[data-add]")) {
      render({});
      view.querySelector("textarea").focus();
    }
    if (button?.matches("[data-reload]")) void load(retryDate, { preserve: Boolean(view.querySelector("form")) });
  });
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    if (canLeave()) reset();
  });
  dialog.addEventListener("close", () => { if (!dialog.open) reset(); });

  function open(date) {
    if (dialog.open && !canLeave()) return;
    if (!dialog.open) {
      doc.body.append(dialog);
      dialog.showModal();
    }
    return load(date);
  }
  return { open, reset };
}
