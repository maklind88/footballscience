import { appendMotion, motionLimit } from "./presentation-motion-builds.mjs";
import { linkedWeek, weekDayFields, withoutDaySteps } from "./presentation-week.mjs";

// Use the normal build order so timing, undo, preview and audience sync work
// the same as for other slide objects. Nothing here depends on the event list.
export function weekMotionControls(model, slide, steps) {
  if (!linkedWeek(model, slide) || model.viewOnly || slide.readOnly) return "";
  const days = steps.filter(step => weekDayFields.includes(step.field));
  const daily = days.length === weekDayFields.length && days.every((step, i) =>
    step.field === weekDayFields[i] && step.effect === "fade-in" && !step.trigger);
  const limit = motionLimit(withoutDaySteps(slide.textFieldStyles), weekDayFields);
  return `<section class="presentation-motion-group">
    <h3>Weekly schedule</h3>
    <div class="presentation-motion-scope presentation-motion-delivery" role="group" aria-label="Weekly schedule playback">
      <button type="button" data-motion-week="all" aria-pressed="${!days.length}">All at once</button>
      <button type="button" data-motion-week="daily" aria-pressed="${daily}" ${limit ? "disabled" : ""}>One day per click</button>
    </div>
    ${limit ? `<p role="status">${limit}</p>` : ""}
  </section>`;
}

export function weekMotionStyles(styles, mode) {
  const remaining = withoutDaySteps(styles);
  return mode === "all" ? remaining
    : appendMotion(remaining, weekDayFields, "fade-in", 260, {}, { delivery: "sequence" });
}
