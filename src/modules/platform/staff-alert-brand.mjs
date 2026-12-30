import { homeIcon } from "../home/home-icons.mjs";

// Fixed names only. Sender names and thread labels are set as text.
const symbols = new Map([
  ["chat", ["feedback", "Chat"]], ["feedback", ["notebook", "Feedback"]],
  ["schedule", ["cal", "Schedule"]], ["task", ["task", "Tasks"]],
  ["training", ["review", "Training"]], ["idp", ["idp", "IDP"]],
  ["squad", ["staff", "Squad Room"]], ["reminder", ["bell", "Reminders"]],
]);

export function staffAlertBrand(kind) {
  const topic = symbols.has(kind) ? kind : "reminder";
  const [icon, name] = symbols.get(topic);
  return `<span class="staff-alert-mark" data-alert-kind="${topic}">
    <span class="staff-alert-logo"><img src="/assets/football-science-mark.png" alt="" width="44" height="44"></span>
    <span class="staff-alert-symbol">${homeIcon(icon)}</span>
  </span><span class="staff-alert-name">Football Science · ${name}</span>`;
}
