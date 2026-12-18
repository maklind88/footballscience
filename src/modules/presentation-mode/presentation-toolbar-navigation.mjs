// Only the top-level buttons and summaries participate. Searches, sliders
// and other controls inside a panel keep their native keyboard behavior.
export function navigateEditingTools(event) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const trigger = event.target.closest?.(".presentation-keynote-tool, .presentation-command-icon");
  const strip = trigger?.closest("[data-presentation-text-toolbar], .presentation-pass-controls");
  if (!strip) return false;
  const menu = trigger.closest("details");
  if (event.key === "ArrowDown" && menu) {
    event.preventDefault();
    if (!menu.open) trigger.click();
    const panel = menu.querySelector(".presentation-menu-panel");
    const controls = panel.querySelectorAll("button:enabled:not([data-presentation-close-menu]), input:enabled, select:enabled, summary");
    const first = [...controls].find(control => control.getClientRects().length);
    (first || panel.querySelector("[data-presentation-close-menu]"))?.focus();
    return true;
  }
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return false;
  const tools = [...strip.querySelectorAll(":is(.presentation-keynote-tool, .presentation-command-icon):not(:disabled)")];
  const index = tools.indexOf(trigger);
  if (index === -1) return false;
  const direction = event.key === "ArrowRight" ? 1 : -1;
  const next = event.key === "Home" ? tools[0] : event.key === "End" ? tools.at(-1)
    : tools[(index + direction + tools.length) % tools.length];
  event.preventDefault();
  if (next !== trigger) strip.querySelector("details[open]")?.removeAttribute("open");
  next.focus({ preventScroll: true });
  return true;
}
