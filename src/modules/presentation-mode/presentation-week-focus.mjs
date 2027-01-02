import { linkedWeek } from "./presentation-week.mjs";

// A viewing choice scoped to the live feed. No deck edits, history or extra reads.
export function createWeekFocus(editor, refresh) {
  const { view, win } = editor;
  const stage = () => view.root?.querySelector("[data-presentation-stage] > .presentation-slide .presentation-week");
  const week = () => view.renderedModel?.scheduleWeek;

  function select(focus) {
    const current = week();
    if (!current?.days) return false;
    const index = focus?.index ?? current.focus?.index;
    current.focus = focus;
    refresh();
    const selector = focus ? ".presentation-week-focus" : ".presentation-week-columns";
    stage()?.querySelector(`${selector} [data-week-open="${index}"]`)?.focus({ preventScroll: true });
    return true;
  }

  function back() {
    return Boolean(week()?.focus && select(null));
  }

  function advance(direction) {
    const focus = week()?.focus;
    if (!focus) return false;
    const index = focus.allowed[focus.allowed.indexOf(focus.index) + direction];
    return index === undefined ? back() : select({ ...focus, index, page: 0 });
  }

  function syncButtons(prev, next) {
    const focus = week()?.focus;
    for (const [button, direction, label] of [[prev, -1, "Previous"], [next, 1, "Next"]]) {
      if (!button || (!focus && !button.hasAttribute("data-week-direction"))) continue;
      button.toggleAttribute("data-week-direction", Boolean(focus));
      if (focus) button.disabled = false;
      const inside = focus && focus.allowed[focus.allowed.indexOf(focus.index) + direction] !== undefined;
      button.title = !focus ? label + " slide" : inside ? label + " day" : "Week overview";
      button.setAttribute("aria-label", button.title);
    }
  }

  function click(event) {
    const button = event.target.closest(".presentation-week button");
    if (!button || !stage()?.contains(button)) return false;
    const model = view.renderedModel;
    const slide = model.slides[model.slideIndex];
    const current = week();
    if (button.disabled || !current?.days || linkedWeek(model, slide) !== current.start ||
        editor.tools.motionPlayback.status().preview) return true;
    if (button.hasAttribute("data-week-back")) return back();
    if (button.hasAttribute("data-week-page") && current.focus) {
      return select({ ...current.focus, page: Number(button.dataset.weekPage) });
    }
    // Only already revealed days can open, even on a slide with custom ordering.
    const allowed = current.focus?.allowed || current.days.flatMap((_, i) => {
      const target = stage().querySelector(`[data-week-open="${i}"]`);
      const day = target?.closest(".presentation-week-day");
      return target && (!day || (win.getComputedStyle(day).visibility === "visible" && day.style.opacity !== "0")) ? [i] : [];
    });
    const index = Number(button.dataset.weekOpen);
    if (allowed.includes(index)) {
      select({ slideId: slide.id, presenting: model.presenting, index, allowed, page: Number(button.dataset.weekPage || 0) });
    }
    return true;
  }
  return { click, advance, back, syncButtons };
}
