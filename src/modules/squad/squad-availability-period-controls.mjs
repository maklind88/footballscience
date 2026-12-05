import {
  formatSquadAvailabilityPeriod,
  getRecentSquadAvailabilityPeriod,
  normalizeSquadAvailabilityPeriod,
} from "./squad-availability-period.mjs";

const popoverId = "squadAvailabilityPeriod";
const formSelector = "[data-squad-availability-form]";
const errorSelector = "[data-squad-availability-error]";
export const squadAvailabilityTriggerSelector = "[data-squad-availability-trigger]";

export function renderSquadAvailabilityTrigger(range, escapeHtml, { columnHeading = false } = {}) {
  const period = escapeHtml(formatSquadAvailabilityPeriod(range));
  return `
    <button type="button" class="squad-availability-period-trigger${columnHeading ? " is-column-heading" : ""}" data-squad-availability-trigger
      popovertarget="${popoverId}" aria-label="Availability period: ${period}" title="${period}">
      ${columnHeading ? '<span class="squad-availability-heading-label">Availability</span>' : ""}
      <span data-squad-availability-summary>${period}</span>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="m4 6 4 4 4-4"/>
      </svg>
    </button>`;
}

export function renderSquadAvailabilityPopover(range, escapeHtml) {
  return `
    <div id="${popoverId}" class="squad-availability-popover" data-squad-availability-popover popover="auto">
      <form class="squad-availability-period-form" data-squad-availability-form aria-label="Availability date range">
        <div class="squad-availability-period-presets">
          <button type="button" data-squad-availability-reset>Season</button>
          <button type="button" data-squad-availability-recent>Last 2 weeks</button>
        </div>
        <div class="squad-availability-period-dates">
          <label>Start date
            <input type="date" name="startDate" value="${escapeHtml(range?.startDate)}" required autofocus />
          </label>
          <label>End date
            <input type="date" name="endDate" value="${escapeHtml(range?.endDate)}" required />
          </label>
        </div>
        <p class="squad-availability-period-error" data-squad-availability-error role="alert"></p>
        <button type="submit">Apply</button>
      </form>
    </div>`;
}

function positionAvailabilityPopover(popover, trigger) {
  const { right, top, bottom } = trigger.getBoundingClientRect();
  const { clientWidth, clientHeight } = trigger.ownerDocument.documentElement;
  const gap = 8;
  const availableAbove = top - gap * 2;
  const availableBelow = clientHeight - bottom - gap * 2;
  const openBelow = availableBelow >= 224 || availableBelow >= availableAbove;

  popover.style.top = openBelow ? `${bottom + gap}px` : "auto";
  popover.style.bottom = openBelow ? "auto" : `${clientHeight - top + gap}px`;
  popover.style.setProperty("--squad-period-anchor-end", `${clientWidth - right}px`);
  popover.style.maxHeight = `${Math.max(0, openBelow ? availableBelow : availableAbove)}px`;
}

export function createSquadAvailabilityPeriodControls(renderRosterListOnly) {
  function apply(form, availabilityRange) {
    const popover = form.parentElement;
    const shell = popover.closest(".squad-board-shell");
    form.elements.namedItem("startDate").defaultValue = availabilityRange?.startDate || "";
    form.elements.namedItem("endDate").defaultValue = availabilityRange?.endDate || "";
    popover.hidePopover();
    renderRosterListOnly({ availabilityRange });
    shell.querySelector(squadAvailabilityTriggerSelector)?.focus({ preventScroll: true });
  }

  function click(event) {
    const trigger = event.target.closest(squadAvailabilityTriggerSelector);
    if (trigger) {
      const popover = trigger.ownerDocument.getElementById(popoverId);
      if (!popover.matches(":popover-open")) {
        const form = popover.querySelector(formSelector);
        form.reset();
        form.querySelector(errorSelector).textContent = "";
        positionAvailabilityPopover(popover, trigger);
      }
      return true;
    }

    const preset = event.target.closest("[data-squad-availability-recent], [data-squad-availability-reset]");
    if (!preset) return false;
    const range = preset.hasAttribute("data-squad-availability-recent") ? getRecentSquadAvailabilityPeriod() : null;
    apply(preset.closest(formSelector), range);
    return true;
  }

  function input(event) {
    const form = event.target.closest(formSelector);
    if (!form) return false;
    form.querySelector(errorSelector).textContent = "";
    return true;
  }

  function submit(event) {
    const form = event.target.closest(formSelector);
    if (!form) return false;
    event.preventDefault();
    const range = normalizeSquadAvailabilityPeriod({
      startDate: form.elements.namedItem("startDate").value,
      endDate: form.elements.namedItem("endDate").value,
    });
    if (range) {
      apply(form, range);
    } else {
      form.querySelector(errorSelector).textContent = "Choose valid dates with the start on or before the end.";
    }
    return true;
  }

  function keydown(event) {
    if (event.key !== "Escape") return false;
    const shell = event.target.closest(".squad-board-shell");
    const popover = shell?.querySelector("[data-squad-availability-popover]:popover-open");
    if (!popover) return false;
    event.preventDefault();
    popover.hidePopover();
    shell.querySelector(squadAvailabilityTriggerSelector)?.focus({ preventScroll: true });
    return true;
  }

  return { click, input, keydown, submit };
}
