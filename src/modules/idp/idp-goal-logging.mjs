import { activeFocusStatuses } from "./domain/idp-focus-selection.mjs";

export function renderGoalLogging(goal) {
  const enabled = goal?.playerTracksAttempts === true;
  return `<div class="idp-goal-logging">
    <label>
      <input type="checkbox" name="playerTracksAttempts" value="true" ${enabled ? "checked" : ""} aria-describedby="idp-goal-logging-help">
      <span>Let the player log weekly attempts</span>
    </label>
    ${enabled ? '<input type="hidden" name="playerTracksAttempts" value="false">' : ""}
    <small id="idp-goal-logging-help">Uses Count and Weekly. Link an active focus. After saving, share the focus first, then share the saved goal.</small>
  </div>`;
}

export function mountGoalLogging(dialog) {
  const toggle = dialog.querySelector('.idp-goal-logging input[type="checkbox"]');
  if (!toggle) return;
  const { metricType, cadence } = toggle.form.elements;
  let previous;
  toggle.addEventListener("change", () => {
    if (toggle.checked) {
      previous = { metricType: metricType.value, cadence: cadence.value };
      metricType.value = "count";
      cadence.value = "weekly";
    } else if (previous) {
      if (metricType.value === "count") metricType.value = previous.metricType;
      if (cadence.value === "weekly") cadence.value = previous.cadence;
    }
  });
}

export function validateGoalLogging(goal, detail, existing) {
  if (goal.playerTracksAttempts !== true) return;
  const focus = detail?.focuses?.find((item) => item.id === goal.focusId);
  if (goal.goalRole === "leadership" || goal.category === "Leadership") {
    throw new Error("Choose a primary or supporting goal, or turn off weekly attempts.");
  }
  if (!existing?.playerTracksAttempts && !["active", "at_risk"].includes(goal.status)) {
    throw new Error("Set the goal to Active or At Risk before enabling weekly attempts.");
  }
  if ((!existing?.playerTracksAttempts || existing.focusId !== goal.focusId) && !activeFocusStatuses.includes(focus?.status)) {
    throw new Error("Choose an active focus for weekly attempts.");
  }
  const target = Number(goal.targetValue);
  if (goal.metricType !== "count" || goal.cadence !== "weekly" || !Number.isInteger(target) || target < 1 || target > 9999) {
    throw new Error("Weekly attempts require Count, Weekly and a whole target from 1 to 9,999.");
  }
}
