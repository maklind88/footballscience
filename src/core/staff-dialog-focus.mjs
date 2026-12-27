// Explicit entry/return rules for dialogs with replaceable openers. Other
// modals keep their own lifecycle and share the keyboard boundary below.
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
  [".admin-edit-user-modal", "[data-admin-close-user-editor]", "data-admin-select-user"],
  ["[data-dashboard-birthday-modal]", "[data-dashboard-modal-close]", "data-dashboard-open-birthday-calendar"],
  ['[aria-labelledby="dashboardTutorialTitle"]', "[data-dashboard-tutorial-save]"],
  ["#presentationModeRoot", null, "data-dashboard-open-presentation"],
  ["[data-periodization-overlay]", "[data-periodization-close]", "data-periodization-date", "data-periodization-edit-date"],
  ["[data-session-periodization-overlay]", "[data-periodization-close]", "data-session-periodization-date"],
  ["#setPieceLibraryPanel", "[data-set-piece-search]", "data-set-piece-action"],
  [".session-central-conflict-modal", null],
  [".session-player-board-modal", "[data-session-close-player-board]", "data-session-open-player-board"],
  [".session-selection-assistant-dialog", "[data-session-selection-assistant-close]", "data-session-selection-assistant-open"],
  [".session-player-board-profile-dialog", "[data-session-close-player-board-profile]", "data-session-squad-bridge-player"],
  [".session-visual-modal", "[data-session-close-visual-preview]", "data-session-preview-visual"],
  [".session-tacticalboard-modal:not(.idp-board-editor)", "[data-session-close-tacticalboard]", "data-session-open-tacticalboard"],
  ['[data-session-save-conflict-overlay] > [role=dialog]', '[data-session-save-conflict-action="cancel"]', "data-session-save-exercise", "data-session-save-warm-up"],
  [".transfer-room-target-profile-dialog", "[data-transfer-close-target-profile]", "data-transfer-open-target-profile"],
  [".dashboard-chat-settings-dialog", "[data-dashboard-chat-settings-close]"],
  [".dashboard-chat-confirm-card", "[data-dashboard-chat-confirm-cancel]"],
  [".video-analysis-unit-editor-overlay", ".video-analysis-mg-picker-close", "data-video-analysis-unit-edit-open"],
  [".video-analysis-mg-picker-overlay", ".video-analysis-mg-picker-close", "data-video-analysis-unit-open", "data-video-analysis-mg-principles-open"],
  [".video-analysis-tag-filter-overlay", ".video-analysis-tag-filter-close"],
  [".video-analysis-clip-library-preview", "[data-video-analysis-clip-library-preview-close]"],
  [".video-analysis-workspace-editor__panel", "[data-video-analysis-workspace-editor-close]", "data-video-analysis-workspace-editor-open"],
].map(([selector, initial, ...triggers]) => ({ selector, initial, triggers }));

const openerSelector = dialogs.flatMap(d => d.triggers.map(attr => `[${attr}]`)).join(",");
const controls = 'button, a[href], input, select, textarea, summary, [tabindex], [contenteditable="true"], video[controls], audio[controls]';
const modal = 'dialog:modal, [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]';

function available(el) {
  if (!el || el.tabIndex < 0 || el.matches(":disabled")) return false;
  // WebKit may expose layout boxes for controls behind a closed disclosure.
  for (let group = el.closest("details:not([open])"); group; group = group.parentElement?.closest("details:not([open])")) {
    if (!group.querySelector(":scope > summary")?.contains(el)) return false;
  }
  return !el.closest('[inert],[hidden],[aria-hidden="true"]') && el.getClientRects().length &&
    el.ownerDocument.defaultView.getComputedStyle(el).visibility === "visible";
}

function tabOrder(root) {
  const items = [...root.querySelectorAll(controls)].filter(available);
  // A radio group occupies a single Tab stop. Leave arrow keys to the browser.
  return items.filter(el => {
    if (el.type !== "radio" || !el.name) return true;
    const group = items.filter(r => r.type === "radio" && r.form === el.form && r.name === el.name);
    return (group.find(r => r.checked) || group[0]) === el;
  });
}

function openerFor(button) {
  if (!button) return null;
  const rule = dialogs.find(d => d.triggers.some(attr => button.hasAttribute(attr)));
  const attr = rule.triggers.find(key => button.hasAttribute(key));
  // A menu option no longer exists after selection. Its disclosure is the
  // stable keyboard destination when the dialog closes.
  if (button.closest(".scouting-settings-menu")) return { rule, selector: ".scouting-settings-menu > summary" };
  if (button.closest("#sessionPlannerAddMenu")) return { rule, selector: "[data-session-add-menu-toggle]" };
  if (attr === "data-set-piece-action" && button.getAttribute(attr) !== "toggle-library") return null;
  if (attr === "data-session-squad-bridge-player") return { rule, selector: "[data-session-selection-assistant-open]" };
  const variant = button.matches(".admin-edit-user-button") ? ".admin-edit-user-button" : "";
  return { rule, selector: `${variant}[${attr}]`, attr, key: button.getAttribute(attr) };
}

function findOpener(doc, opener) {
  if (!opener) return null;
  return [...doc.querySelectorAll(opener.selector)].find(el =>
    (!opener.attr || el.getAttribute(opener.attr) === opener.key) && available(el));
}

function focusSurface(root) {
  if (!root.matches("dialog") && !root.hasAttribute("tabindex")) root.tabIndex = -1;
  root.focus({ preventScroll: true });
}

function focusInDialog(root, initial, previous) {
  // Restore only the control and selection. Field values always belong to the
  // module's current render, including when the user switches account or team.
  const keys = previous?.getAttributeNames().filter(name => name === "name" || name.startsWith("data-"));
  const matches = keys?.length ? [...root.querySelectorAll(controls)].filter(el =>
    el.tagName === previous.tagName && el.type === previous.type &&
    keys.every(key => el.getAttribute(key) === previous.getAttribute(key)) && available(el)) : [];
  const replacement = matches.length === 1 && matches[0];
  if (!initial && !replacement) return focusSurface(root);
  const preferred = initial && root.querySelector(initial);
  const target = replacement || (available(preferred) ? preferred : tabOrder(root)[0]);
  if (!target) return focusSurface(root);
  target.focus({ preventScroll: true });
  if (replacement && previous.selectionStart != null && previous.type !== "password") {
    replacement.setSelectionRange(previous.selectionStart, previous.selectionEnd, previous.selectionDirection);
  }
}

export function installStaffDialogFocus(doc, activeRoots) {
  const nativeOpeners = new WeakMap();
  let launcher = null;
  let pending = null;
  let stack = [];
  let returned = null;
  let workspace = doc.body.dataset.activeWorkspace;
  let unowned = null;

  doc.addEventListener("click", event => {
    pending = openerFor(event.target.closest?.(openerSelector));
    // WebKit does not always focus a clicked button. Only associate the
    // launcher with a native dialog opened by this interaction.
    const button = event.target.closest?.("button,[role=button]");
    launcher = button;
    if (button) doc.defaultView.setTimeout(() => {
      if (launcher === button) launcher = null;
    }, 0);
  }, true);
  doc.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const day = event.target.closest?.("[data-periodization-date]");
    if (day) pending = openerFor(day);
  }, true);
  doc.addEventListener("pointerdown", () => {
    returned = null;
    pending = null;
  }, true);
  doc.addEventListener("focusin", event => {
    if (returned?.node !== event.target) returned = null;
    const native = event.target.closest?.("dialog:modal");
    if (native) {
      // Notifications and other native tools stop propagation for shortcuts.
      native.addEventListener("keydown", handleTab);
      if (launcher && !native.contains(launcher)) nativeOpeners.set(native, { launcher, workspace });
    }
    const frame = stack.at(-1);
    if (frame?.root.contains(event.target)) frame.control = event.target;
  }, true);

  doc.addEventListener("close", event => {
    const entry = nativeOpeners.get(event.target);
    if (!entry || event.target.open) return;
    nativeOpeners.delete(event.target);
    // In WebKit close precedes blur. Let the module restore its own focus
    // first and only fill the gap if the focus would otherwise be lost.
    doc.defaultView.requestAnimationFrame(() => {
      if (entry.workspace === doc.body.dataset.activeWorkspace && !event.target.open &&
          (doc.activeElement === doc.body || event.target.contains(doc.activeElement)) &&
          entry.launcher.isConnected && available(entry.launcher)) {
        entry.launcher.focus({ preventScroll: true });
      }
    });
  }, true);

  function returnTo(opener) {
    returned = null;
    const node = findOpener(doc, opener);
    if (!node) return;
    returned = { node, opener };
    node.focus({ preventScroll: true });
  }

  // Give module-specific focus handlers the first frame. A dialog without
  // an entry handler gets a neutral surface, never an automatic action.
  function checkEntry(root) {
    if (unowned === root) return;
    unowned = root;
    if (!root?.matches('[role="dialog"][aria-modal="true"]') || root.matches("dialog")) return;
    doc.defaultView.requestAnimationFrame(() => {
      if (unowned === root && root.isConnected && doc.activeElement === doc.body &&
          !root.closest('[hidden],[inert],[aria-hidden="true"]') && activeRoots().at(-1) === root) {
        focusSurface(root);
      }
    });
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
    checkEntry(roots.at(-1) === top?.root ? null : roots.at(-1));
    if (pending && (top?.rule === pending.rule ||
        (pending.rule.selector !== "#presentationModeRoot" && !doc.querySelector(pending.rule.selector)))) pending = null;
    if (!top && !last && !returned) return;
    const active = doc.activeElement;
    if (!top) {
      // The hidden root can still be active until WebKit dispatches blur.
      if (roots.length || (active !== doc.body && !last?.root.contains(active))) return;
      if (last) returnTo(previous[0].opener);
      // A queued central refresh can replace the opener once more after close.
      else if (!returned.node.isConnected) returnTo(returned.opener);
      return;
    }
    if (roots.at(-1) !== top.root) return;
    if (active?.closest?.('[role="alertdialog"], dialog[open]')) return;
    // Some modules focus the parent container as they rebuild it. Prefer
    // the exact child launcher, but never displace a field already in use.
    if (last && previous.length > stack.length && (active === doc.body || active === top.root) &&
        previous.some(frame => frame.rule === top.rule)) {
      const back = findOpener(doc, last.opener);
      if (back && top.root.contains(back)) {
        back.focus({ preventScroll: true });
        return;
      }
    }
    if (top.root.contains(active)) {
      top.control = active;
      return;
    }
    // A companion editor may legitimately be active during a background
    // refresh. Never pull the cursor out of that editor on replacement.
    if (active?.isContentEditable || active?.matches?.("input,textarea,select")) return;
    if (last?.root !== top.root || (top.control && !top.control.isConnected)) {
      focusInDialog(top.root, top.rule.initial, top.control);
    }
  }

  function handleTab(event) {
    if (event.key === "Tab") returned = null;
    if (event.key !== "Tab" || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const owner = event.target.closest?.(modal);
    const root = owner || (event.target === doc.body ? activeRoots().at(-1) : null);
    if (!root?.matches(modal) || root.closest('[hidden],[inert],[aria-hidden="true"]')) return;
    // A popover or a separate companion chat is not a child of the modal.
    if (event.target.closest?.("[popover]") && !event.target.closest("[popover]").contains(root)) return;
    if (event.target.closest?.("dialog[open]:not(:modal)") && !root.matches("dialog:modal")) return;
    const stops = tabOrder(root);
    const i = stops.indexOf(doc.activeElement);
    if (!stops.length) {
      event.preventDefault();
      if (!root.contains(doc.activeElement)) focusSurface(root);
      return;
    }
    // WebKit can skip buttons even between two text fields. Move through all
    // eligible controls after the module's own handlers had their opportunity.
    if (i < 0 && event.target !== doc.body && event.target !== root && !event.target.matches?.('[tabindex="-1"]')) return;
    if (event.target.matches?.("video[controls],audio[controls]")) return;
    const next = event.shiftKey ? (i <= 0 ? stops.length - 1 : i - 1) : (i + 1) % stops.length;
    event.preventDefault();
    stops[next].focus();
    if (!root.contains(doc.activeElement) && root.isConnected && doc.activeElement === doc.body) focusSurface(root);
  }
  (doc.defaultView || doc).addEventListener("keydown", handleTab);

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
