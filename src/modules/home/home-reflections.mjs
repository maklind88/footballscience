import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";
import { homeIcon as icon } from "./home-icons.mjs";

const teamPrompts = [
  ["worked", "What worked well?"],
  ["adjust", "What would you change?"],
  ["next", "What should we focus on next time?"],
];
const personalPrompts = [
  ["observed", "How did you see today’s training?"],
  ["performance", "How did you perform as a coach?"],
  ["next", "What will you do differently next time?"],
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

function history(entries, expand, prompts, name) {
  if (!entries.length) return "";
  return `<section class="reflection-history" aria-label="Saved reflections">
    ${entries.map((entry, index) => `<details${expand && !index ? " open" : ""}>
      <summary>${icon("staff")}${name ? esc(name) : entry.mine ? "You" : "Coaching staff"}
        <small>${writtenAt.format(entry.at)}</small>${icon("down")}</summary>
      <dl>${prompts.map(([key, question]) => `<dt>${question}</dt><dd>${esc(entry[key])}</dd>`).join("")}</dl>
    </details>`).join("")}
  </section>`;
}

function datePicker(data, mode) {
  const options = data.days.map(day => {
    const saved = mode === "team" ? day.saved : mode === "personal" && day.personalSaved;
    return `<option value="${esc(day.date)}"${day.date === data.date ? " selected" : ""}>
      ${trainingDay.format(new Date(day.date))}${saved ? " · Saved" : ""}
    </option>`;
  });
  return `<label class="reflection-day">${icon("cal")}
    <select aria-label="Training day" name="date">${options.join("")}</select>${icon("down")}
  </label>`;
}

function readerDay(data) {
  const coaches = data.coaches.map(({ name, entries }) => history(entries, false, personalPrompts, name));
  return datePicker(data, "coaches") + `<div class="reflection-content">
    <p>${coaches.length ? "Select a coach to read their reflection." : "No individual reflections saved for this day."}</p>
    ${coaches.join("")}</div>`;
}

function renderDay(data, mode, draft, saved) {
  if (mode === "coaches") return readerDay(data);
  const own = mode === "personal";
  const prompts = own ? personalPrompts : teamPrompts;
  const { entries } = own ? data.personal : data;
  const editing = !entries.length || Boolean(draft);
  const nextMode = own ? "team" : "personal";
  const otherPending = !(own ? data : data.personal).entries.length;
  return datePicker(data, mode) + `<div class="reflection-content">
    ${saved ? `<p class="reflection-success" role="status">${icon("check")}Reflection saved</p>` : ""}
    ${editing ? `<form id="homeReflectionForm" autocomplete="off">
      ${prompts.map(([key, question]) => `<label>${question}
        <textarea name="${key}" rows="2" maxlength="1500" required></textarea>
      </label>`).join("")}
    </form>` : ""}
    ${history(entries, !editing || Boolean(draft), prompts, own ? "You" : "")}
    ${context(data)}
  </div>
  <footer>
    <span role="status" data-message></span>
    ${editing ? `<button type="submit" form="homeReflectionForm">${own ? "Save my reflection" : "Save team reflection"}</button>`
      : `<button type="button" data-add>Add note</button>
        ${otherPending ? `<button type="button" data-switch="${nextMode}">${own ? "Write team reflection" : "Write my reflection"} ${icon("arrow")}</button>` : ""}`}
  </footer>`;
}

const modes = {
  team: ["Team", "One shared reflection for the coaching team."],
  personal: ["My reflection", "Visible to you, the owner and readers selected in Admin."],
  coaches: ["Coaches", "Individual reflections · Read only"],
};

export function createHomeReflections({ doc, request, onSaved }) {
  const dialog = doc.createElement("dialog");
  dialog.className = "home-reflections";
  dialog.setAttribute("aria-labelledby", "homeReflectionsTitle");
  dialog.innerHTML = `<header><span>${icon("pitch")}</span>
    <div><h2 id="homeReflectionsTitle">Training reflections</h2><p></p></div>
    <button type="button" data-close aria-label="Close">${icon("x")}</button></header>
    <div class="reflection-modes" role="group" aria-label="Reflection type"></div>
    <div class="reflection-day-view"></div>`;
  const view = dialog.querySelector(".reflection-day-view");
  const tabs = dialog.querySelector(".reflection-modes");
  let day, mode, permissions, generation = 0, writing = false, retryDate;

  function reset() {
    generation++;
    day = retryDate = permissions = mode = undefined;
    writing = false;
    if (dialog.open) dialog.close();
    view.replaceChildren();
    tabs.replaceChildren();
    dialog.remove();
  }

  function canLeave() {
    if (writing) return false;
    return !Array.from(view.querySelectorAll("textarea")).some(input => input.value.trim())
      || doc.defaultView.confirm("Discard your unsaved reflection?");
  }

  function setBusy(busy) {
    dialog.querySelectorAll("select, textarea, button").forEach(input => { input.disabled = busy; });
    dialog.querySelector("[data-close]").disabled = writing;
  }

  function updateTabs() {
    dialog.querySelector("header p").textContent = modes[mode][1];
    const options = permissions.write ? ["team", "personal"] : [];
    if (permissions.read) options.push("coaches");
    tabs.hidden = options.length < 2;
    tabs.innerHTML = options.map(key => {
      const done = key === "team" ? day?.entries?.length : key === "personal" && day?.personal?.entries.length;
      return `<button type="button" data-switch="${key}" aria-pressed="${key === mode}">
        ${modes[key][0]}${done ? `<span aria-label="Saved">${icon("check")}</span>` : ""}
      </button>`;
    }).join("");
  }

  function message(text, retry = false) {
    const status = view.querySelector("[data-message]");
    status.textContent = text;
    if (retry) status.insertAdjacentHTML("beforeend", ' <button type="button" data-reload>Reload day</button>');
  }

  function render(draft, saved = false) {
    updateTabs();
    view.innerHTML = renderDay(day, mode, draft, saved);
    if (draft) for (const field of view.querySelectorAll("textarea")) field.value = draft[field.name] || "";
    setBusy(false);
  }

  async function load(date, { saved = false, preserve = false, preferPending = false } = {}) {
    const token = ++generation;
    retryDate = date;
    if (preserve) {
      setBusy(true);
      message("Loading the latest reflection…");
    } else {
      day = undefined;
      updateTabs();
      view.innerHTML = `<p role="status">${saved ? "Reflection saved" : "Loading reflections…"}</p>`;
      setBusy(true);
    }
    try {
      const readers = mode === "coaches";
      const data = await request(date, undefined, readers);
      if (token !== generation) return;
      if (!data?.ok || !Array.isArray(data.days) || (date && date !== data.date) ||
        readers !== (data.view === "coaches")) throw new Error();
      if (!data.days.length) {
        view.innerHTML = `<p role="status">${readers ? "No individual reflections yet." : "No completed training days yet."}</p>`;
        setBusy(false);
        return;
      }
      const draft = preserve ? Object.fromEntries(Array.from(view.querySelectorAll("textarea"), field => [field.name, field.value])) : undefined;
      day = data;
      if (preferPending && data.entries?.length && !data.personal?.entries.length) mode = "personal";
      render(draft, saved);
      if (preserve) message("This reflection changed. Check the latest version before saving yours.");
    } catch (err) {
      if (token !== generation) return;
      setBusy(false);
      if (preserve) message("Couldn’t refresh. Your draft is still here.", true);
      else if (err.status === 403) view.innerHTML = '<p role="status">Access to this view is no longer available.</p>';
      else view.innerHTML = `<p role="status">${saved ? "Reflection saved. Couldn’t refresh the history." : "Couldn’t load reflections."}
        <button type="button" data-reload>Try again</button></p>`;
    }
  }

  async function save(form) {
    if (writing || !day || !dialog.open || mode === "coaches" || !permissions.write) return;
    const answers = {};
    const own = mode === "personal";
    for (const [key] of own ? personalPrompts : teamPrompts) {
      const input = form.elements[key];
      if (!input.value.trim()) {
        input.setCustomValidity("Add a reflection here.");
        input.reportValidity();
        return;
      }
      answers[key] = input.value.trim();
    }
    const token = ++generation;
    const { date } = day;
    const { revision } = own ? day.personal : day;
    writing = true;
    setBusy(true);
    message("Saving…");
    try {
      const result = await request(date, { ...answers, revision, scope: mode });
      if (token !== generation) return;
      if (result?.ok !== true || !result.saved || result.date !== date || result.scope !== mode) throw new Error();
    } catch (error) {
      if (token !== generation) return;
      writing = false;
      setBusy(false);
      if (error?.status === 409) return load(date, { preserve: true });
      message(error?.status === 413 ? "This training day is full." : "Save not confirmed. Your draft is still here.");
      return;
    }
    writing = false;
    void load(date, { saved: true });
    onSaved(date, mode);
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
    if (button?.matches("[data-close]") && canLeave()) return reset();
    if (button?.matches("[data-add]")) {
      render({});
      view.querySelector("textarea").focus();
    }
    if (button?.matches("[data-reload]")) void load(retryDate, { preserve: Boolean(view.querySelector("form")) });
    const target = button?.dataset.switch;
    if (!target || mode === target || !(target === "coaches" ? permissions.read : permissions.write) || !canLeave()) return;
    const date = day?.date || retryDate;
    mode = target;
    void load(date);
  });
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    if (canLeave()) reset();
  });
  dialog.addEventListener("close", () => { if (!dialog.open) reset(); });

  function open(date, access) {
    if (dialog.open && !canLeave()) return;
    permissions = access;
    mode = access.write ? "team" : "coaches";
    if (!dialog.open) {
      doc.body.append(dialog);
      dialog.showModal();
    }
    return load(date, { preferPending: Boolean(date && access.write) });
  }

  function syncAccess({ write, read }) {
    if (!permissions) return;
    if (!(mode === "coaches" ? read : write)) return reset();
    if (permissions.write === write && permissions.read === read) return;
    permissions = { write, read };
    updateTabs();
  }
  return { open, reset, syncAccess };
}
