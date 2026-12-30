import { isStaffPlatformAccount } from "../../core/staff-platform-account.mjs";

const address = (value) => String(value || "").trim().toLowerCase();

export function renderAdminPasswordRecovery(user, escapeHtml) {
  if (!isStaffPlatformAccount(user)) return "";
  const email = escapeHtml(address(user.email));
  const active = user.status === "active";
  const name = escapeHtml(user.firstName?.trim() || "the account holder");
  const note = !active ? "Reset codes are available for active accounts only."
    : !email ? "Save a sign-in email before sending a code."
      : `The current password stays valid until ${name} completes the reset. Roles and permissions stay the same.`;
  return `
    <section class="admin-edit-section admin-security" data-admin-recovery="${escapeHtml(user.id)}"
      data-recipient="${email}" aria-labelledby="adminSecurityTitle">
      <h3 id="adminSecurityTitle">Sign-in &amp; security</h3>
      <div class="admin-security-group">
        <div class="admin-security-row"><strong>Sign-in email</strong><span>${email || "Not set"}</span></div>
        <div class="admin-security-row">
          <div><strong>Password</strong><p class="admin-edit-note">Only ${name} can choose the new password.</p></div>
          <button type="button" data-admin-recovery-action="review" aria-controls="adminResetConfirm"
            aria-expanded="false" ${active && email ? "" : "disabled"}>Send reset code</button>
        </div>
        <div id="adminResetConfirm" class="admin-security-confirm" hidden>
          <p>Send a one-time reset code to <strong>${email}</strong>?</p>
          <div class="admin-security-choices">
            <button type="button" data-admin-recovery-action="cancel">Cancel</button>
            <button type="button" data-admin-recovery-action="send">Send reset code</button>
          </div>
        </div>
        <p class="admin-security-status" role="status" aria-live="polite" tabindex="-1"></p>
      </div>
      <p class="admin-edit-note">${note}</p>
    </section>`;
}

// Keep recovery independent of profile updates. A reset must never submit the
// editor, use its uncommitted address, or re-render over other unsaved fields.
export function createAdminPasswordRecovery({ getSelectedUser, canManage, getStore }) {
  const pending = new Set();
  const busy = (id) => pending.has(id);

  async function handle(button) {
    const panel = button.closest("[data-admin-recovery]");
    const form = panel?.closest("#adminUserForm");
    if (!form || button.disabled) return;
    const { adminRecovery: id, recipient } = panel.dataset;
    const review = panel.querySelector('[data-admin-recovery-action="review"]');
    const confirm = panel.querySelector("#adminResetConfirm");
    const status = panel.querySelector('[role="status"]');
    const action = button.dataset.adminRecoveryAction;
    const show = (message, kind) => {
      status.dataset.state = kind;
      status.textContent = message;
    };
    const toggle = (open) => {
      review.hidden = open;
      review.setAttribute("aria-expanded", String(open));
      confirm.hidden = !open;
    };
    if (action === "cancel") {
      toggle(false);
      review.focus();
      return;
    }
    if (panel.getAttribute("aria-busy") === "true" || status.dataset.state === "success") return;
    const fail = (message) => {
      toggle(false);
      show(message, "error");
      review.focus();
    };
    if (busy(id)) return fail("A reset request for this account is already in progress.");
    const user = getSelectedUser();
    if (!id || !recipient || !isStaffPlatformAccount(user) || user.id !== id ||
        user.status !== "active" || !canManage(user) || address(user.email) !== recipient) {
      return fail("The account or your access has changed. Check the account before trying again.");
    }
    if (address(form.elements.namedItem("email")?.value) !== recipient) {
      return fail("Save or undo your email change before sending a reset code.");
    }
    if (action === "review") {
      show("", "");
      toggle(true);
      confirm.querySelector('[data-admin-recovery-action="cancel"]').focus();
      return;
    }
    if (action !== "send" || confirm.hidden) return;
    pending.add(id);
    panel.setAttribute("aria-busy", "true");
    const locked = form.querySelectorAll('button:is([type="submit"],[data-admin-remove-user]):enabled');
    locked.forEach(control => { control.disabled = true; });
    confirm.hidden = true;
    review.setAttribute("aria-expanded", "false");
    show("Sending reset code…", "pending");
    status.focus();
    let sent = false;
    try {
      const result = await getStore()?.sendPasswordReset?.(id, recipient);
      sent = result?.ok === true;
    } catch {
      // Provider messages can contain sensitive data. Keep failures generic.
    } finally {
      pending.delete(id);
      panel.removeAttribute("aria-busy");
      locked.forEach(control => { control.disabled = false; });
    }
    if (!panel.isConnected) return;
    if (sent) {
      show("✓ Reset code sent", "success");
    } else {
      toggle(false);
      show("Could not confirm delivery. Check the sign-in email and try again.", "error");
    }
  }

  return { busy, handle };
}
