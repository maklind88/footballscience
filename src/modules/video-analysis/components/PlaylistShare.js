import { escapeHtml } from "./renderHelpers.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { canManageLibrary, libraryAccessButton } from "./LibraryAccess.js";
import { maximumCoachMessageLength } from "../services/playerClipDeliveryService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";

export function renderPlaylistOrder(plan) {
  const rows = plan.map(({ clip, range, pauseMs }) => `<li>${escapeHtml(clip.subPhase || clip.phase || clip.matchTitle || "Clip")}
    <span>${formatVideoTime(range.startMs)} &ndash; ${formatVideoTime(range.endMs)}${pauseMs ? ` + ${pauseMs / 1000} s pause` : ""}</span></li>`);
  return `<ol class="fs-share-order" aria-label="Clip order">${rows.join("")}</ol>`;
}

export function renderStaffRecipients(staff) {
  const roles = { coach: "Coach", analyst: "Analyst", "club-admin": "Club admin", "team-admin": "Team admin",
    admin: "Admin", performance: "Performance", scout: "Scout" };
  const group = (role, label) => {
    const count = staff.filter(person => person.role === role).length;
    return `<button type="button" data-staff-role="${role}" aria-pressed="false" ${count ? "" : "disabled"}>${label} (${count})</button>`;
  };
  return `<div class="fs-clip-groups" role="group" aria-label="Select by role">
      ${group("coach", "Coaches")}${group("analyst", "Analysts")}
      <button type="button" data-clear-staff disabled>Clear</button>
    </div>
    <input type="search" placeholder="Search staff" aria-label="Search staff">
    <div class="video-analysis-player-clip-share__players" role="group" aria-label="Team staff">
      ${staff.map(person => `<label>
        <input type="checkbox" name="staffMember" value="${escapeHtml(person.id)}" data-role="${escapeHtml(person.role)}">
        <span>${escapeHtml(person.name)}</span><small>${escapeHtml(roles[person.role] || "Staff")}</small>
      </label>`).join("")}
      <p data-no-staff hidden>No matching staff</p>
    </div>
    <p data-selected-staff hidden></p>`;
}

export function renderPlaylistShare(entry, link, nativeShare, context) {
  return `<header><h2 id="fs-share-title">Share playlist</h2>
    <button type="button" aria-label="Close" data-dismiss>${playerHeaderIcon("x")}</button></header>
    <form>
      <div class="fs-playlist-identity"><strong data-list-title>${escapeHtml(entry.title)}</strong>
        <p data-list-count>${entry.clipCount == null ? "" : `${entry.clipCount} ${entry.clipCount === 1 ? "clip" : "clips"}`}</p></div>
      <div class="fs-share-mode" role="group" aria-label="Share with">
        <button type="button" data-mode="staff" aria-pressed="true">Staff</button>
        <button type="button" data-mode="players" aria-pressed="false">Players</button>
      </div>
      <section data-staff class="fs-clip-options">
        <fieldset data-staff-options hidden></fieldset>
        <p role="status">Loading team staff...</p>
        <button type="button" data-staff-retry hidden>Retry</button>
        <div class="fs-staff-access-line">
          <p class="fs-staff-access">Playlists &rsaquo; Shared with me</p>
          ${canManageLibrary(context) ? libraryAccessButton() : ""}
        </div>
        <input type="text" aria-label="Staff playlist link" value="${escapeHtml(link)}" readonly hidden>
        <footer>
          <button type="button" data-copy>${playerHeaderIcon("copy")} Copy link</button>
          ${nativeShare ? `<button type="button" data-native aria-label="Share link" title="Share link">${playerHeaderIcon("share2")}</button>` : ""}
          <button type="button" class="video-analysis-clip-editor__save" data-staff-send disabled>Share</button>
        </footer>
      </section>
      <section data-players class="fs-clip-options" hidden>
        <p>Players receive separate, numbered clips in the Player App. Original footage only, without notes or drawings.</p>
        <div data-options class="fs-clip-options">
          <div data-recipients></div>
          <label><span>Message to players (optional)</span>
            <textarea maxlength="${maximumCoachMessageLength}" rows="2"></textarea></label>
          <div data-sources class="fs-clip-options"></div>
          <input type="file" hidden accept="video/*,.mkv,.mov,.m4v">
        </div>
        <section data-clip-confirmation hidden></section>
        <p role="status" hidden></p>
        <footer>
          <button type="button" data-back>Cancel</button>
          <button type="button" class="video-analysis-clip-editor__save" data-next disabled>Review</button>
        </footer>
      </section>
    </form>`;
}
