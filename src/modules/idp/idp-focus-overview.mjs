import { escapeHtml as escape } from "./idp-view-helpers.mjs";
import { renderLinkedGameModelAction } from "./game-model/action-renderer.mjs";
import { renderFocusWeek } from "./idp-focus-week.mjs";
import { formatIdpClipLinkLabel } from "./idp-clip-bank-renderer.mjs";
import { renderEmptyDevelopmentSlot } from "./idp-development-slot.mjs";
import { isPersistedIdpPlayerBoardInterventionId } from "./idp-player-board-helpers.mjs";
import { renderIdpPlayerSharingButton } from "./idp-player-sharing.mjs";
import { activeFocusStatuses, activeProfileFocuses, availableFocusLevels, focusLevel, focusLevels, orderedFocuses } from "./domain/idp-focus-selection.mjs";

export function mainProfileFocus(detail) {
  return activeProfileFocuses(detail).find((item) => focusLevel(item) === "main");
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
  ["exercise", "Exercise", '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M12 5v14M2.5 9h4v6h-4m19-6h-4v6h4"/><circle cx="12" cy="12" r="2.5"/>'],
];

function renderShortcuts(id, links) {
  return `<div class="idp-focus-shortcuts">${shortcuts.map(([kind, label, icon]) => {
    const count = links[kind].length;
    const name = `${count} ${label}${count === 1 ? "" : "s"}`;
    return `<button type="button" data-idp-profile-linked="${kind}" data-focus-id="${id}" aria-label="${name}" title="${name}">
      <svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>
      <span>${name}</span>
    </button>`;
  }).join("")}</div>`;
}

const priorityIcons = {
  main: shortcuts[0][2],
  secondary: '<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  personal: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
};

function renderCard(focus, detail, selectedId, expandedId, canEdit, canShare, summary, links, canReviewSeason, scoped) {
  const id = escape(focus.id);
  const expanded = focus.id === expandedId;
  const level = focusLevel(focus);
  const description = summary(focus);
  const historical = !activeFocusStatuses.includes(focus.status);
  const title = escape(focus.title || "Untitled focus");
  const disclosure = `data-idp-select-focus="${id}" aria-pressed="${focus.id === selectedId}" aria-expanded="${expanded}" aria-controls="idp-focus-detail-${id}"`;
  const control = links
    ? `data-idp-mode="card" data-focus-id="${id}" aria-label="${title}" aria-pressed="${scoped}" title="${scoped ? "Show overview" : "Show only this focus"}"`
    : disclosure;
  const more = `${expanded ? "Less" : "Details"} <span aria-hidden="true">${expanded ? "&#8722;" : "+"}</span>`;
  const indicator = scoped
    ? '<circle cx="10" cy="10" r="9"/><path d="m6 10 3 3 5-6"/>'
    : '<path d="m8 5 5 5-5 5"/>';
  return `<article class="idp-focus-card ${level === "main" ? "is-main" : ""} ${expanded ? "is-expanded" : ""}">
    <div class="idp-focus-summary">
    <div class="idp-focus-card-head">
      <span class="idp-focus-priority"><svg viewBox="0 0 24 24" aria-hidden="true">${priorityIcons[level] || ""}</svg>${escape(focusLevels[level] || "Focus")}</span>
      <div class="idp-focus-card-actions">
        ${canShare && !historical ? renderIdpPlayerSharingButton("focus", focus) : ""}
        ${canEdit ? `<button type="button" class="idp-card-action-button" data-idp-edit-focus="${id}" aria-label="Edit focus: ${escape(focus.title)}" title="Edit focus">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 20h4.5L19 9.5 14.5 5 4 15.5V20Z"></path><path d="M13.5 6 18 10.5"></path></svg>
        </button>` : ""}
      </div>
    </div>
    <button type="button" class="idp-focus-card-select" ${control}>
      <div class="idp-focus-title"><h3>${title}</h3>${links ? `<svg viewBox="0 0 20 20" aria-hidden="true">${indicator}</svg>` : ""}</div>
      <span class="idp-focus-card-description">${escape(description)}</span>
      ${links ? "" : `<span class="idp-focus-card-footer"><span>${escape(focus.category || "")}${historical ? ` &middot; ${escape(focus.status)}` : ""}</span><span class="idp-focus-disclosure">${more}</span></span>`}
    </button>
    ${links ? `<div class="idp-focus-card-footer"><span>${escape(focus.category || "")}</span>
      <button type="button" class="idp-focus-disclosure" ${disclosure} aria-label="${expanded ? "Less" : "Details"} · ${title}">${more}</button>
    </div>` : ""}
    ${links ? renderShortcuts(id, links) : ""}
    </div>
    <div class="idp-focus-card-detail" id="idp-focus-detail-${id}" ${expanded ? "" : "hidden"}>
      ${expanded && links && canReviewSeason && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(focus.id)
        ? `<div class="idp-focus-links-group"><button type="button" data-idp-review-season="${id}">Add to Season Review</button></div>` : ""}
      ${renderLinkedGameModelAction(focus.gameModelAction)}
      ${expanded ? renderFocusLinks(detail, focus.id) : ""}
    </div>
  </article>`;
}

export function renderFocusOverview(detail, { canReviewSeason = false, selectedId = "", expandedId = "", canEdit = false, canShare = false, inactive = false, summary = (focus) => focus.description || "", strengths = [], view } = {}) {
  const focuses = orderedFocuses(detail);
  const isPrevious = (focus) => ["Completed", "Archived"].includes(focus.status);
  const active = focuses.filter((focus) => !isPrevious(focus));
  const history = focuses.filter(isPrevious);
  const card = (focus) => {
    const items = !inactive && view.focuses.includes(focus) && view.links.get(focus.id);
    const editable = !inactive && focus.status !== "Archived";
    return renderCard(focus, detail, selectedId, expandedId, canEdit && editable, canShare && editable, summary, items, canReviewSeason, view.selected === focus);
  };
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
      ${focuses.length ? focuses.map(card).join("") : renderEmptyDevelopmentSlot({
        label: focusLevels[level], buttonLabel: "Add focus", action: available.includes(level) ? "new-focus" : "", defaultValue: level,
      })}
    </div>`).join("")}</div>
    ${renderFocusWeek(view.goals, { canEdit: canEdit && !inactive, detail })}
    ${history.length ? `<details class="idp-focus-history" ${history.some((focus) => focus.id === expandedId) ? "open" : ""}><summary>Previous focuses (${history.length})</summary><div class="idp-focus-card-grid">${history.map(card).join("")}</div></details>` : ""}
    ${strengths.length ? `<div class="idp-focus-strengths"><span>Player strengths</span><div class="idp-strength-row">${strengths.map((item) => `<span>${escape(item)}</span>`).join("")}</div></div>` : ""}
  </section>`;
}
