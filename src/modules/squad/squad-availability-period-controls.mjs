import {
  formatSquadAvailabilityPeriod,
  getRecentSquadAvailabilityPeriod,
  normalizeSquadAvailabilityPeriod,
} from "./squad-availability-period.mjs";

const formSelector = "[data-squad-availability-form]";
const errorSelector = "[data-squad-availability-error]";

export function createSquadAvailabilityPeriodControls(renderRosterListOnly) {
  function apply(form, availabilityRange) {
    form.elements.namedItem("startDate").value = availabilityRange?.startDate || "";
    form.elements.namedItem("endDate").value = availabilityRange?.endDate || "";
    form.querySelector(errorSelector).textContent = "";
    form.parentElement.querySelector("[data-squad-availability-summary]").textContent =
      formatSquadAvailabilityPeriod(availabilityRange);
    renderRosterListOnly({ availabilityRange });
  }

  function click(event) {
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

  return { click, input, submit };
}
