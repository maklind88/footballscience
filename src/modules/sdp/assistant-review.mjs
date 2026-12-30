import { readConversation, summary } from "./assistant-notes.mjs";
import { actionKey, agreements } from "./assistant-agreements.mjs";
import { e, options } from "./ui.mjs";

function sources(questions, source) {
  const title = questions.length ? "Questions & transcript · " + questions.length : "Transcript · not saved";
  return `<summary>${title}</summary>
    ${questions.length ? `<small>Possible replies are the next words spoken. Check who said them.</small>
      <ol>${questions.map(({ question, reply }) => `<li><strong>${e(question)}</strong>
        ${reply ? `<p>${e(reply)}</p>` : ""}</li>`).join("")}</ol>
      <label class="sd-check"><input type="checkbox" data-include-questions>Include questions in the notes</label>
      <details><summary>Transcript · not saved</summary><p>${e(source)}</p></details>` :
    `<p>${e(source)}</p>`}
  `;
}

function correction(words) {
  return words ? `<small class="sd-correction"><strong>Check correction</strong> · “${e(words)}”</small>` : "";
}

function actionList({ actions, decisions, flagged }, owners) {
  if (!actions.length && !decisions.length) return "";
  return `<div class="sd-check-steps">
    <small>Tick only the decisions and steps you agreed on.</small>
    ${decisions.map((line, i) => `<div class="sd-review-item" data-suggested-decision>
      ${correction(flagged.get(line))}
      <label><input type="checkbox" data-decision aria-label="Include decision ${i+1}">Decision</label>
      <textarea rows="1" maxlength="4000" aria-label="Decision ${i+1}">${e(line)}</textarea>
    </div>`).join("")}
    ${actions.map((item, i) => `<div class="sd-review-item" data-suggested-step>
      ${correction(flagged.get(item.quote))}
      <div class="sd-step-owner">
        <input type="checkbox" data-accept-step aria-label="Include step ${i+1}">
        <select aria-label="Responsible" ${!item.owner ? "data-missing" : ""}>
          ${options([["", "Choose who"], ...Object.entries(owners)], item.owner)}
        </select>
        <input aria-label="Due date" type="date" value="${e(item.dueDate)}" ${!item.dueDate ? "data-missing" : ""}>
      </div>
      <textarea rows="1" maxlength="1000" aria-label="Agreed action">${e(item.quote)}</textarea>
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
    const action = node.querySelector("textarea").value.trim();
    const owner = node.querySelector("select").value;
    const dueDate = node.querySelector("input[type=date]").value;
    if (!action || action.length > 1000 || !owner || !dueDate) {
      const missing = !action || action.length > 1000 ? "textarea" : !owner ? "select" : "input[type=date]";
      invalidStep(panel, node.querySelector(missing), "Check the action, responsible person and due date for each ticked step.");
    }
    if (known.has(key(action, owner, dueDate)) || quick.includes(actionKey(action))) {
      invalidStep(panel, node.querySelector("textarea"), "This step already exists. Keep it once or adjust the action, owner or date.");
    }
    known.add(key(action, owner, dueDate));
    commitments.push({ action, owner, dueDate, areaId: command.areaId });
  }
  if (commitments.length + quick.length > 12) throw new Error("Choose up to 12 steps per meeting.");
  return commitments;
}

// One in-memory draft per open conversation. Reuse it only if the final
// words and the people/date used for ownership and deadlines still match.
export function conversationDraft(language) {
  let last;
  function read(source, { today, staff, manager }) {
    if (last && source === last.source && today === last.today &&
        staff === last.staff && manager === last.manager) return last;
    const { questions, turns } = readConversation(source, language);
    const result = agreements(turns, { today, staff, manager });
    const suggested = summary(result.discussion).join("\n");
    last = { source, today, staff, manager, questions, result, suggested };
    return last;
  }
  return { read, clear() { last = null; } };
}

export function draftContext(editor, model) {
  const { staff, plan } = editor.row;
  const managerId = plan.managerId || model.actorId;
  return {
    today: editor.el.querySelector("form").elements.date.value || model.today,
    staff: staff.name,
    manager: model.rows.find(r => r.staff.id === managerId)?.staff.name,
    managerId,
  };
}

// Review controls deliberately have no names. A booking, private draft or
// ordinary Save must never receive an unapproved or hidden proposal.
export function renderReview(editor, model, source, language, warning, previous, draft) {
  const form = editor.el.querySelector("form");
  const f = form.elements;
  const people = draftContext(editor, model);
  const context = JSON.stringify([language, f.date.value, f.templateId.value, f.areaId.value, warning, people]);
  if (previous?.source === source && previous.context === context) {
    previous.updateNotes();
    return previous;
  }
  const { questions, result, suggested } = draft.read(source, people);
  const { manager, managerId } = people;
  const owners = {
    staff: people.staff.trim().split(/\s+/)[0] + "’s next step",
    manager: managerId === model.actorId ? "My next step" : (manager || "Manager") + "’s next step",
    shared: "Shared next step",
  };
  const { bookings } = result;
  const slot = bookings.length === 1 && bookings[0];
  const changedBookings = bookings.filter(b => result.flagged.has(b.quote));
  const usable = slot && !changedBookings.length && slot.date > f.date.value && slot.time;
  const reference = form.ownerDocument.createElement("details");
  reference.className = "sd-review-source";
  reference.hidden = !source;
  reference.innerHTML = sources(questions, source);
  const panel = form.ownerDocument.createElement("section");
  panel.className = "sd-assistant-review";
  const get = selector => panel.querySelector(selector);
  panel.innerHTML = `
    ${warning ? `<p role="alert">${e(warning)}</p>` : ""}
    ${previous ? "<small>Draft updated. Check the suggestions again.</small>" : ""}
    ${result.separate.length ? '<details><summary>Check a possible correction</summary>' +
      result.separate.map(words => "<p>" + e(words) + "</p>").join("") + "</details>" : ""}
    <label class="sd-review-summary">Summary<textarea aria-label="Suggested summary" rows="2" maxlength="12000"
      placeholder="Add a takeaway, or leave blank"></textarea></label>
    <div data-manual hidden><small>Your written notes</small><p></p></div>
    ${actionList(result, owners)}
    ${bookings.length && !usable && !changedBookings.length ? "<small>Check the next meeting date and time against the transcript.</small>" : ""}`;
  form.querySelector("#sd-agreement-title").textContent = "What we agreed";
  const bookingNotice = form.ownerDocument.createElement("div");
  if (changedBookings.length) {
    bookingNotice.className = "sd-booking-correction";
    bookingNotice.innerHTML = changedBookings.map(b => correction(b.quote + " " + result.flagged.get(b.quote))).join("");
  }
  const field = get("textarea");
  const updateNotes = () => {
    get("[data-manual]").hidden = !f.notes.value.trim();
    get("[data-manual] p").textContent = f.notes.value;
  };
  updateNotes();
  field.value = previous?.edited() ?? suggested;
  previous?.remove();
  if (changedBookings.length) form.querySelector("[data-book-next]").closest("label").before(bookingNotice);
  form.querySelector(".sd-close-heading").after(panel);
  form.querySelector("[data-more-outcome]").before(reference);
  // Keep the existing quick fields available, but don't ask for the same action twice.
  const grid = f.myStep.closest(".sd-grid");
  if (!f.myStep.value && !f.theirStep.value && !grid.closest("[data-manual-steps]")) {
    const extra = form.ownerDocument.createElement("details");
    extra.dataset.manualSteps = "";
    extra.innerHTML = "<summary>Add a step manually</summary>";
    reference.before(extra);
    extra.append(grid);
  }
  panel.addEventListener("input", ({target}) => {
    if (target.matches("select, input[type=date]")) target.toggleAttribute("data-missing", !target.value);
  });
  if (editor.assistantSlot || (!previous && !editor.customNext)) {
    const book = form.querySelector("[data-book-next]");
    editor.assistantSlot = false;
    book.checked = false;
    delete book.dataset.previous;
    delete f.nextTime.dataset.chosen;
    editor.syncDeadline(book);
  }

  return {
    source, context, updateNotes, slot: usable ? slot : null,
    remove() {
      bookingNotice.remove();
      reference.remove();
      panel.remove();
      const extra = grid.closest("[data-manual-steps]");
      if (extra) {
        form.querySelector("[data-book-next]").closest("label").before(grid);
        extra.remove();
      }
    },
    edited: () => field.value === suggested ? undefined : field.value,
    approved(command) {
      const list = reference.querySelector("[data-include-questions]")?.checked ? questions.map(q => q.question).join("\n") : "";
      const notes = [command.notes?.trim(), field.value.trim(), list].filter(Boolean).join("\n\n");
      if (notes.length > 12000) throw new Error("Shorten the notes or leave out questions. The limit is 12,000 characters.");
      const accepted = [...panel.querySelectorAll("[data-decision]:checked")].map(c => {
        const decision = c.closest("[data-suggested-decision]").querySelector("textarea");
        if (!decision.value.trim()) invalidStep(panel, decision, "Enter the decision or untick it.");
        return decision.value.trim();
      });
      const agreed = [command.decisions, ...accepted].filter(Boolean).join("\n");
      if (agreed.length > 4000) throw new Error("Shorten the decisions to 4,000 characters.");
      return { ...command, notes, decisions: agreed, commitments: collectSteps(panel, command, editor.row.open) };
    },
  };
}
