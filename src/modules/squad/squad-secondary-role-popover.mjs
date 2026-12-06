export const squadSecondaryRolePopoverId = "squadSecondaryRolePopover";

const fieldSelector = ".squad-secondary-role-field";
const triggerSelector = "[data-squad-secondary-role-trigger]";
const menuSelector = "[data-squad-secondary-role-menu]";
const roleInputSelector = 'input[name="secondaryRoles"]';

export function formatSecondaryRoles(roles = []) {
  return roles.length ? roles.join(", ") : "Select roles";
}

export function prepareSecondaryRolePopover(event) {
  const trigger = event.target.closest(triggerSelector);
  if (!trigger) return false;
  const menu = trigger.closest(fieldSelector)?.querySelector(menuSelector);
  if (!menu || menu.matches(":popover-open")) return true;

  const { top, bottom } = trigger.getBoundingClientRect();
  const { left, width } = trigger.closest(".squad-overview-fields").getBoundingClientRect();
  const { clientWidth, clientHeight } = trigger.ownerDocument.documentElement;
  const margin = 8;
  const menuWidth = Math.min(width, clientWidth - margin * 2);
  const spaceBelow = clientHeight - bottom - margin * 2;
  const spaceAbove = top - margin * 2;
  const opensBelow = spaceBelow >= 220 || spaceBelow >= spaceAbove;
  Object.assign(menu.style, {
    left: `${Math.min(Math.max(margin, left), clientWidth - menuWidth - margin)}px`,
    top: opensBelow ? `${bottom + margin}px` : "auto",
    bottom: opensBelow ? "auto" : `${clientHeight - top + margin}px`,
    width: `${menuWidth}px`,
    maxHeight: `${Math.max(0, opensBelow ? spaceBelow : spaceAbove)}px`,
  });
  return true;
}

export function syncSecondaryRoleExpanded(event) {
  const menu = event.target;
  if (menu.matches(menuSelector)) {
    menu.closest(fieldSelector)?.querySelector(triggerSelector)?.setAttribute("aria-expanded", String(event.newState === "open"));
  }
}

export function updateSecondaryRolePopover(form, changedField) {
  if (!changedField.matches(`${roleInputSelector}, select[name="primaryRole"]`)) return;
  const trigger = form.querySelector(triggerSelector);
  const primary = form.querySelector('select[name="primaryRole"]');
  if (!trigger || !primary) return;

  const selected = [];
  for (const input of form.querySelectorAll(roleInputSelector)) {
    const isPrimary = input.value === primary.value;
    input.disabled = primary.disabled || isPrimary;
    if (isPrimary) input.checked = false;
    if (input.checked) selected.push(input.value);
  }
  const caption = formatSecondaryRoles(selected);
  trigger.querySelector("[data-squad-secondary-role-caption]").textContent = caption;
  trigger.title = caption;
}

export function closeSecondaryRolePopover(event, workspace) {
  if (event.key !== "Escape") return false;
  const menu = workspace.querySelector(`${menuSelector}:popover-open`);
  if (!menu) return false;
  event.preventDefault();
  event.stopPropagation();
  menu.hidePopover();
  menu.closest(fieldSelector)?.querySelector(triggerSelector)?.focus({ preventScroll: true });
  return true;
}
