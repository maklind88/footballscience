export function bindScheduleDateJump(root, { getDate, onSelect }) {
  const widget = root?.querySelector?.("[data-schedule-date-jump]");
  if (!widget) return;

  const trigger = widget.querySelector("button");
  const panel = widget.querySelector("[role='dialog']");
  const form = panel.querySelector("form");
  const input = form.elements.namedItem("date");

  function close({ restoreFocus = false } = {}) {
    if (panel.hidden) return;
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  trigger.addEventListener("click", () => {
    if (!panel.hidden) {
      close();
      return;
    }
    input.value = getDate() || "";
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    input.focus({ preventScroll: true });
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (panel.hidden || !input.value || !input.checkValidity()) return;
    const date = input.value;
    close();
    onSelect(date);
  });

  widget.addEventListener("keydown", (event) => {
    if (panel.hidden) return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close({ restoreFocus: true });
    }
  });

  widget.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !widget.contains(event.relatedTarget)) close();
  });

  widget.ownerDocument.addEventListener("pointerdown", (event) => {
    if (!widget.contains(event.target)) close();
  });
}
