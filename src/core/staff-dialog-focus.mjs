// Opt in only the Staff dialogs that have no focus lifecycle of their own.
// The exercise editor already handles entry/Tab, but its return target is
// replaced along with the exercise list. Keep it in the same stack.
const dialogs = [
  ["[data-session-print-overlay] > [role=dialog]", "[data-session-close-print]", "data-session-open-print"],
  ["[data-session-library-overlay] > [role=dialog]", "[data-session-library-search]",
    "data-session-open-library", "data-session-open-warm-up-library", "data-session-add-from-library"],
  ["[data-session-view-dialog] > [role=dialog]", "[data-session-close-view]", "data-session-view-exercise"],
  ["[data-session-library-edit-dialog] > [role=dialog]", "[data-session-edit-library-diagram]", "data-session-edit-library-exercise"],
  ["#idpWorkspace .idp-board-editor", "[data-session-close-tacticalboard]", "data-idp-board-open", "data-idp-board-new"],
  ["[data-scouting-saved-views-overlay]", "[data-scouting-saved-view-name]", "data-open-scouting-saved-views"],
  ["[data-scouting-role-model-overlay]", '[data-scouting-role-model-form] [name="name"]',
    "data-open-scouting-role-models", "data-edit-scouting-role-model"],
  ["[data-scouting-settings-overlay]", "[data-close-scouting-settings-panel]", "data-open-scouting-settings-panel"],
  ["[data-staff-create-user-overlay]", '[name="firstName"]', "data-staff-open-create-user"],
  ["[data-admin-create-user-overlay]", '[name="firstName"]', "data-admin-open-create-user"],
].map(([selector, initial, ...triggers]) => ({ selector, initial, triggers }));

const openerSelector = dialogs.flatMap(d => d.triggers.map(attr => `[${attr}]`)).join(",");
const controls = 'button, a[href], input, select, textarea, summary, [tabindex], [contenteditable="true"]';

function available(el) {
  return el && el.tabIndex >= 0 && !el.matches(":disabled") &&
    !el.closest('[inert],[hidden],[aria-hidden="true"]') && el.getClientRects().length &&
    el.ownerDocument.defaultView.getComputedStyle(el).visibility === "visible";
}

function tabOrder(root) {
  return [...root.querySelectorAll(controls)].filter(available);
}

function openerFor(button) {
  if (!button) return null;
  const rule = dialogs.find(d => d.triggers.some(attr => button.hasAttribute(attr)));
  const attr = rule.triggers.find(key => button.hasAttribute(key));
  // A menu option no longer exists after selection. Its disclosure is the
  // stable keyboard destination when the dialog closes.
  if (button.closest(".scouting-settings-menu")) return { rule, selector: ".scouting-settings-menu > summary" };
  if (button.closest("#sessionPlannerAddMenu")) return { rule, selector: "[data-session-add-menu-toggle]" };
  return { rule, selector: `[${attr}]`, attr, key: button.getAttribute(attr) };
}

function findOpener(doc, opener) {
  if (!opener) return null;
  return [...doc.querySelectorAll(opener.selector)].find(el =>
    (!opener.attr || el.getAttribute(opener.attr) === opener.key) && available(el));
}

function focusInDialog(root, initial, previous) {
  // Restore only the control and selection. Field values always belong to the
  // module's current render, including when the user switches account or team.
  const keys = previous?.getAttributeNames().filter(name => name === "name" || name.startsWith("data-"));
  const matches = keys?.length ? [...root.querySelectorAll(controls)].filter(el =>
    el.tagName === previous.tagName && el.type === previous.type &&
    keys.every(key => el.getAttribute(key) === previous.getAttribute(key)) && available(el)) : [];
  const replacement = matches.length === 1 && matches[0];
  const preferred = root.querySelector(initial);
  const target = replacement || (available(preferred) ? preferred : tabOrder(root)[0]);
  target?.focus({ preventScroll: true });
  if (replacement && previous.selectionStart != null && previous.type !== "password") {
    replacement.setSelectionRange(previous.selectionStart, previous.selectionEnd, previous.selectionDirection);
  }
}

export function installStaffDialogFocus(doc, activeRoots) {
  let pending = null;
  let stack = [];
  let returned = null;
  let workspace = doc.body.dataset.activeWorkspace;

  doc.addEventListener("click", event => {
    pending = openerFor(event.target.closest?.(openerSelector));
  }, true);
  doc.addEventListener("pointerdown", () => {
    returned = null;
    pending = null;
  }, true);
  doc.addEventListener("focusin", event => {
    if (returned?.node !== event.target) returned = null;
    const frame = stack.at(-1);
    if (frame?.root.contains(event.target)) frame.control = event.target;
  }, true);

  function returnTo(opener) {
    returned = null;
    const node = findOpener(doc, opener);
    if (!node) return;
    returned = { node, opener };
    node.focus({ preventScroll: true });
  }

  function sync(roots) {
    const current = doc.body.dataset.activeWorkspace;
    if (workspace !== current) {
      workspace = current;
      pending = null;
      stack = [];
      returned = null;
    }
    const previous = stack;
    stack = [];
    for (const root of roots) {
      if (!root.matches('[role="dialog"][aria-modal="true"]')) continue;
      const rule = dialogs.find(d => root.matches(d.selector));
      if (!rule) continue;
      const prior = previous.find(frame => frame.rule === rule);
      const opener = prior?.opener ?? (pending?.rule === rule ? pending : null);
      stack.push({ root, rule, opener, control: prior?.control });
    }
    const last = previous.at(-1);
    const top = stack.at(-1);
    if (pending && (top?.rule === pending.rule || !doc.querySelector(pending.rule.selector))) pending = null;
    if (!top && !last && !returned) return;
    const active = doc.activeElement;
    if (!top) {
      if (roots.length || active !== doc.body) return;
      if (last) returnTo(previous[0].opener);
      // A queued central refresh can replace the opener once more after close.
      else if (!returned.node.isConnected) returnTo(returned.opener);
      return;
    }
    if (roots.at(-1) !== top.root) return;
    if (top.root.contains(active)) {
      top.control = active;
      return;
    }
    if (active?.closest?.('[role="alertdialog"], dialog[open]')) return;
    if (last && previous.length > stack.length && previous.some(frame => frame.rule === top.rule)) {
      const back = findOpener(doc, last.opener);
      if (back && top.root.contains(back)) {
        back.focus({ preventScroll: true });
        return;
      }
    }
    if (last?.root !== top.root || (top.control && !top.control.isConnected)) {
      focusInDialog(top.root, top.rule.initial, top.control);
    }
  }

  doc.addEventListener("keydown", event => {
    if (event.key === "Tab") returned = null;
    if (event.key !== "Tab" || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (!stack.length && !pending) return;
    const roots = activeRoots();
    const root = roots.at(-1);
    if (!root || !dialogs.some(d => root.matches(d.selector))) return;
    const owner = event.target.closest?.('[role="dialog"], [role="alertdialog"], dialog[open]');
    if (owner && owner !== root && !owner.contains(root)) return;
    const stops = tabOrder(root);
    if (!stops.length) return;
    const i = stops.indexOf(doc.activeElement);
    const next = event.shiftKey ? (i <= 0 ? stops.length - 1 : i - 1) : (i + 1) % stops.length;
    event.preventDefault();
    stops[next].focus();
  });

  // Resolve a click or a replaced control at the mutation checkpoint.
  // Waiting for paint alone leaves a gap for the next keystroke.
  function repair() {
    const frame = stack.at(-1);
    if (pending || (frame && (!frame.root.isConnected || (frame.control && !frame.control.isConnected))) ||
        (returned && !returned.node.isConnected)) {
      sync(activeRoots());
    }
  }

  return { sync, repair };
}
