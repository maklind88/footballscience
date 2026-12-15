import { displayDate, e, grid, notes } from "./ui.mjs";

export const voiceFields = {
  voiceLearning: "What have you learned about yourself?",
  voiceChange: "What feels different today?",
  voiceNext: "What would you like to work on next?",
  voiceSupport: "What do you need from me?",
};

export function voiceForm(meeting) {
  return `<h4>Staff Voice</h4><small>Optional · Capture their own words with them. These answers are part of the meeting record.</small>
    ${grid(notes(voiceFields, meeting))}`;
}

export function voiceEntries(plan, includes, focus) {
  return plan.meetings.filter(m => m.status === "completed" && includes(m.date) && (!focus || m.areaId === focus))
    .sort((a,b) => (b.date + b.time).localeCompare(a.date + a.time)).flatMap(m =>
      Object.entries(voiceFields).filter(([key]) => m[key]).map(([key, question]) =>
        ({ date: m.date, text: m[key], question, areaId: m.areaId })));
}

export function voiceQuotes(plan, includes, focus) {
  const entries = voiceEntries(plan, includes, focus);
  if (!entries.length) return "";
  const item = v => `<blockquote><small>${displayDate(v.date)} · ${e(v.question)}</small><p>“${e(v.text)}”</p></blockquote>`;
  return `<section class="sd-voice"><h4>In their own words</h4>${item(entries[0])}
    ${entries.length > 1 ? `<details><summary>More from Staff Voice · ${entries.length-1}</summary>
      ${entries.slice(1).map(item).join("")}</details>` : ""}</section>`;
}
