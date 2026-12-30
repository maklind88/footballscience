import { formatScheduleDateValue } from "../schedule/events.mjs";
import { renderWorkspaceTopCardIdentity } from "../platform/workspace-top-card.mjs";
import { dateRange, editDialog, editHours, moveDate, playerDialog, playerMenuButton, renderAcademy, weekRows } from "./academy-renderer.mjs";
import { mountWeekScroll, visibleDays } from "./academy-week-scroll.mjs";
import { duration, formatHours, hoursCsv, yearHoursCsv } from "./academy-hours.mjs";

function validDay(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    date >= "1000-01-08" && date <= "9999-12-24" && formatScheduleDateValue(date) === date;
}

// Restore focus by player ID and date, even after a roster reorder.
function reference(target) {
  const node = target?.closest?.("[data-academy], [data-academy-book], [data-academy-date]");
  return node ? [node.dataset.academy || node.type, node.dataset.player, node.dataset.date].join("|") : "";
}

export function mountAcademyUI({ root, read, update, addGuest, openSession, reportHours, reportYear, setHours }) {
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
  let hasChosenDate = false;
  let view = "week";
  let annual = false;
  let editing;
  let restore;
  let expanded;
  let refreshTimer;
  let weekPosition;
  let detachWeek;
  const currentReport = () => annual ? reportYear(selected.slice(0, 4)) : reportHours(selected.slice(0, 7));

  function bindWeek(model) {
    const pane = body.querySelector(".academy-week-scroll");
    if (!pane) return;
    const label = body.querySelector("[data-academy-range]");
    const picker = body.querySelector("[data-academy-date]");
    return mountWeekScroll(pane, {
      fraction: weekPosition?.fraction,
      redraw: first => weekRows(model, first),
      onPosition(first, fraction) {
        hasChosenDate = true;
        const changed = first !== weekPosition?.first;
        weekPosition = { first, fraction };
        if (!changed) return;
        selected = first;
        picker.value = first;
        label.textContent = dateRange(first, moveDate(first, visibleDays - 1));
      },
    });
  }

  function render(message = "", focus = reference(doc.activeElement)) {
    if (signal.aborted) return;
    const model = read();
    // The roster and training dates may arrive in separate startup reads.
    // Follow the first scheduled week until the coach interacts with the calendar.
    if (!hasChosenDate || !validDay(selected)) selected = validDay(model.initialDate) ? model.initialDate : model.today;
    actions.innerHTML = playerMenuButton(model);
    detachWeek?.();
    body.innerHTML = renderAcademy(model, selected, view, view === "hours" ? currentReport() : null, expanded, weekPosition?.first);
    detachWeek = bindWeek(model);
    doc.defaultView.clearTimeout(refreshTimer);
    if (view === "hours") refreshTimer = doc.defaultView.setTimeout(() => render(), 60_000);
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
    editing = undefined;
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
    show(editDialog(player, date, model.days[date], model.scheduledHours?.[date]), target);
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

  function navigate(action, target) {
    hasChosenDate = true;
    if (action === "open") return openSession?.(target.dataset.date);
    if (action === "year" || action === "month") annual = action === "year";
    if (action === "month-detail" && validDay(target.dataset.date)) {
      annual = false;
      weekPosition = undefined;
      selected = target.dataset.date;
      expanded = target.dataset.player;
      render("", expanded ? "breakdown|" + expanded + "|" : "month||");
      const detail = body.querySelector(".ac-hours-days") || body.querySelector(".ac-hours");
      detail?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (action === "day") selected = target.dataset.date;
    if (action === "sessions" || action === "day") view = "sessions";
    if (action === "week" || action === "hours") view = action;
    if (action === "today") {
      weekPosition = undefined;
      selected = view === "hours" ? currentReport().today : read().today;
    }
    if (action === "next" || action === "previous") {
      const direction = action === "next" ? 1 : -1;
      const step = annual ? 12 : 1;
      const date = view === "hours"
        ? formatScheduleDateValue(new Date(Number(selected.slice(0, 4)), Number(selected.slice(5, 7)) - 1 + step * direction, 1))
        : moveDate(selected, direction * visibleDays);
      if (validDay(date)) {
        selected = date;
        if (view === "week" && weekPosition) {
          weekPosition = { first: moveDate(weekPosition.first, direction * visibleDays), fraction: 0 };
        } else weekPosition = undefined;
      }
    }
    render("", reference(target));
  }

  function download() {
    const report = currentReport();
    const file = new Blob(["\ufeff", annual ? yearHoursCsv(report) : hoursCsv(report)], { type: "text/csv;charset=utf-8" });
    const link = doc.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = "Academy-Hours-" + (report.year || report.month) + ".csv";
    link.click();
    doc.defaultView.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  const range = () => ({
    start: modal.querySelector("[data-arrival]").value,
    end: modal.querySelector("[data-departure]").value,
  });

  function saveHours(action) {
    if (!editing?.all) return;
    const { playerId, date, previous, all } = editing;
    const value = action === "auto-time" ? null : action === "absent" ? { absent: true } : range();
    const include = action === "save-time" && modal.querySelector("[data-hours-apply]")?.checked ? all : [];
    save(setHours({ playerId, date, value, previous, include }), date, restore);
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
    if (["previous", "next", "week", "sessions", "hours", "today", "day", "open", "month", "year", "month-detail"].includes(action)) return navigate(action, target);
    if (action === "csv" && view === "hours") return download();
    if (action === "breakdown") {
      expanded = expanded === player ? "" : player;
      return render("", reference(target));
    }
    const model = read();
    if (action === "players") return show(playerDialog(model), target);
    if (!model.canEdit) return report("Editing is unavailable.");
    if (action === "time") {
      editing = editHours(currentReport(), player, date);
      if (editing) show(editing.html, target);
      return;
    }
    if (["save-time", "auto-time", "absent"].includes(action)) return saveHours(action);
    if (action === "add") save(addGuest(modal.querySelector("select").value), selected, restore);
    if (action === "edit") {
      hasChosenDate = true;
      edit(player, date, target, model);
    }
    if (action === "choose") choose(choice, false);
    if (action === "save") choose("unavailable", true);
  }

  function onChange({ target }) {
    if (target.matches("[data-academy-date]")) {
      const date = view === "hours" ? target.value + (annual ? selected.slice(4, 7) + "-01" : "-01") : target.value;
      if (validDay(date)) {
        hasChosenDate = true;
        weekPosition = undefined;
        selected = date;
      }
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

  // Let native scrolling handle the grid itself. Route horizontal gestures
  // over its date controls and legend to the same timeline.
  host.addEventListener("wheel", event => {
    if (view !== "week" || modal.open || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
        Math.abs(event.deltaX) <= Math.abs(event.deltaY) || event.target.closest(".academy-week-scroll")) return;
    const pane = body.querySelector(".academy-week-scroll");
    if (!pane) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pane.clientWidth : 1;
    pane.scrollLeft += event.deltaX * unit;
  }, { passive: false, signal });
  host.addEventListener("click", onClick, { signal });
  host.addEventListener("change", onChange, { signal });
  modal.addEventListener("input", ({ target }) => {
    if (!target.matches("[data-arrival], [data-departure]")) return;
    const minutes = duration(range());
    modal.querySelector("output").textContent = minutes ? formatHours(minutes) : "Check arrival and departure";
    modal.querySelector(".academy-error").textContent = "";
  }, { signal });
  modal.addEventListener("cancel", close, { signal });
  host.addEventListener("error", ({ target }) => { if (target.closest?.(".academy-avatar")) target.remove(); }, { signal, capture: true });
  render();
  return {
    render,
    destroy() {
      detachWeek?.();
      doc.defaultView.clearTimeout(refreshTimer);
      controller.abort();
      close();
      host.remove();
    },
  };
}
