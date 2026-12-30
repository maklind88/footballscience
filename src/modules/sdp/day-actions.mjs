import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { calendarFile } from "./meeting.mjs";
import { savedConversation } from "./recap.mjs";
import { button, displayDate } from "./ui.mjs";

export function confirmDeletion(model, person, id, win, signal) {
  const row = model.managed.find(r => r.staff.id === person);
  const meeting = row?.plan.meetings.find(m => m.id === id);
  if (!model.admin || !meeting || !["completed", "cancelled"].includes(meeting.status)) return false;
  const confirmation = confirmPlatformAction({
    win, signal, tone: "danger", eyebrow: "Past conversations", title: "Delete conversation?",
    message: `${row.staff.name} · ${displayDate(meeting.date)} at ${meeting.time} · ${meeting.status}\n\n` +
      "This permanently removes the conversation and its notes. Bookings, commitments and private notes stay.",
    confirmLabel: "Delete conversation",
  });
  // A repeated Enter on the trash button must never confirm deletion.
  win.document.querySelector("[data-platform-confirm-layer] .platform-confirm-actions [data-platform-confirm-cancel]")?.focus({ preventScroll: true });
  return confirmation;
}

export function download(url, name) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.referrerPolicy = "no-referrer";
  link.click();
}

export function exportBooking(win, editor) {
  const meeting = editor.row.plan.meetings.find(m => m.id === editor.ref);
  const url = URL.createObjectURL(new Blob([calendarFile(meeting)], { type: "text/calendar" }));
  download(url, "development-meeting.ics");
  win.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const home = () => ({ page: "overview", person: "", filters: {}, staffFilters: null, paused: null, meetingId: "" });

export function selectDay(root, filters, ref, paint) {
  if (!ref) {
    const toggle = root.querySelector('[data-action="toggleDay"]');
    filters.dayOpen = !filters.dayOpen;
    toggle.setAttribute("aria-expanded", String(filters.dayOpen));
    root.querySelector("#sd-items").dataset.expanded = String(filters.dayOpen);
    return;
  }
  Object.assign(filters, { dayKey: ref, dayOpen: false, search: "" });
  paint();
  const card = root.querySelector("#sd-selection");
  card?.focus({ preventScroll: true });
  const top = card?.getBoundingClientRect().top;
  const viewport = root.closest(".platform-content")?.getBoundingClientRect();
  if (top < (viewport?.top || 0) || top > root.ownerDocument.defaultView.innerHeight / 2) {
    card.scrollIntoView({ block: "start" });
  }
}

// Keep the editor and draft only in the currently mounted workspace.
export function pause(root, state, editor, paint) {
  editor.clock?.stop();
  editor.listener?.interrupt();
  editor.el.close();
  editor.el.remove();
  Object.assign(state, home(), { paused: editor });
  paint();
  root.querySelector('[data-action="resumeConversation"]').focus();
}

export function resume(root, state) {
  const editor = state.paused;
  state.paused = null;
  root.querySelector(".sd-paused")?.remove();
  root.append(editor.el);
  editor.el.showModal();
  editor.clock?.start();
  editor.el.querySelector("[data-advance]:not([hidden]), [data-finish]")?.focus({ preventScroll: true });
  return editor;
}

export function showCompletion(root, state, before, after, command, paint) {
  const meeting = savedConversation(before, after, state.person, command);
  state.meetingId = meeting?.id || "";
  paint();
  if (state.page === "recap") {
    root.querySelector(".sd-content").focus({ preventScroll: true });
    root.scrollIntoView({ block: "start" });
  } else {
    const notice = root.querySelector(".sd-message");
    notice.innerHTML = "Meeting completed. " + (meeting ?
      button("reflection", "Leadership reflection", meeting.id, "quiet", state.person) : "");
    notice.scrollIntoView({ block: "nearest" });
  }
}
