import { escapeHtml } from "./renderHelpers.js";
import { maximumUnitClipPlayers } from "../services/playerClipDeliveryService.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";

export function renderClipRecipients(players, tagged, groups, active) {
  if (!players.length) return "";
  const choices = players.map(({ id, name, number }) => {
    return `<label title="${escapeHtml(name)}">
      <input type="checkbox" name="unitPlayer" value="${escapeHtml(id)}" aria-label="${escapeHtml(name)}">
      ${number != null && number !== "" ? `<small>${escapeHtml(String(number))}</small>` : ""}
      <span>${escapeHtml(name)}</span>
    </label>`;
  }).join("");
  const options = groups.map(({ label, players }, index) => `<option value="${index}">${escapeHtml(label)} (${players.length})</option>`).join("");
  const canSelectTagged = tagged.length && tagged.length <= maximumUnitClipPlayers
    && tagged.every(({ id }) => players.some(player => player.id === id));
  return `<fieldset id="video-analysis-player-clip-unit" data-player-clip-unit aria-label="Players" ${active ? "" : "hidden"}>
    <div class="fs-clip-tally"><strong>Players</strong><span data-player-clip-recipient-count aria-live="polite"></span></div>
    <label class="fs-clip-search">${playerHeaderIcon("search")}
      <input type="search" aria-label="Find player" placeholder="Name or number" autocomplete="off">
    </label>
    <div class="fs-clip-groups">
      ${canSelectTagged ? '<button type="button" data-select-players="tagged">Tagged</button>' : ""}
      ${options ? `<select name="unitGroup" aria-label="Player group">
        <option value="">Player group</option>${options}
      </select>` : ""}
      ${players.length <= maximumUnitClipPlayers ? '<button type="button" data-select-players="all">Full squad</button>' : ""}
      <button type="button" data-select-players="clear">Clear</button>
    </div>
    <div class="video-analysis-player-clip-share__players">${choices}<p data-no-players hidden>No matching players</p></div>
    <p data-player-clip-selected-names></p>
  </fieldset>`;
}

export function renderClipConfirmation({ selection, title, message, time }) {
  return `<strong>${escapeHtml(title)}</strong>
    <div class="fs-clip-range">${escapeHtml(time)}</div>
    <b>Recipients (${selection.length})</b>
    <div class="fs-clip-names">${selection.map(({ name }) => `<span>${escapeHtml(name)}</span>`).join("")}</div>
    ${message ? `<p>${escapeHtml(message)}</p>` : ""}`;
}
