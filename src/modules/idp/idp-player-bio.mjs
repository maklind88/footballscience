import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { renderBioPitch } from "./idp-bio-pitch.mjs";
import { meetingTopics, renderAgreement, renderMeetingSummary } from "./idp-profile-meeting.mjs";
import { conversationPlan, dayLabel, meetingLabel, profileAnswers } from "./idp-conversation-plan.mjs";

const paths = {
  edit: '<path d="m16 4 4 4M4 20l4-1L21 6l-4-4L4 15Z"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  strength: '<path d="m12 2 3 6.5 7 1-5 5 .9 7-5.9-3.3-6 3.3 1-7-5-5 7-1Z"/>',
  feedback: '<path d="M5 3h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-6 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 8h8m-8 4h5"/>',
  life: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/>',
  history: '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8m0-5v5h5m4-1v5l3 2"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1m0-15a3.6 3.6 0 0 1 0 7m2 2q4 1 4 6"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

const privacy = `<span class="idp-bio-privacy">${icon("lock")}Coaching staff only</span>`;

function guide(open = false) {
  return `<details class="idp-conversation-guide"${open ? " open" : ""}>
    <summary>Conversation starters</summary>
    <ul>${meetingTopics.map(({ question }) => `<li>${escapeHtml(question)}</li>`).join("")}</ul>
  </details>`;
}

function renderVoice(name, latest, firstConversation) {
  const hasWords = meetingTopics.some(({ key }) => latest?.[key]);
  const [first, ...others] = meetingTopics;
  return `<article class="idp-bio-voice">
    <header>
      <div>
        <h3>${hasWords ? `In ${escapeHtml(name)}’s words` : `Getting to know ${escapeHtml(name)}`}</h3>
        <small>${latest ? `${firstConversation ? "First conversation" : "Profile conversation"} · ${meetingLabel(latest)}` : "Conversation starters"}</small>
      </div>
      ${latest
        ? `<button type="button" data-idp-action="profile-meeting" data-idp-action-default="update" aria-haspopup="dialog">${icon("edit")} Update profile</button>`
        : `<button class="idp-bio-start" type="button" data-idp-action="profile-meeting" aria-haspopup="dialog">${icon("feedback")} Start conversation</button>`}
    </header>
    ${!hasWords || latest?.identity ? `<blockquote><span aria-hidden="true">“</span><p>${escapeHtml(latest?.identity || first.question)}${latest?.identity ? "”" : ""}</p></blockquote>` : ""}
    ${others.filter(({ key }) => !hasWords || latest?.[key]).map(({ key, label, question }) => `
      <div class="idp-bio-answer">
        <span>${icon(key)}</span>
        <div><h4>${escapeHtml(label)}</h4><p>${escapeHtml(latest?.[key] || question)}</p></div>
      </div>`).join("")}
  </article>`;
}

function renderHistory(name, { meetings, followUps = [] }) {
  // Both lists are newest first, with server-assigned ISO timestamps.
  const history = [...followUps, ...meetings].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return `<article class="idp-bio-archive">
    <details class="idp-bio-history">
      <summary>${icon("history")} <span>Conversation history (${history.length})</span>
        <small>${meetingLabel(history[0], { dateOnly: true })}</small></summary>
      ${history.map((entry, index) => {
        const kind = entry.reflection ? "Follow-up" : entry === meetings.at(-1) ? "First conversation" : "Profile conversation";
        return `<details>
          <summary>${meetingLabel(entry)} · ${escapeHtml(entry.coachName)} · ${kind}</summary>
          ${renderMeetingSummary(entry, name, history[index + 1])}
        </details>`;
      }).join("")}
    </details>
  </article>`;
}

function renderAppointment(day, dateStatus) {
  const month = new Date(day).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
  return `<div class="idp-bio-appointment">
    <div class="idp-bio-calendar" aria-hidden="true"><strong>${Number(day.slice(-2))}</strong>${month}</div>
    <div>
      <h3>Next conversation</h3>
      <button type="button" class="idp-bio-reschedule" data-idp-action="profile-meeting" data-idp-action-default="date"
        aria-label="Change next conversation date" aria-describedby="idp-planned-conversation" aria-haspopup="dialog">
        <span id="idp-planned-conversation">${dateStatus ? dateStatus + " · " : ""}<time datetime="${day}">${dayLabel(day)}</time></span>${icon("edit")}
      </button>
    </div>
    <button class="idp-bio-start" type="button" data-idp-action="profile-meeting" aria-haspopup="dialog">
      ${icon("feedback")} Start follow-up
    </button>
  </div>`;
}

function renderAgreements(name, conversation, playerName) {
  const plan = conversation.meetings?.length ? conversationPlan(conversation) : null;
  return `<article class="idp-bio-agreements">
    ${plan ? renderAppointment(plan.day, plan.dateStatus) : ""}
    <header>
      <h3>What we agreed</h3>
      <span class="idp-bio-together">${icon("people")} Player &amp; coach</span>
    </header>
    ${plan ? `
      ${renderAgreement(plan.latest, name, { playerName })}
      <div class="idp-bio-prompt">${icon("feedback")}<div><strong>Start with this question</strong>${escapeHtml(plan.question)}</div></div>`
      : `<p class="idp-bio-empty">Agree on one next step each during your first conversation.</p>`}
  </article>${plan ? renderHistory(name, conversation) : ""}`;
}

function renderPrivateNotes(notes) {
  return `<article class="idp-bio-private">
    <header>
      <div><h3>Staff notes</h3>${privacy}</div>
      <button type="button" data-idp-action="conversation" aria-haspopup="dialog">
        ${notes ? "Edit notes" : '<span aria-hidden="true">+</span> Add notes'}</button>
    </header>
    ${notes ? `<details><summary>Show notes</summary><p class="idp-bio-notes">${escapeHtml(notes)}</p></details>` : ""}
  </article>`;
}

function renderFallback(conversation) {
  let message = "";
  if (conversation?.status === "loading") message = '<p role="status">Loading conversations…</p>';
  if (conversation?.status === "unavailable") {
    message = '<p role="status">Could not load conversations. <button type="button" data-idp-retry-conversation>Try again</button></p>';
  }
  return `<article>${message}${guide(true)}</article>`;
}

export function renderPlayerBio(profile, squad, conversation, meetingOpen = false) {
  const name = profile.playerName?.trim().split(/\s+/)[0] || "Player";
  const ready = conversation?.status === "ready";
  const meetings = ready ? conversation.meetings || [] : [];
  return `<section class="idp-player-bio" aria-label="Player profile">
    ${renderBioPitch(profile, squad, meetings[0]?.strongFoot, ready && !meetingOpen ? conversation.positionRatings : null)}
    <div class="idp-bio-conversation">
      ${ready ? renderVoice(name, profileAnswers(conversation), meetings.length === 1) + renderAgreements(name, conversation, profile.playerName || name)
        + (meetingOpen ? "" : renderPrivateNotes(conversation.notes)) : renderFallback(conversation)}
    </div>
  </section>`;
}

export function renderConversationForm({ notes }, footer) {
  return `<form class="idp-action-form" data-idp-save-conversation>
    <div class="idp-form-dialog-body">
      ${guide()}
      <label><span>Conversation summary</span>
        <textarea name="notes" rows="7" maxlength="1200" autofocus autocomplete="off" aria-describedby="idp-conversation-hint"
          placeholder="What matters to this player? How can we support them?">${escapeHtml(notes)}</textarea>
      </label>
      <div id="idp-conversation-hint">${privacy}<span>1,200 characters max</span></div>
    </div>
    ${footer("Save notes")}
  </form>`;
}
