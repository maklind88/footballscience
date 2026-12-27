import { playerPortraitUrl } from "../../core/player-portrait.mjs";
import { handleScoutingLocalSearch } from "./scouting-local-search.mjs";

// Present a player's squad identity without looking up external scouting records.
export function squadPortrait(player, escapeHtml) {
  const parts = String(player.name || "").trim().split(/\s+/);
  const initials = (parts[0]?.[0] || "") + (parts.length > 1 ? parts.at(-1)[0] : "");
  const number = /^\d{1,3}$/.test(player.number) ? player.number : "";
  const photo = playerPortraitUrl(player);
  // Never contact third-party roster hosts when a board is opened.
  const valid = /^\/(?![\/\\])[^\s\\]+$/.test(photo) || /^data:image\/(?:jpeg|png|webp|avif);base64,/i.test(photo);
  return `<span class="scouting-my-team-avatar" aria-hidden="true">${escapeHtml(number || initials)}
    ${valid ? `<img src="${escapeHtml(photo)}" alt="" loading="lazy" decoding="async" draggable="false" referrerpolicy="no-referrer" onload="this.classList.add('is-loaded')" onerror="this.remove()" />` : ""}
  </span>`;
}

export function squadName(name) {
  const parts = String(name || "").trim().split(/\s+/);
  if (parts.length < 2 || name.length <= 12) return name;
  const rest = parts.slice(1).join(" ");
  return rest.length > 10 ? rest : `${parts[0][0]}. ${rest}`;
}

export function renderPitchPlayer(player, { slot, alternatives = [], isInspected }, escapeHtml) {
  const names = [player, ...alternatives].map((item) => item.name || "Unnamed player");
  const first = names[0].length > 16 ? squadName(names[0]) : names[0];
  const next = alternatives.length ? squadName(names[1]) : "";
  return `<button type="button" class="scouting-position-player" data-scouting-inspect-position="${escapeHtml(slot.id)}"
      aria-expanded="${Boolean(isInspected)}" ${isInspected ? 'aria-controls="scouting-position-inspector"' : ""}
      title="${escapeHtml(names.join(", "))}" aria-label="${escapeHtml(slot.label + ": " + names.join(", ") + ", position depth")}">
    ${squadPortrait(player, escapeHtml)}
    <strong>${escapeHtml(first)}</strong>
    ${next ? `<span class="scouting-lineup-next"><span>${escapeHtml(next)}</span>${alternatives.length > 1 ? `<b>+${alternatives.length - 1}</b>` : ""}</span>` : ""}
  </button>`;
}

export function renderSquadPicker(players, deps) {
  const { escapeHtml } = deps;
  if (!players.length || !deps.canEdit()) return "";
  return `<dialog class="scouting-squad-picker" aria-labelledby="scouting-squad-picker-title">
    <header>
      <h3 id="scouting-squad-picker-title">Add player</h3>
      <form method="dialog"><button type="submit" aria-label="Cancel placement" title="Cancel placement">&times;</button></form>
    </header>
    <input type="search" placeholder="Name or position" aria-label="Search unassigned players" autocomplete="off" autofocus />
    <div class="scouting-picker-results">
      ${players.map((player) => `<button type="button" data-scouting-place-player="${escapeHtml(deps.getMyTeamPlayerId(player))}">
        <strong>${escapeHtml(player.name)}</strong>
        <span>${escapeHtml([player.position, player.status].filter(Boolean).join(" / "))}</span>
      </button>`).join("")}
      <p class="scouting-muted" role="status" hidden>No matching players</p>
    </div>
  </dialog>`;
}

export function openSquadPicker(role, deps) {
  const dialog = deps.getWorkspaceRoot()?.querySelector(".scouting-squad-picker");
  if (!dialog || !deps.canEdit()) return;
  dialog.dataset.role = role;
  dialog.querySelector("h3").textContent = `Add player to ${role.toUpperCase()}`;
  const input = dialog.querySelector("input");
  input.value = "";
  handleScoutingLocalSearch(input);
  dialog.showModal();
}
