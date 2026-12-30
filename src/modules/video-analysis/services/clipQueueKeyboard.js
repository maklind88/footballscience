const editing = 'input:not([type="range"]), select, textarea, [role="textbox"], [role="searchbox"], [role="menu"], details[open]';

// Use the same enabled transport button as a pointer click, even before media reconnects.
export function stepClipQueueOnTab(event, surface, previous, next) {
  if (!surface || event.key !== "Tab" || event.defaultPrevented || event.isComposing
    || event.metaKey || event.ctrlKey || event.altKey) return false;
  const target = event.target;
  const doc = surface.ownerDocument;
  if (target !== doc.body && !surface.contains(target)) return false;
  if (target?.isContentEditable || target?.closest?.(editing)) return false;
  if (surface.querySelector("dialog[open]") || surface.closest("[hidden], [inert]")) return false;
  if (target === doc.body && [...doc.querySelectorAll("dialog:modal")].some(modal => modal !== surface)) return false;

  const step = surface.querySelector(event.shiftKey ? previous : next);
  if (!step || step.matches(":disabled")) return false;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) step.click();
  return true;
}
