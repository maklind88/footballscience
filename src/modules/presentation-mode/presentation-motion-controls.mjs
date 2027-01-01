import { bindMotionSort } from "./presentation-motion-sort.mjs";
import { maxMotionTime, minMotionTime } from "./presentation-motion-timing.mjs";
import { motionBuilds } from "./presentation-motion-builds.mjs";

export function bindSeconds(input, minimum, commit, maximum = maxMotionTime) {
  let previous = input.value;
  input.oninput = () => input.setCustomValidity("");
  input.onchange = () => {
    const raw = input.value.trim().replace(",", ".");
    const ms = Math.round(Number(raw) * 1000);
    if (!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(raw) || ms < minimum || ms > maximum) {
      input.value = previous;
      input.setCustomValidity(`Enter ${minimum / 1000}–${maximum / 1000} seconds, up to 3 decimals.`);
      input.reportValidity();
      return;
    }
    input.setCustomValidity("");
    if (ms !== Math.round(Number(previous) * 1000) && commit(ms)) previous = String(ms / 1000);
    input.value = previous;
  };
  input.onkeydown = event => {
    if (event.isComposing || !["Escape", "Enter"].includes(event.key)) return;
    event.stopPropagation();
    event.preventDefault();
    if (event.key === "Escape") {
      input.value = previous;
      input.setCustomValidity("");
    }
    input.blur();
  };
}

export function bindMotionControls(panel, { slide, model, steps, context, saveSteps, sync, setDuration }) {
  let snapshot = JSON.stringify(steps);
  function edit(change) {
    const current = context();
    const items = motionBuilds(current.styles);
    // A remote update can arrive while this panel still shows the old order.
    if (current.slide?.id === slide.id && current.model.dateValue === model.dateValue &&
        current.model.meetingType === model.meetingType && JSON.stringify(items) === snapshot) {
      change(items);
      if (saveSteps(items, current.styles, true)) {
        snapshot = JSON.stringify(motionBuilds(context().styles));
        return true;
      }
    }
    sync();
    const notice = panel.ownerDocument.createElement("p");
    notice.setAttribute("role", "alert");
    notice.textContent = "The slide changed. Check the order and try again.";
    panel.querySelector(".presentation-motion-preview-controls")?.prepend(notice);
    return false;
  }
  function move(from, to) {
    const menu = panel.parentElement;
    const scroll = menu.scrollTop;
    if (!edit(items => items.splice(to, 0, items.splice(from, 1)[0]))) return;
    sync();
    menu.scrollTop = scroll;
    const grip = panel.querySelector(`[data-motion-drag="${to}"]`);
    grip?.focus({ preventScroll: true });
    grip?.closest("li").scrollIntoView({ block: "nearest" });
  }
  bindMotionSort(panel, move);
  bindSeconds(panel.querySelector("[data-motion-duration]"), minMotionTime, setDuration);
  panel.querySelectorAll("[data-motion-step]").forEach((row, i) => {
    const trigger = row.querySelector("[data-motion-trigger]");
    trigger.onchange = () => edit(items => { items[i].trigger = trigger.value; });
    bindSeconds(row.querySelector("[data-motion-step-delay]"), 0, ms => edit(items => { items[i].delay = ms; }));
    bindSeconds(row.querySelector("[data-motion-step-duration]"), minMotionTime, ms => edit(items => { items[i].duration = ms; }));
    row.querySelector("[data-motion-up]").onclick = () => move(i, i - 1);
    row.querySelector("[data-motion-down]").onclick = () => move(i, i + 1);
  });
}
