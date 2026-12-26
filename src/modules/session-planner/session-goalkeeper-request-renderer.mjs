import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { getGoalkeeperRequestCoverage } from "./session-goalkeeper-requirements.mjs";

export function renderTeamGoalkeeperRequest(block, { requirement, available, squadCount = available, unconfirmed, editable = false } = {}) {
  if (!block || (!editable && !requirement)) return "";
  const title = escapeHtml(block.title || block.label || "Empty block");
  const count = requirement?.count ?? 0;
  const label = editable && count === 0 ? "GK" : `GK ${count}`;
  const { shortfall } = getGoalkeeperRequestCoverage(count, { available, unconfirmed });
  const detail = escapeHtml([
    `${count} requested`,
    Number.isInteger(squadCount) ? `Planning limit ${squadCount}` : "",
    Number.isInteger(available) ? `${available} medically available` : "",
    unconfirmed > 0 ? `${unconfirmed} medical ${unconfirmed === 1 ? "status" : "statuses"} not set` : "",
    requirement?.inherited ? "Inherited goalkeeper request" : "",
  ].filter(Boolean).join(" · "));
  const className = editable ? "session-media-goalkeeper-controls" : "session-block-gk-count";
  const blockId = escapeHtml(block.id);
  return `
    <div class="${className}" role="group" aria-label="Goalkeepers requested for ${title}"
      aria-description="${detail}" title="${detail}">
      ${editable ? `
        <button type="button" data-session-team-gk-count="${blockId}" data-session-team-gk-delta="-1"
          aria-label="Request one fewer goalkeeper for ${title}" aria-disabled="${count <= 0}">−</button>
      ` : ""}
      <span class="session-block-gk-value${shortfall ? " is-over-available" : ""}" data-session-team-gk-value>${label}</span>
      ${editable ? `
        <button type="button" data-session-team-gk-count="${blockId}" data-session-team-gk-delta="1"
          aria-label="Request one more goalkeeper for ${title}" aria-disabled="${!Number.isInteger(squadCount) || count >= squadCount}">+</button>
      ` : ""}
    </div>
  `;
}
