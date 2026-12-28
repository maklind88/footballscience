import { homeIcon } from "../home/home-icons.mjs";

// Shared by the chat launcher and the Staff bell. Only a fixed icon name
// belongs in the markup. Sender names and thread labels are set as text.
const symbols = new Map([
  ["chat", "feedback"], ["feedback", "notebook"], ["schedule", "cal"],
  ["task", "task"], ["training", "review"], ["idp", "idp"],
  ["squad", "staff"], ["reminder", "bell"],
]);

export function staffAlertBrand(kind) {
  const topic = symbols.has(kind) ? kind : "reminder";
  return `<span class="staff-alert-mark" data-alert-kind="${topic}">
    <span class="staff-alert-logo"><img src="/assets/football-science-mark.png" alt="" width="44" height="44"></span>
    <span class="staff-alert-symbol">${homeIcon(symbols.get(topic))}</span>
  </span><span class="staff-alert-name">Football Science</span>`;
}
