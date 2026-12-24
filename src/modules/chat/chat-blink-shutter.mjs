// One gesture owns the shutter until release. Never turn a cancelled hold into a photo.
const holdMs = 325;

export function bindBlinkShutter(button, { ready, photo, start, stop }) {
  let press;
  function begin(id) {
    if (press || !ready()) return;
    const gesture = press = { id, held: false };
    gesture.timer = setTimeout(() => {
      if (press !== gesture || !ready()) return;
      gesture.held = true;
      start();
    }, holdMs);
  }

  function clear() {
    if (!press) return;
    const { timer, id } = press;
    press = null;
    clearTimeout(timer);
    if (typeof id === "number" && button.hasPointerCapture(id)) button.releasePointerCapture(id);
  }

  function finish(id, cancelled = false) {
    if (!press || press.id !== id) return;
    const { held } = press;
    clear();
    if (held) stop();
    else if (!cancelled && ready()) photo();
  }

  button.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || press || !ready()) return;
    button.setPointerCapture(event.pointerId);
    begin(event.pointerId);
  });
  button.addEventListener("pointerup", event => finish(event.pointerId));
  for (const name of ["lostpointercapture", "pointercancel"]) {
    button.addEventListener(name, event => finish(event.pointerId, true));
  }
  button.addEventListener("contextmenu", event => event.preventDefault());
  for (const name of ["keydown", "keyup"]) {
    button.addEventListener(name, event => {
      if (![" ", "Enter"].includes(event.key)) return;
      event.preventDefault();
      if (name === "keyup") finish(event.key);
      else if (!event.repeat) begin(event.key);
    });
  }
  button.addEventListener("blur", () => {
    if (typeof press?.id === "string") finish(press.id, true);
  });
  // Assistive technology can activate a native button without a pointer or key event.
  button.addEventListener("click", event => {
    if (!event.detail && !press && ready()) photo();
  });
  return { clear, interrupt: () => { if (press) finish(press.id, true); } };
}
