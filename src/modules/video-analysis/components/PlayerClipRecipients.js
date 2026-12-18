import { escapeHtml } from "./renderHelpers.js";
import { maximumUnitClipPlayers } from "../services/playerClipDeliveryService.js";

export function renderClipRecipients(players, tagged, groups, active) {
  if (!players.length) return "";
  const grid = players.length > 7;
  const choices = players.map(({ id, name, number }) => {
    const words = name.trim().split(/\s+/);
    const initials = (words[0][0] + (words.length > 1 ? words.at(-1)[0] : "")).toUpperCase();
    const content = grid ? `<small>${escapeHtml(String(number ?? "") || "-")}</small><b>${escapeHtml(initials)}</b>` : escapeHtml(name);
    return `<label title="${escapeHtml(name)}">
      <input type="checkbox" name="unitPlayer" value="${escapeHtml(id)}" aria-label="${escapeHtml(name)}">
      <span>${content}</span>
    </label>`;
  }).join("");
  const options = groups.map(({ label, players }, index) => `<option value="${index}">${escapeHtml(label)} (${players.length})</option>`).join("");
  const canSelectTagged = tagged.length && tagged.length <= maximumUnitClipPlayers
    && tagged.every(({ id }) => players.some(player => player.id === id));
  return `<fieldset id="video-analysis-player-clip-unit" data-player-clip-unit aria-label="Players" ${active ? "" : "hidden"}>
    <div class="fs-clip-groups">
      ${canSelectTagged ? '<button type="button" data-select-players="tagged">Tagged</button>' : ""}
      ${options ? `<select name="unitGroup" aria-label="Player group">
        <option value="">Player group</option>${options}
      </select>` : ""}
      ${players.length <= maximumUnitClipPlayers ? '<button type="button" data-select-players="all">Full squad</button>' : ""}
      <button type="button" data-select-players="clear">Clear</button>
    </div>
    <div class="video-analysis-player-clip-share__players${grid ? " is-grid" : ""}">${choices}</div>
    <p data-player-clip-recipient-count aria-live="polite"></p>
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
