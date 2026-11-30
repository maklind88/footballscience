export function positionDashboardChatMessageMenu(menu) {
  const panel = menu.querySelector(".dashboard-chat-message-menu-panel");
  if (!panel) return;

  if (!menu.open) {
    panel.removeAttribute("style");
    panel.querySelector(".dashboard-chat-message-menu-delete")?.removeAttribute("open");
    return;
  }

  const history = menu.closest("[data-dashboard-chat-list]");
  const trigger = menu.querySelector("summary")?.getBoundingClientRect();
  if (!history || !trigger) return;

  const bounds = history.getBoundingClientRect();
  const viewport = menu.ownerDocument.documentElement;
  const margin = 6;
  const top = Math.max(0, bounds.top) + margin;
  const bottom = Math.min(viewport.clientHeight, bounds.bottom) - margin;
  if (trigger.bottom <= top || trigger.top >= bottom) {
    menu.open = false;
    return;
  }

  const left = Math.max(0, bounds.left) + margin;
  const right = Math.min(viewport.clientWidth, bounds.left + history.clientWidth) - margin;
  panel.style.setProperty("--chat-message-menu-width", `${Math.max(0, right - left)}px`);

  const anchor = menu.getBoundingClientRect();
  const panelWidth = panel.getBoundingClientRect().width;
  const fullHeight = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
  const above = Math.max(0, trigger.top - top - margin);
  const below = Math.max(0, bottom - trigger.bottom - margin);
  const openAbove = below < fullHeight && above > below;
  const maxHeight = openAbove ? above : below;
  const panelTop = openAbove ? trigger.top - margin - Math.min(fullHeight, maxHeight) : trigger.bottom + margin;
  const panelLeft = Math.max(left, Math.min(trigger.right - panelWidth, right - panelWidth));
  panel.style.setProperty("--chat-message-menu-top", `${panelTop - anchor.top}px`);
  panel.style.setProperty("--chat-message-menu-left", `${panelLeft - anchor.left}px`);
  panel.style.setProperty("--chat-message-menu-height", `${maxHeight}px`);
}

export function handleDashboardChatMessageMenuKey(event) {
  const menu = event.target.closest?.(".dashboard-chat-message-menu[open]");
  if (!menu) return false;

  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    menu.open = false;
    menu.querySelector("summary")?.focus({ preventScroll: true });
    return true;
  }

  if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return false;
  const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
  const region = horizontal
    ? event.target.closest(".dashboard-chat-menu-reaction-group")
    : menu.querySelector(".dashboard-chat-message-menu-panel");
  const controls = Array.from(region?.querySelectorAll("button:not(:disabled), summary") || [])
    .filter((control) => control.getClientRects().length);
  if (!controls.length) return false;

  event.preventDefault();
  event.stopPropagation();
  const current = controls.indexOf(event.target);
  const backwards = event.key === "ArrowUp" || event.key === "ArrowLeft";
  let next = backwards ? (current < 1 ? controls.length - 1 : current - 1) : (current + 1) % controls.length;
  if (event.key === "Home") next = 0;
  if (event.key === "End") next = controls.length - 1;
  controls[next]?.focus();
  return true;
}
