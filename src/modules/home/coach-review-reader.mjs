import { datePicker, history, personalHistoryPrompts } from "./home-reflections.mjs";
import { homeIcon as icon } from "./home-icons.mjs";

function readerDay(data) {
  const coaches = data.coaches.map(({ name, entries }) => history(entries, false, personalHistoryPrompts, name));
  return datePicker(data) + `<div class="reflection-content">
    <p>${coaches.length ? "Select a coach to read their reflection." : "No individual reflections saved for this day."}</p>
    ${coaches.join("")}</div>`;
}

// An Admin reader grant covers coaching answers alone. This dialog never opens
// the owner's Season Review workspace or requests its private journal.
export function createCoachReviewReader({ doc, read, onDenied }) {
  const dialog = doc.createElement("dialog");
  dialog.className = "home-reflections";
  dialog.setAttribute("aria-labelledby", "coachReviewTitle");
  dialog.innerHTML = `<header><span>${icon("staff")}</span>
    <div><h2 id="coachReviewTitle">Season Review · Coaches</h2><p>Individual reflections · Read only</p></div>
    <button type="button" data-close aria-label="Close">${icon("x")}</button></header>
    <div class="reflection-day-view"></div>`;
  const view = dialog.querySelector(".reflection-day-view");
  let generation = 0, retryDate;

  function reset() {
    generation++;
    retryDate = undefined;
    if (dialog.open) dialog.close();
    view.replaceChildren();
    dialog.remove();
  }

  async function load(date) {
    const token = ++generation;
    retryDate = date;
    view.innerHTML = '<p role="status">Loading reflections…</p>';
    try {
      const data = await read(date);
      if (token !== generation || !dialog.open) return;
      if (!data?.ok || data.view !== "coaches" || !Array.isArray(data.days) || !Array.isArray(data.coaches) ||
          (date && data.date !== date)) throw new Error();
      view.innerHTML = data.days.length ? readerDay(data) : '<p role="status">No individual reflections yet.</p>';
      if (date) view.querySelector("select")?.focus();
    } catch (err) {
      if (token !== generation || !dialog.open) return;
      if ([401, 403].includes(err.status)) {
        reset();
        return onDenied();
      }
      view.innerHTML = '<p role="alert">Couldn’t load reflections. <button type="button" data-reload>Try again</button></p>';
    }
  }

  dialog.addEventListener("change", event => {
    if (event.target.matches("select")) void load(event.target.value);
  });
  dialog.addEventListener("click", event => {
    if (event.target.closest("[data-close]")) reset();
    else if (event.target.closest("[data-reload]")) void load(retryDate);
  });
  dialog.addEventListener("close", () => { if (!dialog.open) reset(); });
  return {
    reset,
    open() {
      if (dialog.open) return;
      doc.body.append(dialog);
      dialog.showModal();
      return load();
    },
  };
}
