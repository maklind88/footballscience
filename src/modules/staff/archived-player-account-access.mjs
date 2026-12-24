import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";

const endpoint = "/api/player-account-requests?view=accounts";

export function createArchivedPlayerAccountAccess({ win, getReviewerKey, isArchiveViewActive }) {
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
    const clearIfStale = () => { if (mounted?.controller === controller && !isCurrent()) clear(); };
    const scope = root.closest('[data-workspace-view="staff"]');
    const observer = typeof win.MutationObserver === "function" ? new win.MutationObserver(clearIfStale) : null;
    mounted = { root, playerId, reviewerKey, controller, observer };
    root.hidden = false;
    if (scope) observer?.observe(scope, { attributes: true, attributeFilter: ["hidden", "class"], childList: true, subtree: true });
    win.addEventListener("platform:user-change", clearIfStale, { signal });
    let linkedAccount = null;
    let busy = false;

    async function request(body) {
      const token = await win.platformAuthStore?.getAccessToken?.();
      if (!isCurrent()) return null;
      if (!token) throw new Error("Player App access is unavailable.");
      const response = await win.fetch(endpoint, {
        method: body ? "PATCH" : "GET",
        cache: "no-store",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      });
      if (!isCurrent()) return null;
      const result = await response.json();
      if (!isCurrent()) return null;
      if (!response.ok || result?.ok !== true) throw new Error("Player App access is unavailable.");
      return result;
    }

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
        const result = await request();
        if (!result || !isCurrent()) return;
        if (!Array.isArray(result.accounts)) throw new Error("Invalid linked account list.");
        const links = result.accounts.filter((account) => account?.playerId === playerId);
        if (!links.length) {
          show("No active access");
          return;
        }
        const { userId, linkedAt } = links[0];
        if (links.length !== 1 || typeof userId !== "string" || !userId || !Number.isFinite(Date.parse(linkedAt))) {
          throw new Error("Invalid linked account.");
        }
        linkedAccount = { userId, linkedAt };
        show("Active access");
      }, "Could not verify Player App access.");
    }

    function revoke() {
      return run(async () => {
        if (!linkedAccount) return;
        const { userId, linkedAt } = linkedAccount;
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
        const result = await request({ action: "revoke", playerId, userId, linkedAt });
        if (!result || !isCurrent()) return;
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
