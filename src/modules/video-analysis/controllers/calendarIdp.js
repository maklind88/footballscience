import { playerHeaderIcon } from "../components/playerHeaderIcons.js";
import { pickLocalVideoFile } from "../services/localVideoSessionService.js";

const dayButton = "[data-add-idp-date]";
const dayLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function bindCalendarIdp(root, save) {
  const month = root.querySelector(".video-analysis-calendar-month");
  if (!month?.querySelector(dayButton)) return;
  month.addEventListener("contextmenu", event => {
    const day = event.target.closest(".video-analysis-calendar-day")?.querySelector(dayButton);
    if (!day) return;
    event.preventDefault();
    openIdpDialog(day, save);
  });
  month.addEventListener("click", event => {
    const day = event.target.closest(dayButton);
    if (day) openIdpDialog(day, save);
  });
}

function openIdpDialog(day, save) {
  const doc = day.ownerDocument;
  if (doc.querySelector("dialog.fs-calendar-idp")) return;
  const date = day.dataset.addIdpDate;
  const dialog = doc.createElement("dialog");
  dialog.className = "fs-calendar-idp";
  dialog.setAttribute("aria-labelledby", "fs-idp-heading");
  dialog.innerHTML = `<form>
    <header>
      <strong id="fs-idp-heading">Add IDP session</strong>
      <button type="button" data-close aria-label="Cancel" title="Cancel">${playerHeaderIcon("x")}</button>
    </header>
    <time>${dayLabel.format(new Date(date))}</time>
    <label>Session name <input name="sessionName" maxlength="70" placeholder="Optional" autofocus></label>
    <input hidden type="file" accept="video/*,.mov,.mkv,.m4v,.mp4">
    <div>
      <button type="button" data-pick>${playerHeaderIcon("camera")}<span>Add video</span></button>
      <button type="button" data-clear hidden aria-label="Remove video" title="Remove video">${playerHeaderIcon("x")}</button>
    </div>
    <p role="alert" hidden></p>
    <button type="submit">Save IDP session</button>
  </form>`;
  const form = dialog.querySelector("form");
  const file = form.querySelector('[type="file"]');
  const submit = form.querySelector('[type="submit"]');
  const clear = form.querySelector("[data-clear]");
  const pick = form.querySelector("[data-pick]");
  const error = form.querySelector('[role="alert"]');
  let selection = null;
  function choose(value) {
    selection = value;
    clear.hidden = !value;
    pick.querySelector("span").textContent = value?.file.name || "Add video";
    submit.textContent = value ? "Save and open" : "Save IDP session";
    error.hidden = true;
  }
  pick.onclick = async () => {
    try {
      const chosen = await pickLocalVideoFile(doc.defaultView);
      if (!chosen.usedFileSystemAccess) file.click();
      else if (chosen.file) choose(chosen);
    } catch (e) {
      if (e.name !== "AbortError") file.click();
    }
  };
  file.onchange = () => {
    if (file.files[0]) choose({ file: file.files[0] });
    file.value = "";
  };
  clear.onclick = () => choose(null);
  form.querySelector("[data-close]").onclick = () => dialog.close();
  dialog.oncancel = event => { if (submit.disabled) event.preventDefault(); };
  dialog.onclose = () => dialog.remove();
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const name = form.elements.sessionName.value.trim();
    for (const control of form.elements) control.disabled = true;
    error.hidden = true;
    submit.textContent = "Saving...";
    try {
      await save(date, name, selection);
      dialog.close();
    } catch (e) {
      for (const control of form.elements) control.disabled = false;
      choose(selection);
      error.textContent = e.message || "Could not save the session.";
      error.hidden = false;
    }
  };
  doc.body.append(dialog);
  dialog.showModal();
}
