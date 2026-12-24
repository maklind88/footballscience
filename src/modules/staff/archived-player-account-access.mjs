import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { createPlayerAppAccountAccessApi } from "./player-app-account-access-api.mjs";

export function createArchivedPlayerAccountAccess({ win, getReviewerKey, isArchiveViewActive }) {
  const accountAccess = createPlayerAppAccountAccessApi({ win });
  let mounted = null;

  function clear() {
    if (!mounted) return;
    const { root, controller, observer } = mounted;
    mounted = null;
    controller.abort();
    observer?.disconnect();
    root.replaceChildren();
    root.hidden = true;
  }

  function mount(root, playerId, playerName = "") {
    const reviewerKey = getReviewerKey();
    if (!root || !playerId || !reviewerKey || !isArchiveViewActive()) {
      clear();
      if (root) root.hidden = true;
      return;
    }
    if (mounted?.root === root && mounted.playerId === playerId && mounted.reviewerKey === reviewerKey) return;
    clear();

    root.classList.add("player-app-management");
    root.innerHTML = `
      <div>
        <h3>Player App access</h3>
        <p class="player-access-status" role="status" tabindex="-1"></p>
      </div>
      <div class="player-access-actions">
        <button type="button" class="player-access-quiet" data-archived-account-retry hidden>Refresh access</button>
        <button type="button" class="dashboard-row-action player-access-danger" data-archived-account-revoke hidden>Revoke access</button>
      </div>
    `;
    const status = root.querySelector('[role="status"]');
    const retryButton = root.querySelector("[data-archived-account-retry]");
    const revokeButton = root.querySelector("[data-archived-account-revoke]");
    const controller = new AbortController();
    const { signal } = controller;
    const isCurrent = () => !signal.aborted && mounted?.controller === controller && root.isConnected
      && !root.closest("[hidden]") && isArchiveViewActive() && getReviewerKey() === reviewerKey;
    const context = { signal, isCurrent };
    const clearIfStale = () => { if (mounted?.controller === controller && !isCurrent()) clear(); };
    const scope = root.closest('[data-workspace-view="staff"]');
    const observer = typeof win.MutationObserver === "function" ? new win.MutationObserver(clearIfStale) : null;
    mounted = { root, playerId, reviewerKey, controller, observer };
    root.hidden = false;
    if (scope) observer?.observe(scope, { attributes: true, attributeFilter: ["hidden", "class"], childList: true, subtree: true });
    win.addEventListener("platform:user-change", clearIfStale, { signal });
    let linkedAccount = null;
    let busy = false;

    function show(message, { retry = false } = {}) {
      status.textContent = message;
      retryButton.hidden = !retry;
      revokeButton.hidden = !linkedAccount;
    }

    async function run(operation, onError) {
      if (busy || !isCurrent()) return;
      busy = true;
      retryButton.disabled = revokeButton.disabled = true;
      try {
        await operation();
      } catch {
        if (isCurrent()) {
          linkedAccount = null;
          show(onError, { retry: true });
        }
      } finally {
        busy = false;
        retryButton.disabled = revokeButton.disabled = false;
      }
    }

    function load() {
      return run(async () => {
        linkedAccount = null;
        show("Checking Player App access…");
        const link = await accountAccess.readLink(playerId, context);
        if (!isCurrent()) return;
        linkedAccount = link;
        show(link ? "Active access" : "No active access");
      }, "Could not verify Player App access.");
    }

    function revoke() {
      return run(async () => {
        const link = linkedAccount;
        if (!link) return;
        const confirmed = await confirmPlatformAction({
          title: "Revoke Player App access?",
          message: `${playerName || "This player"} will lose access to this team's Player App. The player's profile and history will be kept.`,
          confirmLabel: "Revoke access",
          tone: "danger",
          signal,
          win,
        });
        if (!confirmed || !isCurrent()) return;
        show("Revoking access…");
        const revoked = await accountAccess.revokeLink(link, context);
        if (!revoked || !isCurrent()) return;
        linkedAccount = null;
        show("No active access. Player App access revoked.");
        status.focus({ preventScroll: true });
      }, "Could not confirm the access change. Refresh access before trying again.");
    }

    retryButton.addEventListener("click", () => void load(), { signal });
    revokeButton.addEventListener("click", () => void revoke(), { signal });
    void load();
  }

  return { mount, clear };
}
