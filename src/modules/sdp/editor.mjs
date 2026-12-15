import { seasonSummary } from "./passport.mjs";
import { bindConversation } from "./conversation-mode.mjs";
import { leadershipSummary } from "./leadership.mjs";
import { bindDictation } from "./dictation.mjs";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { e, select, button, lines } from "./ui.mjs";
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

export function showEditor(root, model, type, ref, person, getSchedule) {
  const launch = type === "conversation";
  if (launch) type = "meeting";
  const isMeeting = type === "meeting" || type === "prepare";
  const choose = !person && (isMeeting || type === "observation");
  const row = person ? model.rows.find(r => r.staff.id === person) : choose ? model.managed[0] : null;
  const quick = type === "observation";
  const choices = model.managed.map(r => [r.staff.id, [r.staff.name, r.role].filter(Boolean).join(" · ")]);
  if (choose && quick) choices.unshift(["", "Choose a staff member"]);
  const el = document.createElement("dialog");
  el.setAttribute("aria-labelledby", "sd-editor-title");
  root.append(el);
  const editor = { el, type, ref, row: choose && quick ? null : row, dirty: false };
  function draw() {
    editor.stopSpeech?.();
    const selector = choose ? select("staffSelector", "Staff member", choices, editor.row?.staff.id || "", "required") : "";
    if (choose && !editor.row) {
      el.innerHTML = `<form autocomplete="off"><header class="sd-line"><h2 id="sd-editor-title">Add observation</h2>
        ${button("close", "Close", "", "quiet")}</header><div class="sd-fields">${selector}</div></form>`;
      return;
    }
    const [title, body, save = "Save", extra = ""] = isMeeting ?
      meetingContents(model, editor.row, ref, getSchedule) : formContents(model, editor.row, type, ref);
    const calendar = isMeeting && ref && ref !== "new" && save ? button("calendar", "Add to calendar") : "";
    el.innerHTML = `<form autocomplete="off">
      <header class="sd-line"><div><h2 id="sd-editor-title">${e(title)}</h2>
        ${editor.row && !choose && type !== "passport" ? "<small>" + e(editor.row.staff.name) + "</small>" : ""}</div>
        ${button("close", "Close", "", "quiet")}</header>
      <div class="sd-fields">${selector}${body}</div>
      <footer><div role="alert" data-error></div><div class="sd-tools">${calendar}${save ? `<button type="submit" class="${extra ? "" : "primary"}">${e(save)}</button>` : ""}${extra}</div></footer></form>`;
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
  if (isMeeting) bindConversation(editor, model, launch);
  if (quick) el.querySelector(editor.row ? "[name=observation]" : "[name=staffSelector]").focus();
  if (type === "prepare") {
    const conversation = el.querySelector("[data-conversation]");
    conversation.open = true;
    el.querySelector("[data-context]").scrollIntoView({ block: "start" });
  }
  el.addEventListener("input", event => {
    if (type === "leadership" || type === "passport") return;
    if (event.target.name !== "staffSelector") editor.dirty = true;
    if (!["staffSelector", "preparation"].includes(event.target.name)) editor.otherEdits = true;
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
    if (name === "passportSeason") {
      el.querySelector(".sd-fields").innerHTML = seasonSummary(model, editor.row, value);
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
      editor.customNext = false;
      editor.otherEdits = false;
      editor.ai = null;
      draw();
      if (quick) el.querySelector(editor.row ? "[name=observation]" : "[name=staffSelector]").focus();
    }
    if (name === "category") el.querySelector("[data-departments]").hidden = value === "Core";
    if (name === "status" && type === "followUp") el.querySelector("[data-due]").hidden = value !== "open";
    if (name === "competencyId") renderGuide();
    if (isMeeting && ["date", "time", "templateId", "areaId"].includes(name)) {
      const input = Object.fromEntries(new FormData(form));
      if (name === "areaId") el.querySelector("[data-update]").innerHTML = updateFields(editor.row, value);
      if (!input.date) return;
      if (name === "templateId") form.elements.duration.value = model.library.templates.find(t => t.id === value).duration;
      if (name === "date") el.querySelector("[data-schedule]").textContent = scheduleContext(getSchedule(), value);
      const meeting = { ...input, id: ref, preparation: "" };
      const updated = document.createElement("template");
      updated.innerHTML = guide(model, editor.row, meeting);
      el.querySelector("[data-context]").replaceWith(updated.content.querySelector("[data-context]"));
      editor.ai = null;
      el.querySelector("[data-suggestions]").replaceChildren();
      const saved = editor.row.plan.meetings.find(m => m.id === ref)?.preparation;
      if (!saved && !editor.customDraft && !form.elements.approvePreparation.checked) {
        form.elements.preparation.value = updated.content.querySelector("[name=preparation]").value;
      } else {
        form.elements.approvePreparation.checked = false;
        el.querySelector("[data-error]").textContent = "Context updated. Your draft was kept. Review it before including it.";
      }
      if (["date", "templateId"].includes(name) && !editor.customNext) form.elements.nextDate.value = suggestFollowUp(model, editor.row, meeting);
    }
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
