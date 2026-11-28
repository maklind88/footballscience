// Keep browsing separate from the selected session and bound the rendered date window.
export function createSessionPlannerDateNavigation({ getStrip, renderRange, shiftDate, win }) {
  const states = new WeakMap();
  const batchDays = 28;
  const maxDays = 77;

  function extendWindow(strip, target) {
    const pills = [...strip.querySelectorAll("[data-session-date]")];
    if (pills.length < 2) return target;
    const step = pills[1].getBoundingClientRect().left - pills[0].getBoundingClientRect().left;
    if (!(step > 0)) return target;
    const margin = step * 7;
    const originalScrollLeft = strip.scrollLeft;
    let adjustment = 0;
    if (target < margin) {
      strip.insertAdjacentHTML("afterbegin", renderRange(shiftDate(pills[0].dataset.sessionDate, -batchDays), batchDays));
      adjustment += batchDays * step;
      const all = [...strip.querySelectorAll("[data-session-date]")];
      all.slice(maxDays).forEach((pill) => pill.remove());
    } else if (target + strip.clientWidth > strip.scrollWidth - margin) {
      strip.insertAdjacentHTML("beforeend", renderRange(shiftDate(pills.at(-1).dataset.sessionDate, 1), batchDays));
      const all = [...strip.querySelectorAll("[data-session-date]")];
      const removeCount = Math.max(0, all.length - maxDays);
      all.slice(0, removeCount).forEach((pill) => pill.remove());
      adjustment -= removeCount * step;
    }
    if (adjustment) {
      // Preserve the visible dates when prepending or trimming offscreen buttons.
      strip.scrollTo({ left: originalScrollLeft + adjustment, behavior: "instant" });
    }
    return target + adjustment;
  }

  function mount() {
    const strip = getStrip();
    if (!strip || states.has(strip)) return;
    const state = { target: null };
    states.set(strip, state);
    const interrupt = () => { state.target = null; };
    strip.addEventListener("wheel", interrupt, { passive: true });
    strip.addEventListener("touchstart", interrupt, { passive: true });
    strip.addEventListener("pointerdown", interrupt, { passive: true });
    strip.addEventListener("scroll", () => {
      if (state.target !== null) {
        if (Math.abs(strip.scrollLeft - state.target) > 1) return;
        state.target = null;
      }
      extendWindow(strip, strip.scrollLeft);
    }, { passive: true });
  }

  function scroll(direction) {
    if (!Number.isFinite(direction) || !direction) return;
    mount();
    const strip = getStrip();
    const state = strip && states.get(strip);
    const pills = strip?.querySelectorAll("[data-session-date]");
    if (!state || pills.length < 2) return;
    const step = pills[1].getBoundingClientRect().left - pills[0].getBoundingClientRect().left;
    if (!(step > 0)) return;
    const target = (state.target ?? strip.scrollLeft) + Math.sign(direction) * step * 7;
    state.target = extendWindow(strip, target);
    strip.scrollTo({
      left: state.target,
      behavior: win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "instant" : "smooth",
    });
  }

  return { mount, scroll };
}
