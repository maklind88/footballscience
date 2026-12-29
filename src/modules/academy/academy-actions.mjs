import { formatScheduleDateValue } from "../schedule/events.mjs";
import { renderWorkspaceTopCardIdentity } from "../platform/workspace-top-card.mjs";
import { editDialog, importDialog, moveDate, playerDialog, playerMenuButton, renderAcademy } from "./academy-renderer.mjs";

function validDay(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    date >= "1000-01-08" && date <= "9999-12-24" && formatScheduleDateValue(date) === date;
}

// Restore focus by player ID and date, even after a roster reorder.
function reference(target) {
  const node = target?.closest?.("[data-academy], [data-academy-book], [data-academy-date]");
  return node ? [node.dataset.academy || node.type, node.dataset.player, node.dataset.date].join("|") : "";
}

export function mountAcademyUI({ root, read, update, addGuest, importSchedule, openSession }) {
  const doc = root.ownerDocument;
  const controller = new doc.defaultView.AbortController();
  const { signal } = controller;
  const host = doc.createElement("div");
  host.className = "academy-room academy-workspace";
  host.innerHTML = `<header class="workspace-top-card">
      ${renderWorkspaceTopCardIdentity({ title: "Academy" })}
      <div class="workspace-top-card__actions academy-actions"></div>
    </header>
    <div class="academy-body"></div>
    <div role="status" class="academy-feedback"></div>
    <dialog aria-labelledby="academy-heading" class="academy-dialog"></dialog>`;
  root.replaceChildren(host);
  const actions = host.querySelector(".academy-actions");
  const body = host.querySelector(".academy-body");
  const notice = host.querySelector(".academy-feedback");
  const modal = host.querySelector(".academy-dialog");
  let selected;
  let view = "week";
  let editing;
  let preview;
  let restore;

  function render(message = "", focus = reference(doc.activeElement)) {
    if (signal.aborted) return;
    const model = read();
    if (!validDay(selected)) selected = validDay(model.initialDate) ? model.initialDate : model.today;
    actions.innerHTML = playerMenuButton(model);
    body.innerHTML = renderAcademy(model, selected, view);
    notice.textContent = typeof message === "string" ? message : "";
    if (modal.open && !model.canEdit && !modal.querySelector(".academy-members")) close();
    if (!modal.open && focus) {
      const candidates = [...host.querySelectorAll("[data-academy], [data-academy-book], [data-academy-date]")];
      candidates.find(node => reference(node) === focus)?.focus({ preventScroll: true });
    }
  }

  function close() {
    modal.close();
    modal.replaceChildren();
    editing = preview = undefined;
  }

  function show(html, target) {
    if (!modal.open) restore = reference(target);
    modal.innerHTML = html;
    if (!modal.open) modal.showModal();
    modal.querySelector("[autofocus], [data-academy-guest]")?.focus();
  }

  function report(message) {
    const text = message || "Could not save this change. Try again.";
    if (modal.open) modal.querySelector(".academy-error").textContent = text;
    else render(text);
  }

  function save(result, date, focus) {
    if (!result?.ok) return report(result?.message);
    if (validDay(date)) selected = date;
    if (modal.open) close();
    render(result.message, focus);
  }

  function edit(playerId, date, target, model) {
    const player = model.players.find(p => p.id === playerId);
    if (!player || !validDay(date)) return;
    editing = { playerId, date };
    show(editDialog(player, date, model.days[date]), target);
  }

  function choose(status, commit) {
    if (!editing) return;
    if (status === "unavailable" && !commit) {
      for (const button of modal.querySelectorAll("[data-choice]")) {
        button.setAttribute("aria-pressed", String(button.dataset.choice === status));
      }
      modal.querySelector("[data-academy-reasons]").hidden = false;
      modal.querySelector("select").focus();
      return;
    }
    const reason = commit ? modal.querySelector("select").value : "";
    const custom = reason === "custom" ? modal.querySelector("[data-academy-custom]").value.trim() : reason;
    if (reason === "custom" && !custom) return report("Enter a reason or select No reason.");
    save(update({ ...editing, status, reason: custom }), editing.date, restore);
  }

  function resetPreview() {
    preview = undefined;
    modal.querySelector(".academy-preview").hidden = true;
    modal.querySelector(".academy-error").textContent = "";
    modal.querySelector('[data-academy="confirm"]').hidden = true;
    const button = modal.querySelector('[data-academy="preview"]');
    button.hidden = false;
    button.disabled = !modal.querySelector("textarea").value.trim();
  }

  function transfer(confirm) {
    const text = modal.querySelector("textarea").value;
    if (!text.trim() || (confirm && text !== preview)) return resetPreview();
    const result = importSchedule(text, confirm);
    if (!result?.ok) {
      resetPreview();
      return report(result?.message);
    }
    if (confirm) {
      view = "week";
      return save(result, result.initialDate || read().initialDate, "players||");
    }
    preview = text;
    const note = modal.querySelector(".academy-preview");
    note.textContent = result.message;
    note.hidden = false;
    modal.querySelector('[data-academy="preview"]').hidden = true;
    modal.querySelector('[data-academy="confirm"]').hidden = false;
  }

  function navigate(action, target) {
    if (action === "open") return openSession?.(target.dataset.date);
    if (action === "day") selected = target.dataset.date;
    if (action === "sessions" || action === "day") view = "sessions";
    if (action === "week") view = "week";
    if (action === "today") selected = read().today;
    if (action === "next" || action === "previous") {
      const date = moveDate(selected, action === "next" ? 7 : -7);
      if (validDay(date)) selected = date;
    }
    render("", reference(target));
  }

  function onClick(event) {
    if (event.target === modal) {
      const rect = modal.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
      return;
    }
    const target = event.target.closest("[data-academy]");
    if (!target || target.disabled) return;
    const { academy: action, player, date, choice } = target.dataset;
    if (action === "close") return close();
    if (["previous", "next", "week", "sessions", "today", "day", "open"].includes(action)) return navigate(action, target);
    const model = read();
    if (action === "players") return show(playerDialog(model), target);
    if (!model.canEdit) return report("Editing is unavailable.");
    if (action === "import") show(importDialog(), target);
    if (action === "preview" || action === "confirm") transfer(action === "confirm");
    if (action === "add") save(addGuest(modal.querySelector("select").value), selected, restore);
    if (action === "edit") edit(player, date, target, model);
    if (action === "choose") choose(choice, false);
    if (action === "save") choose("unavailable", true);
  }

  function onChange({ target }) {
    if (target.matches("[data-academy-date]")) {
      if (validDay(target.value)) selected = target.value;
      return render("", reference(target));
    }
    if (target.matches("[data-academy-guest]")) modal.querySelector('[data-academy="add"]').disabled = !target.value;
    if (target.matches("[data-academy-reason]")) {
      const custom = modal.querySelector("[data-academy-custom]");
      custom.parentElement.hidden = target.value !== "custom";
      if (!custom.parentElement.hidden) custom.focus();
    }
    if (target.matches("[data-academy-book]")) {
      if (!read().canEdit || target.disabled) return render();
      const { player: playerId, date } = target.dataset;
      const status = target.checked ? "scheduled" : "available";
      save(update({ playerId, date, status, reason: "" }), date, reference(target));
    }
  }

  host.addEventListener("click", onClick, { signal });
  host.addEventListener("change", onChange, { signal });
  modal.addEventListener("cancel", close, { signal });
  modal.addEventListener("input", ({ target }) => { if (target.matches("[data-academy-tsv]")) resetPreview(); }, { signal });
  host.addEventListener("error", ({ target }) => { if (target.closest?.(".academy-avatar")) target.remove(); }, { signal, capture: true });
  render();
  return {
    render,
    destroy() {
      controller.abort();
      close();
      host.remove();
    },
  };
}
