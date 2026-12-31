import { icon, rosterIdentity } from "./day-identity.mjs";
import { avatar, e, empty, matches } from "./ui.mjs";

function personChoice(row, actorId, today, profiles) {
  const { staff } = row;
  const { title, tone, booking } = rosterIdentity(row, actorId, today);
  return `<div class="sd-choice" data-tone="${tone}">
    <button type="button" class="sd-start-now" data-action="conversation" data-person="${e(staff.id)}"
      data-ref="${e(booking?.id || "new")}" aria-label="Start conversation with ${e(staff.name)}">
      ${avatar(staff)}<span class="sd-choice-name"><strong>${e(staff.name)}</strong>${title ? `<small>${e(title)}</small>` : ""}</span>
      <span class="sd-go">Start${booking ? `<time>${e(booking.time)}</time>` : ""}</span>
    </button>
    ${profiles ? `<button type="button" class="sd-person" data-action="person" data-ref="${e(staff.id)}"
      aria-label="Open profile for ${e(staff.name)}" title="View profile">
      ${icon("profile")}<span class="sd-paused-person">${e(staff.name)}</span>
    </button>` : ""}
  </div>`;
}

export function conversationRoster({ managed, actorId, today }, filters, profiles = true) {
  const match = r => matches(filters, r.staff.name, r.role);
  const people = managed.filter(r => r.staff.id !== actorId && match(r));
  const own = managed.find(r => r.staff.id === actorId);
  if (own && match(own)) people.push(own);
  return `<div class="sd-roster">${people.map(r => personChoice(r, actorId, today, profiles)).join("") ||
    empty("No staff match your search.")}</div>`;
}
