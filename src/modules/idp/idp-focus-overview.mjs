import { renderLinkedGameModelAction } from "./game-model/action-renderer.mjs";
import { renderFocusWeek } from "./idp-focus-week.mjs";
import { formatIdpClipLinkLabel } from "./idp-clip-bank-renderer.mjs";
import { renderEmptyDevelopmentSlot } from "./idp-development-slot.mjs";
import { isPersistedIdpPlayerBoardInterventionId } from "./idp-player-board-helpers.mjs";
import { renderIdpPlayerSharingButton } from "./idp-player-sharing.mjs";
import { activeFocusStatuses, availableFocusLevels, focusLevel, focusLevels, orderedFocuses } from "./domain/idp-focus-selection.mjs";

function escape(value = "") {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function mainProfileFocus(detail) {
  return orderedFocuses(detail).find((item) => item.id && !item.id.startsWith("legacy-")
    && (!item.playerId || item.playerId === detail.profile?.playerId)
    && focusLevel(item) === "main" && activeFocusStatuses.includes(item.status));
}

export function linkedFocusItems(detail, focusId) {
  const playerId = detail.profile?.playerId;
  const available = (item) => item?.id && (!(item.playerId || item.player_id) || (item.playerId || item.player_id) === playerId)
    && !item.deletedAt && !item.deleted_at && !["archived", "deleted", "hidden"].includes(String(item.status).toLowerCase());
  const linked = (item) => available(item) && (item.focusId || item.focus_id) === focusId;
  const focus = detail.focuses?.find((item) => item.id === focusId);
  if (!playerId || !available(focus)) return { goal: [], observation: [], exercise: [], clip: [] };
  const observation = (detail.evidence || []).filter(linked);
  const clipIds = new Set(observation.filter((item) => item.evidenceType === "Video Clip" && item.clipBankItemId)
    .map((item) => item.clipBankItemId));
  return {
    goal: (detail.goals || []).filter(linked),
    observation,
    exercise: (detail.interventions || []).filter((item) => linked(item) && isPersistedIdpPlayerBoardInterventionId(item.id)),
    clip: (detail.clipBank || []).filter((item) => available(item) && (item.linkedFocusId === focusId || clipIds.has(item.id))),
  };
}

function renderLinkedGroup(label, kind, items, getTitle) {
  return `<div class="idp-focus-links-group"><h4>${label} <span>${items.length}</span></h4>
    ${items.length ? `<ul>${items.map((item) => `
      <li><button type="button" data-idp-focus-link="${kind}" value="${escape(item.id)}"
        ${kind === "clip" ? `data-idp-clip-play="${escape(item.id)}" aria-haspopup="dialog"` : ""}>
        <span>${escape(getTitle(item))}</span>
      </button></li>`).join("")}</ul>` : '<p class="idp-focus-no-links">None linked</p>'}
  </div>`;
}

function renderFocusLinks(detail, focusId) {
  const links = linkedFocusItems(detail, focusId);
  return [
    renderLinkedGroup("Goals", "goal", links.goal, (item) => item.title || "Untitled goal"),
    renderLinkedGroup("Observations", "observation", links.observation, (item) => item.note || item.evidenceType || "Observation"),
    renderLinkedGroup("Exercises", "exercise", links.exercise, (item) => item.title || "Individual exercise"),
    renderLinkedGroup("Clips", "clip", links.clip, formatIdpClipLinkLabel),
  ].join("");
}

const shortcuts = [
  ["goal", "Goal", '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'],
  ["clip", "Video", '<rect x="2" y="6" width="13" height="12" rx="2"/><path d="m15 10 7-4v12l-7-4"/>'],
  ["exercise", "Exercise", '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>'],
];

function renderShortcuts(id, links) {
  return `<div class="idp-focus-shortcuts">${shortcuts.map(([kind, label, icon]) => {
    const count = links[kind].length;
    return `<button type="button" data-idp-profile-linked="${kind}" data-focus-id="${id}">
      <svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>
      <span>${count} ${label}${count === 1 ? "" : "s"}</span>
    </button>`;
  }).join("")}</div>`;
}

function renderCard(focus, detail, selectedId, expandedId, canEdit, canShare, summary, links) {
  const id = escape(focus.id);
  const expanded = focus.id === expandedId;
  const level = focusLevel(focus);
  const description = summary(focus);
  const historical = !activeFocusStatuses.includes(focus.status);
  return `<article class="idp-focus-card ${level === "main" ? "is-main" : ""} ${expanded ? "is-expanded" : ""} ${links ? "is-featured" : ""}">
    <div class="idp-focus-summary">
    <div class="idp-focus-card-head">
      <span class="idp-focus-priority">${escape(focusLevels[level] || "Focus")}</span>
      ${links && focus.category ? `<span class="idp-focus-category">${escape(focus.category)}</span>` : ""}
      <div class="idp-focus-card-actions">
        ${canShare && !historical ? renderIdpPlayerSharingButton("focus", focus) : ""}
        ${canEdit ? `<button type="button" class="idp-card-action-button" data-idp-edit-focus="${id}" aria-label="Edit focus: ${escape(focus.title)}" title="Edit focus">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 20h4.5L19 9.5 14.5 5 4 15.5V20Z"></path><path d="M13.5 6 18 10.5"></path></svg>
        </button>` : ""}
      </div>
    </div>
    <button type="button" class="idp-focus-card-select" data-idp-select-focus="${id}" aria-pressed="${focus.id === selectedId}" aria-expanded="${expanded}" aria-controls="idp-focus-detail-${id}">
      <h3>${escape(focus.title || "Untitled focus")}</h3>
      <span class="idp-focus-card-description">${escape(description)}</span>
      <span class="idp-focus-card-footer">${links ? "" : `<span>${escape(focus.category || "")}${historical ? ` &middot; ${escape(focus.status)}` : ""}</span>`}<span class="idp-focus-disclosure">${expanded ? "Less" : "Details"} <span aria-hidden="true">${expanded ? "&#8722;" : "+"}</span></span></span>
    </button>
    ${links ? renderShortcuts(id, links) : ""}
    </div>
    ${links ? renderFocusWeek(links.goal, { canEdit, detail }) : ""}
    <div class="idp-focus-card-detail" id="idp-focus-detail-${id}" ${expanded ? "" : "hidden"}>
      ${renderLinkedGameModelAction(focus.gameModelAction)}
      ${expanded ? renderFocusLinks(detail, focus.id) : ""}
    </div>
  </article>`;
}

export function renderFocusOverview(detail, { selectedId = "", expandedId = "", canEdit = false, canShare = false, inactive = false, summary = (focus) => focus.description || "", strengths = [], main, links } = {}) {
  const focuses = orderedFocuses(detail);
  const isPrevious = (focus) => ["Completed", "Archived"].includes(focus.status);
  const active = focuses.filter((focus) => !isPrevious(focus));
  const history = focuses.filter(isPrevious);
  const card = (focus) => renderCard(focus, detail, selectedId, expandedId, canEdit && !inactive, canShare && !inactive, summary, main === focus ? links : null);
  const available = canEdit && !inactive ? availableFocusLevels(detail) : [];
  const slots = Object.keys(focusLevels).map((level) => ({ level, focuses: [] }));
  for (const focus of active) {
    const slot = slots.find(({ level }) => level === focusLevel(focus)) || slots[0];
    slot.focuses.push(focus);
  }
  const canAddToFilledSlot = slots.some(({ level, focuses }) => focuses.length && available.includes(level));
  return `<section class="idp-focus-overview idp-current-focus-card" aria-label="Development focuses">
    ${canAddToFilledSlot ? '<button type="button" class="idp-focus-overview-add" data-idp-action="new-focus"><span aria-hidden="true">+</span> Add focus</button>' : ""}
    <div class="idp-focus-card-grid">${slots.map(({ level, focuses }) => `<div class="idp-focus-slot" data-idp-focus-slot="${level}">
      ${focuses.length ? focuses.map(card).join("") : main && level !== "main" && available.includes(level)
        ? `<button type="button" class="idp-focus-add-secondary" data-idp-action="new-focus" data-idp-action-default="${level}" aria-label="Add focus (${focusLevels[level]})"><span aria-hidden="true">+</span> ${focusLevels[level]}</button>`
        : renderEmptyDevelopmentSlot({
        label: focusLevels[level], buttonLabel: "Add focus", action: available.includes(level) ? "new-focus" : "", defaultValue: level,
      })}
    </div>`).join("")}</div>
    ${history.length ? `<details class="idp-focus-history" ${history.some((focus) => focus.id === expandedId) ? "open" : ""}><summary>Previous focuses (${history.length})</summary><div class="idp-focus-card-grid">${history.map(card).join("")}</div></details>` : ""}
    ${strengths.length ? `<div class="idp-focus-strengths"><span>Player strengths</span><div class="idp-strength-row">${strengths.map((item) => `<span>${escape(item)}</span>`).join("")}</div></div>` : ""}
  </section>`;
}
