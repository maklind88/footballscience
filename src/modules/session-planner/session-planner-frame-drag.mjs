// Preview the entire swept range. The editor receives one selection on release.
export function bindFrameDrag(strip, { start, preview, commit }) {
  const win = strip.ownerDocument.defaultView;
  const scope = new AbortController();
  const { signal } = scope;
  const buttons = Array.from(strip.querySelectorAll("[data-session-tactical-frame]"));
  let drag = null;
  let scrollTimer;
  let skipClick = false;

  function begin(event) {
    if (drag || event.button !== 0 || !event.isPrimary) return;
    skipClick = false;
    if (!(event.metaKey || event.ctrlKey) || buttons.length < 2) return;
    const button = event.target.closest("[data-session-tactical-frame]");
    const index = buttons.indexOf(button);
    if (index < 0) return;
    const initial = start();
    if (!initial) return;
    button.setPointerCapture(event.pointerId);
    drag = { pointerId: event.pointerId, first: index, last: index, initial, startX: event.clientX };
    event.preventDefault();
  }

  function extend() {
    // Count every button crossed, even if the pointer lands in a gap or past the last one.
    const x = strip.scrollLeft + drag.x;
    let { first, last } = drag;
    while (first > 0 && x < buttons[first - 1].offsetLeft + buttons[first - 1].offsetWidth) first--;
    while (last + 1 < buttons.length && x >= buttons[last + 1].offsetLeft) last++;
    if (first === drag.first && last === drag.last) return;
    drag.first = first;
    drag.last = last;
    const crossed = buttons.slice(first, last + 1).map(button => button.dataset.sessionTacticalFrame);
    drag.ids = [...new Set([...drag.initial, ...crossed])];
    preview(drag.ids);
  }

  function scrollAtEdge(direction) {
    if (direction === drag.direction) return;
    win.clearInterval(scrollTimer);
    drag.direction = direction;
    if (!direction) return;
    scrollTimer = win.setInterval(() => {
      const before = strip.scrollLeft;
      strip.scrollLeft += direction * 10;
      if (before === strip.scrollLeft) win.clearInterval(scrollTimer);
      else extend();
    }, 40);
  }

  function move(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const { clientX, clientY } = event;
    const rect = strip.getBoundingClientRect();
    if (clientY < rect.top - 8 || clientY > rect.bottom + 8) return scrollAtEdge(0);
    if (!drag.ids && Math.abs(clientX - drag.startX) < 4) return scrollAtEdge(0);
    drag.x = Math.max(0, Math.min(rect.width - 1, clientX - rect.left));
    extend();
    if (event.type === "pointermove") scrollAtEdge(drag.x < 6 ? -1 : drag.x > rect.width - 6 ? 1 : 0);
  }

  function finish(event) {
    if (!drag || (event?.pointerId != null && drag.pointerId !== event.pointerId)) return;
    const released = event?.type === "pointerup";
    if (released) move(event);
    win.clearInterval(scrollTimer);
    const { ids } = drag;
    drag = null;
    skipClick = Boolean(ids) || !released;
    if (ids && released) commit(ids);
    if (ids) preview();
  }

  strip.addEventListener("pointerdown", begin, { signal });
  strip.addEventListener("pointermove", move, { signal });
  strip.addEventListener("pointerup", finish, { signal });
  strip.addEventListener("pointercancel", finish, { signal });
  strip.addEventListener("lostpointercapture", finish, { signal });
  win.addEventListener("blur", finish, { signal });
  strip.addEventListener("click", event => {
    // Pointer capture can synthesize a click on the start frame after the drag.
    if (!skipClick || !event.detail) return;
    skipClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, { signal, capture: true });
  return () => {
    win.clearInterval(scrollTimer);
    scope.abort();
  };
}
