import { bindStory } from "./season-story.mjs";
import { exportSections, seasonSummary } from "./passport.mjs";
import { bindPriorities } from "./priorities.mjs";
import { bindConversation, checkSlot } from "./conversation-mode.mjs";
import { leadershipSummary } from "./leadership.mjs";
import { bindDictation } from "./dictation.mjs";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { displayDate, e, select, button, lines } from "./ui.mjs";
import { commitmentFields, competencyGuide, formContents } from "./forms.mjs";
import { guide, meetingContents, scheduleContext, suggestFollowUp, updateFields } from "./meeting.mjs";

export async function discard(editor) {
  if (!editor.dirty) return true;
  return confirmPlatformAction({
    win: editor.el.ownerDocument.defaultView, parentDialog: editor.el,
    eyebrow: "Staff Development", title: "Discard unsaved changes?",
    message: "Private notes you already saved will stay available.",
    confirmLabel: "Discard changes", tone: "warning",
  });
}

export function showEditor(root, model, type, ref, person, getSchedule, reportFocus = "") {
  const launch = type === "conversation";
  if (launch) type = "meeting";
  const isMeeting = type === "meeting" || type === "prepare";
  const quick = type === "observation";
  // A focus or experiment belongs to one person. General observations stay editable.
  const choose = quick ? !ref : isMeeting && !person;
  const row = quick ? model.managed.find(r => r.staff.id === person) :
    person ? model.rows.find(r => r.staff.id === person) : null;
  if (quick && ref && !row) throw new Error("Refresh to check access to this staff member.");
  const choices = model.managed.map(r => [r.staff.id, [r.staff.name, r.role].filter(Boolean).join(" · ")]);
  if (choose) choices.unshift(["", "Choose a staff member"]);
  const el = document.createElement("dialog");
  el.setAttribute("aria-labelledby", "sd-editor-title");
  if (quick) el.classList.add("sd-quick");
  root.append(el);
  const editor = { el, type, ref, row, dirty: false };
  function draw() {
    editor.stopSpeech?.();
    const selector = choose ? select("staffSelector", "Staff member", choices, editor.row?.staff.id || "", "required") : "";
    if (choose && !editor.row) {
      el.innerHTML = `<form autocomplete="off"><header class="sd-line"><h2 id="sd-editor-title">${quick ? "Add observation" : "Schedule meeting"}</h2>
        ${button("close", "Close", "", "quiet")}</header><div class="sd-fields">${selector}</div></form>`;
      return;
    }
    const [title, body, save = "Save", extra = ""] = isMeeting ?
      meetingContents(model, editor.row, ref, getSchedule) : formContents(model, editor.row, type, ref, reportFocus);
    const calendar = isMeeting && ref && ref !== "new" && save ? button("calendar", "Add to calendar") : "";
    el.innerHTML = `<form autocomplete="off">
      <header class="sd-line"><div><h2 id="sd-editor-title">${e(title)}</h2>
        ${editor.row && !choose && type !== "passport" ? "<small>" + e(editor.row.staff.name) + "</small>" : ""}</div>
        ${button("close", "Close", "", "quiet")}</header>
      <div class="sd-fields">${selector}${body}</div>
      <footer><div role="alert" data-error></div><div class="sd-tools">${calendar}${save ? `<button type="submit" class="${extra ? "" : "primary"}">${e(save)}</button>` : ""}${extra}</div></footer></form>`;
    if (isMeeting && save) {
      const preparing = type === "prepare" || launch;
      el.querySelector("[data-booking-settings]").open = !preparing;
      if (!preparing) checkSlot(editor);
      el.querySelector("[data-conversation]").open = preparing;
      if (preparing) {
        el.querySelector("#sd-editor-title").textContent = "Prepare Conversation";
        el.querySelector("[data-conversation] > summary").textContent = "Questions & guide";
      }
    }
    if (quick) editor.stopSpeech = bindDictation(el);
    if (type === "area") renderGuide();
  }
  function renderGuide() {
    const c = model.library.competencies.find(i => i.id === el.querySelector("[name=competencyId]").value);
    el.querySelector("[data-custom]").hidden = !!c;
    el.querySelector("[data-guide]").innerHTML = c ? `<details><summary>Explore this competency</summary>${competencyGuide(c)}</details>` : "";
  }
  draw();
  el.showModal();
  if (type === "passport") bindStory(el, key => exportSections(model, editor.row, key, reportFocus));
  if (isMeeting) {
    bindPriorities(editor);
    bindConversation(editor, model, launch);
  }
  if (choose && !editor.row) el.querySelector("[name=staffSelector]").focus();
  else if (quick) el.querySelector("[name=observation]").focus();
  el.addEventListener("input", event => {
    if (type === "leadership" || type === "passport") return;
    if (event.target.name !== "staffSelector") editor.dirty = true;
    if (event.target.matches("[data-priority], [data-pick]")) {
      editor.unsavedQuestions = true;
      return;
    }
    const privateFocus = type === "prepare" && !ref && event.target.name === "areaId";
    if (!privateFocus && !["staffSelector", "preparation"].includes(event.target.name)) editor.otherEdits = true;
    if (event.target.name === "preparation") {
      editor.customDraft = true;
      el.querySelector("[name=approvePreparation]").checked = false;
    }
  });
  el.addEventListener("change", async event => {
    const { name, value, form } = event.target;
    if (form.inert) {
      if (name === "staffSelector") event.target.value = editor.row?.staff.id || "";
      return;
    }
    if (quick && name === "areaId") {
      const label = el.querySelector("[data-observation-focus]");
      label.hidden = !value;
      label.textContent = value ? event.target.selectedOptions[0].textContent : "";
    }
    if (quick && name === "date") {
      el.querySelector("[data-observed]").textContent = value === model.today ? "Today" : displayDate(value);
    }
    if (name === "passportSeason") {
      el.querySelector(".sd-fields").innerHTML = seasonSummary(model, editor.row, value, reportFocus);
      el.querySelector("[name=passportSeason]").focus();
      return;
    }
    if (name === "leadershipSeason") {
      el.querySelector(".sd-fields").innerHTML = leadershipSummary(model, value);
      el.querySelector("[name=leadershipSeason]").focus();
      return;
    }
    if (name === "staffSelector") {
      event.target.value = editor.row?.staff.id || "";
      if (!await discard(editor) || !el.open || !form.isConnected) return;
      editor.row = model.managed.find(r => r.staff.id === value);
      editor.dirty = false;
      editor.customDraft = false;
      editor.resetPriorities?.();
      editor.customNext = false;
      editor.clock = null;
      editor.customTiming = false;
      editor.otherEdits = false;
      editor.ai = null;
      draw();
      editor.syncDeadline?.();
      el.querySelector(!editor.row ? "[name=staffSelector]" : quick ? "[name=observation]" : "[name=templateId]").focus();
    }
    if (name === "checkAction") {
      for (const [selector, mode] of [["[data-recheck]", "observe"], ["[data-move]", "move"]]) {
        const group = el.querySelector(selector);
        group.hidden = group.disabled = value !== mode;
      }
    }
    if (name === "cancel" && type === "reviewExperiment") {
      form.elements.retentionDate.disabled = el.querySelector("[data-reminder]").hidden = event.target.checked;
    }
    if (name === "category") el.querySelector("[data-departments]").hidden = value === "Core";
    if (name === "status" && type === "followUp") el.querySelector("[data-due]").hidden = value !== "open";
    if (name === "competencyId") renderGuide();
    if (isMeeting && ["date", "time", "duration"].includes(name)) {
      editor.customTiming = true;
      editor.clock = null;
    }
    if (isMeeting && ["date", "time", "templateId", "areaId"].includes(name)) {
      const input = Object.fromEntries(new FormData(form));
      if (name === "areaId") el.querySelector("[data-update]").innerHTML = updateFields(editor.row, value);
      if (!input.date) return checkSlot(editor);
      if (name === "templateId") form.elements.duration.value = model.library.templates.find(t => t.id === value).duration;
      if (name === "date") {
        el.querySelector("[data-schedule]").textContent = scheduleContext(getSchedule(), value);
        el.querySelector("[data-booking-settings] summary").textContent = "Meeting settings · " + displayDate(value);
      }
      const meeting = { ...input, id: ref, preparation: "" };
      const updated = document.createElement("template");
      updated.innerHTML = guide(model, editor.row, meeting);
      editor.replacePriorities(updated.content.querySelector("[data-question-set]"));
      for (const selector of ["[data-context]", "[data-saved-guide]"]) {
        el.querySelector(selector).replaceWith(updated.content.querySelector(selector));
      }
      editor.ai = null;
      el.querySelector("[data-suggestions]").replaceChildren();
      const saved = editor.row.plan.meetings.find(m => m.id === ref)?.preparation;
      if (!saved && !editor.customDraft && !form.elements.approvePreparation.checked) {
        form.elements.preparation.value = updated.content.querySelector("[name=preparation]").value;
      } else {
        form.elements.approvePreparation.checked = false;
        el.querySelector("[data-error]").textContent = "Context updated. Your draft was kept. Review it before including it.";
      }
      if (["date", "templateId", "areaId"].includes(name) && !editor.customNext) {
        el.querySelector("[data-book-next]").dataset.suggestedDate = suggestFollowUp(model, editor.row, meeting);
        editor.syncDeadline();
      }
    }
    if (isMeeting && ["time", "date", "duration", "templateId", "areaId", "cancelMeeting"].includes(name)) checkSlot(editor);
    if (name === "nextDate") editor.customNext = true;
  });
  return editor;
}

export function addCommitment(editor, today) {
  const list = editor.el.querySelector("[data-commitments]");
  if (list.children.length >= 12) throw new Error("Save up to 12 commitments per meeting.");
  const prefix = crypto.randomUUID() + ".";
  list.insertAdjacentHTML("beforeend", `<fieldset data-commitment><legend>New commitment</legend>
    ${commitmentFields(editor.row.plan, today, prefix)}${button("removeCommitment", "Remove", "", "quiet")}</fieldset>`);
  const child = list.lastElementChild;
  child.querySelector("select[name$='.areaId']").value = editor.el.querySelector("[name=areaId]").value;
  child.querySelector("input").focus();
}

export function showSuggestions(editor, result) {
  const node = editor.el.querySelector("[data-suggestions]");
  if (!result.enabled) {
    node.textContent = result.reason || "AI is unavailable. The conversation guide is ready.";
    return;
  }
  editor.ai = [...result.questions, ...result.probes];
  node.innerHTML = "<h4>AI suggestions · Check against the evidence</h4>" +
    lines(editor.ai) + button("append", "Add to private draft");
}
