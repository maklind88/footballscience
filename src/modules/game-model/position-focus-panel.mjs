import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { gameModelPositions, gameModelSubPhases } from "./catalog.mjs";

const esc = (value) => escapeHtml(value ?? "");
const reportDateLabel = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

function sessionLabel({ title, time }) {
  return time ? `${time} · ${title}` : title;
}

function renderFocusSchedule({ focusSchedule, focusActivityId, loading, saving }) {
  if (!focusSchedule) return "";
  const { date, activities } = focusSchedule;
  const visibleDate = reportDateLabel.format(new Date(`${date}T00:00:00Z`));
  if (!activities.length) return `<p class="gm-position-focus-notice">No scheduled training on <time datetime="${esc(date)}">${esc(visibleDate)}</time>.</p>`;
  if (activities.length === 1 && focusSchedule.activityId) return `<p class="gm-position-focus-notice"><time datetime="${esc(date)}">${esc(visibleDate)}</time> · ${esc(sessionLabel(activities[0]))}</p>`;
  return `<p class="gm-position-focus-notice"><time datetime="${esc(date)}">${esc(visibleDate)}</time></p>
    <label class="gm-position-filter">Training session
      <select data-gm-focus-activity${loading || saving ? " disabled" : ""}>
        <option value="" disabled${focusActivityId ? "" : " selected"}>Choose training</option>
        ${activities.map((activity) =>
          `<option value="${esc(activity.id)}"${activity.id === focusActivityId ? " selected" : ""}>${esc(sessionLabel(activity))}</option>`).join("")}
      </select>
    </label>`;
}

export function getPositionFocusSelection(model) {
  const position = gameModelPositions.find(({ id }) => id === model.positionId);
  if (!position || !Array.isArray(model.catalog?.positionFocuses)) return null;
  if (model.focusSchedule && !model.catalog.focusSchedule?.activityId) return null;
  const saved = model.catalog.positionFocuses.find(({ positionId }) => positionId === position.id) ??
    { positionId: position.id, revision: 0, items: [] };
  const candidates = model.items.filter((item) =>
    item.kind === "individual-action" && !item.archived && item.positionIds?.includes(position.id));
  const byId = new Map(candidates.map((item) => [item.id, item]));
  const slots = [0, 1].map((index) => {
    const id = model.positionFocusDraft?.[index] ?? saved.items[index]?.id;
    return byId.get(id) ?? null;
  });
  const selected = slots.filter(Boolean);
  const published = saved.items.filter((item) => byId.get(item.id)?.revision === item.revision);
  const changed = saved.items.length !== selected.length ||
    selected.some((item, index) => item.id !== saved.items[index]?.id || item.revision !== saved.items[index]?.revision);
  return { position, saved, candidates, slots, selected, published, changed };
}

function focusOptions(candidates, activeId, otherId) {
  return gameModelSubPhases.map((phase) => {
    const actions = candidates.filter(({ subPhaseId }) => subPhaseId === phase.id);
    if (!actions.length) return "";
    return `<optgroup label="${esc(phase.label)}">${actions.map(({ id, title }) => `
      <option value="${esc(id)}"${id === activeId ? " selected" : ""}${id === otherId ? " disabled" : ""}>${esc(title)}</option>`
    ).join("")}</optgroup>`;
  }).join("");
}

function pickAction(selection, index) {
  const activeId = selection.slots[index]?.id;
  const otherId = selection.slots[1 - index]?.id;
  return `<label>Focus ${index + 1}
    <select data-gm-focus-slot="${index}">
      <option value="">No action</option>
      ${focusOptions(selection.candidates, activeId, otherId)}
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
  const { editable, saving, loading, positionFocusError, positionFocusStatus, positionFocusConflict } = model;
  const inactive = saving || loading;
  const isRemoving = !selected.length && saved.items.length;
  return editable ? `<form data-gm-position-focus aria-label="Publish position focus" aria-busy="${saving}">
      <fieldset${inactive ? " disabled" : ""}>
        <legend>Choose up to two actions for Home</legend>
        <div class="gm-position-focus-fields">
          ${pickAction(selection, 0)}
          ${pickAction(selection, 1)}
        </div>
      </fieldset>
      ${saved.items.length !== published.length ? `<p class="gm-position-focus-notice">
        An action changed or was archived. Review the selection before publishing again.
      </p>` : ""}
      ${playerPreview(selected, "Player app preview")}
      <div class="gm-position-focus-actions">
        <button type="submit" class="gm-primary"${inactive || !changed || positionFocusConflict ? " disabled" : ""}>${
          isRemoving ? "Remove player app focus" : "Publish to player app"
        }</button>
        ${positionFocusConflict ? `<button type="button" data-gm-focus-reload${inactive ? " disabled" : ""}>Reload latest</button>` : ""}
      </div>
      ${positionFocusError ? `<p data-gm-focus-feedback tabindex="-1" class="gm-position-focus-error" role="alert">${esc(positionFocusError)}</p>` :
        positionFocusStatus ? `<p data-gm-focus-feedback tabindex="-1" class="gm-position-focus-notice" role="status">${esc(positionFocusStatus)}</p>` : ""}
    </form>` : playerPreview(published, "Published position focus");
}

export function renderPositionFocusPanel(model) {
  const { catalog, catalogError, error, reloadAfterError, loading, saving, positionId } = model;
  const selection = getPositionFocusSelection(model);
  const hasPositions = Array.isArray(catalog?.positionFocuses);
  const canChoosePosition = hasPositions && (!model.focusSchedule || Boolean(catalog.focusSchedule?.activityId));
  const unavailable = catalog && !hasPositions ? "Player app focus is unavailable for this team." : "";
  const notice = catalogError || error || unavailable;
  return `<div class="gm-workspace gm-position-focus-surface">
    <section class="gm-position-focus" aria-labelledby="gm-position-focus-title">
      <header>
        <h3 id="gm-position-focus-title" data-gm-heading tabindex="-1">Player app focus</h3>
        ${selection ? `<p>${esc(selection.position.label)} · ${selection.published.length
          ? `${selection.published.length} published` : "No focus published"}</p>` : ""}
      </header>
      ${loading && !catalog ? '<p class="gm-position-focus-notice" role="status">Loading player app focus…</p>' : ""}
      ${notice ? `<p class="gm-position-focus-error" role="alert">${esc(notice)}</p>` : ""}
      ${catalogError || reloadAfterError ? `<button type="button" data-gm-reload${loading || saving ? " disabled" : ""}>Retry</button>` : ""}
      ${renderFocusSchedule(model)}
      ${canChoosePosition ? `<label class="gm-position-filter">Position
        <select data-gm-position-filter${loading || saving ? " disabled" : ""}>
          <option value="">Choose position</option>
          ${gameModelPositions.map(({ id, label }) =>
            `<option value="${esc(id)}"${id === positionId ? " selected" : ""}>${esc(label)}</option>`).join("")}
        </select>
      </label>` : ""}
      ${selection ? renderSelection(model, selection) : ""}
    </section>
  </div>`;
}
