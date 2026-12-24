import { readConversation, summary } from "./assistant-notes.mjs";
import { actionKey, agreements } from "./assistant-agreements.mjs";
import { displayDate, e, options } from "./ui.mjs";

function questionList(questions) {
  if (!questions.length) return "";
  return `<details><summary>Questions heard · ${questions.length}</summary>
    <small>Check each question against the next words spoken. The speaker may have changed.</small>
    <ol>${questions.map(({ question, reply }) => `<li><strong>${e(question)}</strong>
      ${reply ? `<p>${e(reply)}</p>` : ""}</li>`).join("")}</ol>
    <label class="sd-check"><input type="checkbox" data-include-questions>Include questions in the notes</label>
  </details>`;
}

function actionList({ actions, decisions }, owners) {
  if (!actions.length && !decisions.length) return "";
  return `<div class="sd-check-steps"><strong>What did you agree?</strong>
    <small>Tick only confirmed decisions and actions. Check who is responsible and by when.</small>
    ${decisions.map((line, i) => `<label class="sd-check"><input type="checkbox" data-decision="${i}">
      <span>Decision · ${e(line)}</span></label>`).join("")}
    ${actions.map(item => `<div data-suggested-step>
      <label class="sd-check"><input type="checkbox" data-accept-step>
        <span>${e(item.quote)}<small>${e(owners[item.owner] || "Who?")} · ${item.dueDate ? displayDate(item.dueDate) : "When?"}</small></span>
      </label>
      <div data-verify-step hidden>
        <input type="text" maxlength="1000" aria-label="Agreed action" value="${e(item.quote)}">
        <div class="sd-grid">
          <label>Responsible<select>${options([["", "Choose…"], ...Object.entries(owners)], item.owner)}</select></label>
          <label>Due date<input type="date" value="${e(item.dueDate)}"></label>
        </div>
      </div>
    </div>`).join("")}
  </div>`;
}

function invalidStep(panel, node, message) {
  const alert = panel.closest("form").querySelector("[data-error]");
  panel.addEventListener("input", () => {
    if (alert.textContent === message) alert.textContent = "";
  }, { once: true });
  // The form unlocks after the submit handler returns.
  panel.ownerDocument.defaultView.requestAnimationFrame(() => {
    if (alert.textContent === message && node.isConnected) node.focus();
  });
  throw new Error(message);
}

function collectSteps(panel, command, open) {
  const commitments = [...command.commitments];
  const key = (action, owner, due) => JSON.stringify([actionKey(action), owner, due]);
  const known = new Set([...open, ...commitments].map(c => key(c.action, c.owner, c.dueDate)));
  const quick = [command.myStep, command.theirStep].filter(Boolean).map(actionKey);
  for (const checkbox of panel.querySelectorAll("[data-accept-step]:checked")) {
    const node = checkbox.closest("[data-suggested-step]");
    const action = node.querySelector("input[type=text]").value.trim();
    const owner = node.querySelector("select").value;
    const dueDate = node.querySelector("input[type=date]").value;
    if (!action || action.length > 1000 || !owner || !dueDate) {
      const missing = !action || action.length > 1000 ? "input[type=text]" : !owner ? "select" : "input[type=date]";
      invalidStep(panel, node.querySelector(missing), "Check the action, responsible person and due date for each ticked step.");
    }
    if (known.has(key(action, owner, dueDate)) || quick.includes(actionKey(action))) {
      invalidStep(panel, node.querySelector("input[type=text]"), "This step already exists. Keep it once or adjust the action, owner or date.");
    }
    known.add(key(action, owner, dueDate));
    commitments.push({ action, owner, dueDate, areaId: command.areaId });
  }
  if (commitments.length + quick.length > 12) throw new Error("Choose up to 12 steps per meeting.");
  return commitments;
}

function bookingSuggestion(panel, bookings, editor) {
  const book = editor.el.querySelector("[data-book-next]");
  if (bookings.length !== 1) return;
  const { date, time } = bookings[0];
  const apply = panel.querySelector("[data-use-slot]");
  if (!apply) return;
  apply.addEventListener("click", () => {
    const f = book.form.elements;
    f.nextDate.value = date;
    book.checked = true;
    editor.customNext = true;
    editor.syncDeadline(f.nextDate);
    if (!f.nextTime.disabled) {
      f.nextTime.value = time;
      editor.syncDeadline(f.nextTime);
    }
    editor.assistantSlot = true;
    f.nextDate.focus();
  });
}

// Review controls deliberately have no names. A booking, private draft or
// ordinary Save must never receive an unapproved or hidden proposal.
export function renderReview(editor, model, source, language, warning, previous) {
  const form = editor.el.querySelector("form");
  const f = form.elements;
  const context = JSON.stringify([language, f.date.value, f.templateId.value, f.areaId.value, warning]);
  if (previous?.source === source && previous.context === context) {
    previous.updateNotes();
    return previous;
  }
  const { questions, statements } = readConversation(source, language);
  const { staff, plan } = editor.row;
  const managerId = plan.managerId || model.actorId;
  const manager = model.rows.find(r => r.staff.id === managerId)?.staff.name;
  const owners = { staff: staff.name, manager: managerId === model.actorId ? "Me" : manager || "Assigned manager", shared: "Shared" };
  const result = agreements(statements, { today: form.elements.date.value || model.today, staff: staff.name, manager });
  const { bookings, discussion, decisions } = result;
  const slot = bookings.length === 1 && bookings[0];
  const usable = slot && slot.date > form.elements.date.value && slot.time;
  const panel = form.ownerDocument.createElement("section");
  panel.className = "sd-assistant-review";
  const get = selector => panel.querySelector(selector);
  const suggested = summary(discussion).join("\n");
  panel.innerHTML = `<small>Check your draft. Only approved notes and next steps are saved.</small>
    ${warning ? `<p role="alert">${e(warning)}</p>` : ""}
    ${previous ? "<small>Draft updated. Check the suggestions again.</small>" : ""}
    <details data-manual hidden><summary>Your written notes</summary><p></p></details>
    <label>Suggested summary<textarea aria-label="Suggested summary" rows="3" maxlength="12000" placeholder="Add a takeaway, or leave blank"></textarea></label>
    ${questionList(questions)}
    <details><summary>Transcript · not saved</summary><p>${e(source)}</p></details>
    ${actionList(result, owners)}
    ${bookings.length ? `<div class="sd-proposed-slot"><strong>Possible follow-up</strong>
      <p>${bookings.map(b => e(b.quote)).join("\n")}</p>
      ${usable ? `<button type="button" data-use-slot>Use ${displayDate(slot.date)} · ${slot.time}</button>`
        : "<small>Confirm the date and time below.</small>"}</div>` : ""}`;
  form.querySelector("#sd-agreement-title").textContent = "Review conversation";
  const field = get("textarea");
  const updateNotes = () => {
    get("[data-manual]").hidden = !f.notes.value.trim();
    get("[data-manual] p").textContent = f.notes.value;
  };
  updateNotes();
  field.value = previous?.edited() ?? suggested;
  previous?.remove();
  form.querySelector(".sd-close-heading").after(panel);
  // Keep the existing quick fields available, but don't ask for the same action twice.
  const grid = f.myStep.closest(".sd-grid");
  if (result.actions.length && !f.myStep.value && !f.theirStep.value && !grid.closest("[data-manual-steps]")) {
    const extra = form.ownerDocument.createElement("details");
    extra.dataset.manualSteps = "";
    extra.innerHTML = "<summary>Add a step manually</summary>";
    grid.before(extra);
    extra.append(grid);
  }
  panel.addEventListener("change", event => {
    if (!event.target.matches("[data-accept-step]")) return;
    const verify = event.target.closest("[data-suggested-step]").querySelector("[data-verify-step]");
    verify.hidden = !event.target.checked;
  });
  if (editor.assistantSlot || (!previous && !editor.customNext)) {
    const book = form.querySelector("[data-book-next]");
    editor.assistantSlot = false;
    book.checked = false;
    delete book.dataset.previous;
    delete f.nextTime.dataset.chosen;
    editor.syncDeadline(book);
  }
  bookingSuggestion(panel, bookings, editor);
  return {
    source, context, updateNotes,
    remove() {
      panel.remove();
      grid.closest("[data-manual-steps]")?.replaceWith(grid);
    },
    edited: () => field.value === suggested ? undefined : field.value,
    approved(command) {
      const list = get("[data-include-questions]")?.checked ? questions.map(q => q.question).join("\n") : "";
      const notes = [command.notes?.trim(), field.value.trim(), list].filter(Boolean).join("\n\n");
      if (notes.length > 12000) throw new Error("Shorten the notes or leave out questions. The limit is 12,000 characters.");
      const accepted = [...panel.querySelectorAll("[data-decision]:checked")].map(c => decisions[c.dataset.decision]);
      const agreed = [command.decisions, ...accepted].filter(Boolean).join("\n");
      if (agreed.length > 4000) throw new Error("Shorten the decisions to 4,000 characters.");
      return { ...command, notes, decisions: agreed, commitments: collectSteps(panel, command, editor.row.open) };
    },
  };
}
