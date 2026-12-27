import { defaultEscapeHtml as escape } from "../../core/default-escape-html.mjs";
import { action, label, bank, issueDetails, monday, prescriptionForm, shift } from "./rehab-calendar.mjs";
import { mountExercisePicker } from "./rehab-exercise-picker.mjs";
import { mountMedicalExerciseVideo, stopMedicalExerciseVideos } from "./medical-exercise-video-controller.mjs";
import { getMedicalExerciseDemonstration } from "./medical-rtp-exercise-media.mjs";
import { bindDemonstration, showExerciseImage } from "./rehab-demonstration.mjs";

export function createRehabDialog(panel, state, save, loadImage) {
  const dialog = panel.ownerDocument.createElement("dialog");
  dialog.className = "rx-dialog";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  panel.append(dialog);
  const close = () => dialog.close();
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    picker = null;
    submit = null;
    stopMedicalExerciseVideos(dialog);
    dialog.replaceChildren();
  });
  const current = () => state.days.find(x => x.day === state.date);
  let submit, picker;
  function open(title, content, confirm, handler) {
    stopMedicalExerciseVideos(dialog);
    submit = handler;
    dialog.setAttribute("aria-label", title);
    dialog.innerHTML = `<form><header><div><h3>${escape(title)}</h3>
      <small>${escape(state.player.name)} · ${label(state.date)}</small></div>${action("cancel", "", "rx-close", 'aria-label="Close"')}</header>
      ${content}<span role="alert" data-save-alert></span>${confirm ? `<footer>${action("cancel", "Cancel")}
      <button type="submit" class="rx-primary">${confirm}</button></footer>` : ""}</form>`;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector("input:not([readonly]), [data-rx='custom']")?.focus();
  }

  function browse() {
    if (!picker) picker = {};
    open("Choose exercise", '<div class="rx-exercise-picker"></div>');
    mountExercisePicker(dialog.querySelector(".rx-exercise-picker"), state.plan, picker, item => edit(item));
  }

  function edit(item, editing = false) {
    open(editing ? "Edit exercise" : "Schedule exercise", prescriptionForm(state, item, editing),
      editing ? "Save changes" : "Add to plan", data => {
        const many = data.get("scope") === "series";
        return { action: editing ? "edit" : "add", exerciseId: item.id, media: getMedia(),
          exercise: { name: data.get("name"), area: data.get("area"), dose: data.get("dose"),
            note: data.get("note"), catalog: item.catalog },
          ...(many ? { day: data.get("day"), until: data.get("until"), weekdays: data.getAll("weekdays").map(Number) } : {}) };
      });
    if (picker) dialog.querySelector("header").insertAdjacentHTML("afterbegin",
      action("library", "", "rx-picker-return", 'aria-label="Back to exercises" title="Back to exercises"'));
    const entry = bank.find(t => t.id === item.catalog && t.name === item.name);
    const getMedia = bindDemonstration(dialog.querySelector("form"), item, getMedicalExerciseDemonstration(entry)?.videoId, loadImage);
  }

  function show(key, index) {
    const row = current();
    const x = row?.exercises[index];
    if (key === "add") open("Add exercise", action("custom", "Create exercise", "rx-option rx-create")
      + action("library", "Choose from library", "rx-option rx-bank"));
    if (key === "custom") edit({});
    if (key === "library") browse();
    if (key === "edit") edit(x, true);
    if (key === "remove") open("Remove exercise?", `<strong>${escape(x.name)}</strong><p>This date only.</p>`, "Remove",
      () => ({ action: key, exerciseId: x.id }));
    if (key === "report") open("Problem reported", issueDetails(x, state.date, state.canReview, index));
    if (key === "play") {
      open(x.name, '<div class="rx-demo"></div>');
      const demo = x.media?.video ? { rehabVideoId: x.media.video, name: x.name } : bank.find(t => t.id === x.catalog);
      void mountMedicalExerciseVideo(dialog.querySelector(".rx-demo"), demo, escape, panel);
    }
    if (key === "image") {
      open(x.name, '<div class="rx-photo" role="status"></div>');
      void showExerciseImage(dialog.querySelector(".rx-photo"), x, loadImage);
    }
    if (key === "copy") {
      const from = state.date;
      open("Copy schedule", `<div class="rx-switch">
        <label><input type="radio" name="span" value="1" checked>One day</label>
        <label><input type="radio" name="span" value="7">Full week</label></div>
        <label>Copy to<input type="date" name="destination" min="${state.today}" max="${state.plan.endDate}" required></label>
        <small data-copy-range></small><small>Only empty dates will be filled. Player reports stay on their original dates.</small>`,
      "Copy", data => {
        const span = Number(data.get("span"));
        const destination = data.get("destination");
        return { action: "copy", source: span === 7 ? monday(from) : from, day: span === 7 ? monday(destination) : destination, span };
      });
    }
  }

  dialog.addEventListener("input", event => {
    const form = event.target.form;
    if (event.target.name === "scope") {
      const repeat = dialog.querySelector(".rx-repeat");
      repeat.disabled = repeat.hidden = event.target.value !== "series";
    }
    if (form?.elements.destination) {
      const day = form.elements.destination.value;
      const range = d => label(monday(d)) + " – " + label(shift(monday(d), 6));
      dialog.querySelector("[data-copy-range]").textContent = day && form.elements.span.value === "7"
        ? range(state.date) + " → " + range(day) : "";
    }
  });
  dialog.addEventListener("click", async event => {
    const target = event.target.closest("[data-rx]");
    if (!target) return;
    const [key, index] = target.dataset.rx.split(":");
    if (key === "cancel") return close();
    if (key === "review") {
      if (await save({ action: "review", exerciseId: current().exercises[index].id })) close();
    } else show(key, index);
  });
  dialog.addEventListener("submit", async event => {
    event.preventDefault();
    event.stopPropagation();
    if (!submit || state.busy || event.target.querySelector('[type="submit"]:disabled')) return;
    const command = submit(new FormData(event.target));
    if (await save(command)) close();
  });
  return { dialog, show };
}
