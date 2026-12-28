import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { gameModelPositions, gameModelSubPhases } from "./catalog.mjs";
import {
  goalkeeperActionGroups, goalkeeperActions, goalkeeperPosition, isPreviousGoalkeeperTopic,
} from "./goalkeeper-actions.mjs";

const esc = (value) => escapeHtml(value ?? "");

function sessionLabel({ title, time }) {
  return time ? `${time} · ${title}` : title;
}

function renderFocusSchedule({ focusSchedule, focusActivityId, loading, saving }) {
  if (!focusSchedule) return "";
  const { activities, activityId } = focusSchedule;
  if (!activities.length) return '<p class="gm-position-focus-notice">No scheduled training.</p>';
  if (activities.length === 1 && activityId) return "";
  return `<select aria-label="Training session" data-gm-focus-activity${loading || saving ? " disabled" : ""}>
    <option value="" disabled${focusActivityId ? "" : " selected"}>Choose training</option>
    ${activities.map((activity) =>
      `<option value="${esc(activity.id)}"${activity.id === focusActivityId ? " selected" : ""}>${esc(sessionLabel(activity))}</option>`).join("")}
  </select>`;
}

export function getPositionFocusSelection(model) {
  const isGK = model.focusMode === "gk";
  const position = isGK ? goalkeeperPosition : gameModelPositions.find(({ id }) => id === model.positionId);
  if (!position || !Array.isArray(model.catalog?.positionFocuses)) return null;
  if ((isGK || model.focusSchedule) && !model.catalog.focusSchedule?.activityId) return null;
  const saved = model.catalog.positionFocuses.find(({ positionId }) => positionId === position.id) ??
    { positionId: position.id, revision: 0, items: [] };
  const candidates = isGK ? goalkeeperActions : model.items.filter((item) =>
    item.kind === "individual-action" && !item.archived && item.positionIds?.includes(position.id));
  const byId = new Map(candidates.map((item) => [item.id, item]));
  const slots = [0, 1].map((index) => {
    const id = model.focusByMode[model.focusMode].draft?.[index] ?? saved.items[index]?.id;
    return byId.get(id) ?? null;
  });
  const selected = slots.filter(Boolean);
  const published = saved.items.filter((item) => byId.get(item.id)?.revision === item.revision ||
    (isGK && isPreviousGoalkeeperTopic(item)));
  const changed = saved.items.length !== selected.length ||
    selected.some((item, index) => item.id !== saved.items[index]?.id || item.revision !== saved.items[index]?.revision);
  return { position, saved, candidates, slots, selected, published, changed, isGK };
}

function focusOptions({ candidates, isGK }, activeId, otherId) {
  const groups = isGK ? goalkeeperActionGroups : gameModelSubPhases.map(({ id, label }) => ({
    label, actions: candidates.filter(({ subPhaseId }) => subPhaseId === id),
  }));
  return groups.map(({ label, actions }) => {
    if (!actions.length) return "";
    return `<optgroup label="${esc(label)}">${actions.map(({ id, title }) => `
      <option value="${esc(id)}"${id === activeId ? " selected" : ""}${id === otherId ? " disabled" : ""}>${esc(title)}</option>`
    ).join("")}</optgroup>`;
  }).join("");
}

function pickAction(selection, index) {
  const activeId = selection.slots[index]?.id;
  const otherId = selection.slots[1 - index]?.id;
  return `<label>${selection.isGK ? "Action" : "Focus"} ${index + 1}
    <select data-gm-focus-slot="${index}">
      <option value="">${selection.isGK ? (index ? "Optional" : "Choose action") : "No action"}</option>
      ${focusOptions(selection, activeId, otherId)}
    </select>
  </label>`;
}

function playerPreview(items, label) {
  return items.length ? `<div class="gm-position-focus-preview">
    <h4 id="gm-position-focus-preview-title">${label}</h4>
    <ul aria-labelledby="gm-position-focus-preview-title" role="list">
      ${items.map(({ title, when }) => `<li><strong>${esc(title)}</strong><p>${esc(when)}</p></li>`).join("")}
    </ul>
  </div>` : "";
}

function renderSelection(model, selection) {
  const { saved, selected, published, changed } = selection;
  const { editable, saving, loading } = model;
  const { error, status, conflict } = model.focusByMode[model.focusMode];
  const inactive = saving || loading;
  const isRemoving = !selected.length && saved.items.length;
  const previousTopics = selection.isGK ? published.filter(isPreviousGoalkeeperTopic) : [];
  const submitLabel = selection.isGK
    ? (isRemoving ? "Remove GK focus" : "Publish to goalkeepers")
    : (isRemoving ? "Remove player app focus" : "Publish to player app");
  return editable ? `<form data-gm-position-focus aria-label="Publish position focus" aria-busy="${saving}">
      <fieldset aria-label="Choose up to two actions for Home"${inactive ? " disabled" : ""}>
        <div class="gm-position-focus-fields">
          ${pickAction(selection, 0)}
          ${pickAction(selection, 1)}
        </div>
      </fieldset>
      ${previousTopics.length ? `<p class="gm-position-focus-notice">
        Goalkeepers still see ${previousTopics.map(({ title }) => esc(title)).join(" · ")}. Publishing actions will replace this focus.
      </p>` : ""}
      ${saved.items.length !== published.length ? `<p class="gm-position-focus-notice">
        An action changed or was archived. Review the selection before publishing again.
      </p>` : ""}
      ${playerPreview(selected, "Player app preview")}
      <div class="gm-position-focus-actions">
        <button type="submit" class="gm-primary"${inactive || !changed || conflict ? " disabled" : ""}>${submitLabel}</button>
        ${conflict ? `<button type="button" data-gm-focus-reload${inactive ? " disabled" : ""}>Reload latest</button>` : ""}
      </div>
      ${error ? `<p data-gm-focus-feedback tabindex="-1" class="gm-position-focus-error" role="alert">${esc(error)}</p>` :
        status ? `<p data-gm-focus-feedback tabindex="-1" class="gm-position-focus-notice" role="status">${esc(status)}</p>` : ""}
    </form>` : playerPreview(published, "Published position focus");
}

export function renderPositionFocusPanel(model) {
  const { catalog, catalogError, error, reloadAfterError, loading, saving, positionId } = model;
  const selection = getPositionFocusSelection(model);
  const hasPositions = Array.isArray(catalog?.positionFocuses);
  const isGK = model.focusMode === "gk";
  const showStatus = selection && (!isGK || selection.published.length > 0);
  const canChoosePosition = !isGK && hasPositions && (!model.focusSchedule || Boolean(catalog.focusSchedule?.activityId));
  const unavailable = catalog && !hasPositions ? "Player app focus is unavailable for this team." : "";
  const notice = catalogError || error || unavailable;
  return `<div class="gm-workspace gm-position-focus-surface">
    <section class="gm-position-focus${isGK ? " is-goalkeeper" : ""}" aria-labelledby="gm-position-focus-title">
      <header>
        <h3 id="gm-position-focus-title" data-gm-heading tabindex="-1">${isGK ? "GK app focus" : "Player app focus"}</h3>
        ${showStatus ? `<p>${selection.published.length
          ? `${selection.published.length} published` : "Not published"}</p>` : ""}
      </header>
      ${loading && !catalog ? '<p class="gm-position-focus-notice" role="status">Loading…</p>' : ""}
      ${notice ? `<p class="gm-position-focus-error" role="alert">${esc(notice)}</p>` : ""}
      ${catalogError || reloadAfterError ? `<button type="button" data-gm-reload${loading || saving ? " disabled" : ""}>Retry</button>` : ""}
      ${renderFocusSchedule(model)}
      ${canChoosePosition ? `<select aria-label="Position" data-gm-position-filter${loading || saving ? " disabled" : ""}>
        <option value="">Choose position</option>
        ${gameModelPositions.map(({ id, label }) =>
          `<option value="${esc(id)}"${id === positionId ? " selected" : ""}>${esc(label)}</option>`).join("")}
      </select>` : ""}
      ${selection ? renderSelection(model, selection) : ""}
    </section>
  </div>`;
}
