import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { createPlayerProfileAgeHelpers } from "../squad/player-profile-age-helpers.mjs";
import { playerProfilePreferredSideOptions } from "../squad/player-profile-options.mjs";
import { getPlayerProfileAgeCacheEntry } from "../squad/player-profile-runtime-accessors.mjs";
import { findSquadPlayer } from "./idp-adapter.mjs";

const { getPlayerProfileDisplayAgeValue } = createPlayerProfileAgeHelpers({
  getAgeCacheEntry(player) {
    // The standalone IDP workspace can run before the Squad facade is mounted.
    try { return getPlayerProfileAgeCacheEntry(player); }
    catch (error) {
      if (error instanceof ReferenceError) return null;
      throw error;
    }
  },
});

export function getSquadFacts({ ui, playerDetail }, context) {
  if (ui.profileView !== "player-profile" || !ui.selectedPlayerId
    || playerDetail?.profile?.playerId !== ui.selectedPlayerId) return null;
  const player = findSquadPlayer(context.getPlayerProfilesState() || {}, ui.selectedPlayerId);
  if (!player || player.deletedAt || player.archivedAt) return null;
  return {
    age: getPlayerProfileDisplayAgeValue(player),
    otherRoles: Array.isArray(player.secondaryRoles) ? player.secondaryRoles.filter(Boolean).join(", ") : "",
    side: playerProfilePreferredSideOptions.find(({ key }) => key === player.preferredSide)?.label,
  };
}

function renderFacts(profile, squad) {
  const { position, role } = profile;
  const row = (key, value) => `<div><dt>${key}</dt><dd>${escapeHtml(value || "—")}</dd></div>`;
  return `<article class="idp-bio-facts" aria-label="Player details">
    <h3>Player details</h3>
    <dl>
      ${row("Position", position)}
      ${row("Age", squad?.age)}
      ${row("Squad number", profile.squadNumber)}
      ${role && role !== position ? row("Primary role", role) : ""}
      ${squad?.otherRoles ? row("Other roles", squad.otherRoles) : ""}
      ${squad?.side ? row("Preferred side", squad.side) : ""}
    </dl>
  </article>`;
}

function guide(expanded) {
  return `<details class="idp-conversation-guide"${expanded ? " open" : ""}>
    <summary>Conversation starters</summary>
    <ul>
      <li>What do you enjoy doing away from football?</li>
      <li>When do you feel most confident on the pitch?</li>
      <li>How do you like to receive feedback?</li>
      <li>What can I do to help you feel supported?</li>
    </ul>
  </details>`;
}

const privacy = `<span class="idp-bio-privacy">
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
    <rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>
  </svg>Coaching staff only</span>`;

function renderConversation(profile, conversation) {
  const name = profile.playerName?.trim().split(/\s+/)[0] || "the player";
  const editable = conversation?.status === "ready";
  const notes = editable && conversation.notes;
  const error = conversation?.status === "unavailable";
  return `<article class="idp-bio-conversation">
    <header>
      <div><h3>Getting to know ${escapeHtml(name)}</h3>${editable ? privacy : ""}</div>
      ${editable ? `<button type="button" data-idp-action="conversation" aria-haspopup="dialog">
        ${notes ? "Edit notes" : '<span aria-hidden="true">+</span> Add notes'}</button>` : ""}
    </header>
    ${conversation?.status === "loading" ? '<p role="status">Loading conversation notes…</p>' : ""}
    ${error ? `<p role="status">Could not load notes. <button type="button" data-idp-retry-conversation>Try again</button></p>` : ""}
    ${notes ? `<p class="idp-bio-notes">${escapeHtml(notes)}</p>` : ""}
    ${guide(!notes)}
  </article>`;
}

export function renderPlayerBio(profile, squad, conversation) {
  return `<section class="idp-player-bio" aria-label="Player profile">
    ${renderFacts(profile, squad)}
    ${renderConversation(profile, conversation)}
  </section>`;
}

export function renderConversationForm({ notes }, footer) {
  return `<form class="idp-action-form" data-idp-save-conversation>
    <div class="idp-form-dialog-body">
      ${guide(false)}
      <label><span>Conversation summary</span>
        <textarea name="notes" rows="7" maxlength="1200" autofocus autocomplete="off" aria-describedby="idp-conversation-hint"
          placeholder="What matters to this player? How can we support them?">${escapeHtml(notes)}</textarea>
      </label>
      <div id="idp-conversation-hint">${privacy}<span>1,200 characters max</span></div>
    </div>
    ${footer("Save notes")}
  </form>`;
}
