// Plan dates are inclusive calendar days, independent of local time and DST.
export function medicalPlanEndDate(start, duration, unit) {
  const date = new Date(start + "T00:00:00Z");
  const count = Number(duration);
  if (!Number.isSafeInteger(count) || count < 1) return "";
  if (unit === "months") {
    const day = date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth() + count);
    if (date.getUTCDate() !== day) date.setUTCDate(0);
    date.setUTCDate(date.getUTCDate() - 1);
  } else {
    date.setUTCDate(date.getUTCDate() + count * (unit === "days" ? 1 : 7) - 1);
  }
  return date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : "";
}

export function medicalPlanDays(start, end) {
  return (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
}

export function showPlanDays(form) {
  const output = form.querySelector?.("[data-plan-days]");
  if (!output) return;
  const days = medicalPlanDays(form.elements.startDate.value, form.elements.endDate.value);
  output.textContent = days > 0 ? days + (days === 1 ? " calendar day" : " calendar days") : "";
}

export function syncPlanWindow(form, changed) {
  if (!["startDate", "endDate", "duration", "durationUnit"].includes(changed)) return;
  const { startDate, endDate, duration, durationUnit } = form.elements;
  endDate.min = startDate.value;
  if (changed === "endDate") {
    showPlanDays(form);
    if (!startDate.value || !endDate.value || !endDate.validity.valid) return;
    duration.value = String(medicalPlanDays(startDate.value, endDate.value));
    durationUnit.value = "days";
  } else {
    endDate.value = medicalPlanEndDate(startDate.value, duration.value, durationUnit.value);
    showPlanDays(form);
  }
  form.querySelectorAll("[data-medical-duration-preset]").forEach(button => {
    button.classList.toggle("is-selected", button.dataset.medicalDuration === duration.value &&
      button.dataset.medicalDurationUnit === durationUnit.value);
  });
}
