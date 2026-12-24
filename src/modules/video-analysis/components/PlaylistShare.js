import { escapeHtml } from "./renderHelpers.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { maximumCoachMessageLength } from "../services/playerClipDeliveryService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";

export function renderPlaylistOrder(plan) {
  const rows = plan.map(({ clip, range }) => `<li>${escapeHtml(clip.subPhase || clip.phase || clip.matchTitle || "Clip")}
    <span>${formatVideoTime(range.startMs)} &ndash; ${formatVideoTime(range.endMs)}</span></li>`);
  return `<ol class="fs-share-order" aria-label="Clip order">${rows.join("")}</ol>`;
}

export function renderPlaylistShare(entry, link, nativeShare) {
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
        <p>Only staff with team access can open this list. Playback may require the original video.</p>
        <input type="text" aria-label="Staff playlist link" value="${escapeHtml(link)}" readonly>
        <footer>
          ${nativeShare ? `<button type="button" data-native>${playerHeaderIcon("share2")} Share link</button>` : ""}
          <button type="button" class="video-analysis-clip-editor__save" data-copy>${playerHeaderIcon("copy")} Copy link</button>
        </footer>
        <p role="status" hidden></p>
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
