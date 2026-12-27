import { gameplanCommandPhaseKeys, gameplanPhaseLabels } from "../../../gameplan-state.js";
import { renderAvatar } from "./gameplan-command-renderer.mjs";

function fields(entries, escape) {
  const rows = entries.filter(([, value]) => value).map(([label, value]) =>
    `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`);
  return rows.length ? `<dl class="gp-reading-fields">${rows.join("")}</dl>` : "";
}

function section(title, body) {
  return body ? `<section class="gp-reading-section"><h2>${title}</h2>${body}</section>` : "";
}

function disclosure(title, body) {
  return body ? `<details class="gp-reading-detail"><summary>${title}</summary>${body}</details>` : "";
}

function responsibilities(items, { escapeHtml: escape, getUserName }) {
  return items.map((item) => {
    const owner = getUserName(item.userId) || item.ownerName || "Unassigned";
    const role = item.role === "Staff role" ? "" : item.role;
    const meta = [owner, item.area && role].filter(Boolean).join(" · ");
    return `<article class="gp-reading-row">
      <h3>${escape(item.area || role || "Staff role")}</h3>
      <small>${escape(meta)}</small>
      ${fields([["Watch for", item.watchFor], ["Decision trigger", item.decisionTrigger],
        ["Halftime report", item.reportAtHalftime]], escape)}
    </article>`;
  }).join("");
}

export function renderStaffOverview(plan, model, { personal, related, keepers, evidence, publication, formatTimestamp }) {
  const { escapeHtml: escape, getUserName } = model;
  const highlighted = new Set([...personal, ...related]);
  const remaining = (plan.staffResponsibilities || []).filter((item) => !highlighted.has(item));
  const roles = section("My responsibilities", responsibilities(personal, model)) +
    section("Related to my role", responsibilities(related, model)) +
    section("Staff responsibilities", responsibilities(remaining, model));

  const meeting = plan.meeting || {};
  const approval = meeting.approvedAt
    ? `<small>${escape(["Approved", getUserName(meeting.approvedByUserId), formatTimestamp(meeting.approvedAt)].filter(Boolean).join(" · "))}</small>` : "";
  const meetingNotes = fields([["Decisions", meeting.decisions], ["Agenda", meeting.agenda]], escape);
  const supporting = section("Staff meeting", approval + meetingNotes) +
    section("Keeper brief", fields(keepers, escape)) +
    disclosure(`Analyst evidence (${plan.evidence?.length || 0})`, evidence) +
    (publication ? `<p class="gp-command-muted">${escape(publication)}</p>` : "");
  return `<section class="gp-reading" aria-label="Staff briefing">
    ${roles || supporting ? `<div class="gp-reading-columns">
      ${roles ? `<div>${roles}</div>` : ""}
      ${supporting ? `<div>${supporting}</div>` : ""}
    </div>` : `<p class="gp-command-muted">No staff assignments or meeting notes yet.</p>`}
  </section>`;
}

export function renderBriefRecipient(player, selected, escape) {
  return `<label class="gp-brief-recipient">
    <input type="checkbox" data-gameplan-player-audience="${escape(player.id)}" ${selected ? "checked" : ""}>
    ${renderAvatar(player, escape)}
    <strong>${escape(player.name)}</strong>
    <small>${escape([player.number && `#${player.number}`, player.position || player.roleGroup].filter(Boolean).join(" · "))}</small>
  </label>`;
}

function renderRecipients(recipients, escape, showNotes) {
  if (!recipients.length) return "";
  const rows = recipients.map(({ player, note, mini }) => {
    const instructions = fields([["Individual focus", note], ...mini.map((item) =>
      [item.phase || "Mini-game focus", item.principle])], escape);
    return `<li><div>${renderAvatar(player, escape)}<strong>${escape(player.name)}</strong></div>${instructions}</li>`;
  }).join("");
  const title = `Recipients (${recipients.length})`;
  const list = `<ul class="gp-recipient-list">${rows}</ul>`;
  return showNotes ? section(title, list) : disclosure(title, list);
}

export function renderBriefOverview(plan, model, { recipients, delivery, formatTimestamp }) {
  const { escapeHtml: escape, canEdit } = model;
  const brief = plan.playerBrief || {};
  const phases = fields(gameplanCommandPhaseKeys.map((key) => [gameplanPhaseLabels[key], brief.phases?.[key]]), escape);
  const focus = fields([["Team focus", brief.focus], ["Position group focus", brief.positionGroupFocus],
    ["Individual focus", brief.individualFocus]], escape);
  const shared = brief.headline || brief.message || focus || phases;
  const hasContent = shared || recipients.some(({ note, mini }) => note || mini.length);
  const published = Boolean(brief.publishedAt);
  const status = published ? `Published · ${escape(formatTimestamp(brief.publishedAt))}` : "Draft";
  const publish = canEdit && hasContent && recipients.length && !published
    ? `<button type="button" class="gp-command-primary" data-gameplan-publish-player-brief>Publish brief</button>` : "";
  const approved = !hasContent && !published ? model.focusItems.filter((item) => item.approved && item.principle) : [];
  const ready = approved.length ? section("Approved match focus", `<ol>${approved.map((item) =>
    `<li>${escape(item.principle)}</li>`).join("")}</ol>`) : "";
  const empty = !hasContent && !published && !recipients.length;
  return `<section class="gp-reading" aria-label="Player brief overview">
    ${empty ? `<p class="gp-command-muted">No player brief yet.</p>${ready}` : `
      <div class="gp-reading-columns">
        ${shared || ready ? `<div class="gp-brief-message">
          ${brief.headline ? `<h2>${escape(brief.headline)}</h2>` : ""}
          ${brief.message ? `<p>${escape(brief.message)}</p>` : ""}
          ${focus}
          ${disclosure("Phase notes", phases)}
          ${ready}
        </div>` : ""}
        <div class="gp-brief-sharing">
          <header><strong>${status}</strong>${publish}</header>
          ${recipients.length ? renderRecipients(recipients, escape, !shared && hasContent) : `<p class="gp-command-muted">No players selected.</p>`}
        </div>
      </div>
      ${delivery}
    `}
  </section>`;
}
