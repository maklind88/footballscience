export function renderPlayerAppManagement() {
  return `
    <section class="staff-shell player-app-management" data-player-app-management aria-labelledby="teamPlayerAppTitle" hidden>
      <h2 id="teamPlayerAppTitle" class="team-workspace-sr-only">Player App</h2>
      <div class="player-access-nav workspace-settings-nav" role="group" aria-label="Player App sections">
        <button type="button" data-player-access-view="accounts" aria-controls="playerAccessAccounts" aria-pressed="true">Accounts</button>
        <button type="button" data-player-access-view="invitations" aria-controls="playerAccessInvitations" aria-pressed="false">Invitations</button>
        <button type="button" data-player-access-view="requests" aria-controls="playerAccessRequests" aria-pressed="false">Requests <span class="player-access-task-count" data-player-pending-count aria-hidden="true" hidden></span></button>
      </div>
      <p class="player-access-status" data-player-access-unavailable role="status" hidden>Player App account management is unavailable for this team.</p>
      <div id="playerAccessAccounts" class="player-access-pane" data-player-access-pane="accounts">
        <section class="player-access-surface" data-player-linked-accounts hidden></section>
      </div>
      <div id="playerAccessInvitations" class="player-access-pane" data-player-access-pane="invitations" hidden>
        <section class="player-access-surface" data-player-invitations aria-labelledby="playerInvitationsTitle" hidden>
          <header class="player-access-header">
            <h3 id="playerInvitationsTitle">Player invitations</h3>
            <button type="button" class="player-access-quiet" data-player-invitation-refresh>Refresh</button>
          </header>
          <form class="platform-form player-request-approval" data-player-invitation-form>
            <label>Squad player <select name="player" required></select></label>
            <button type="submit" class="player-access-primary">Create invitation code</button>
          </form>
          <p class="player-access-status">Share the code with the player to set up their account. One-time codes expire after seven days.</p>
          <div class="profile-image-field" data-player-invitation-result hidden>
            <label class="platform-form">Invitation code <input type="text" readonly autocomplete="off"></label>
            <button type="button" class="player-access-quiet" data-copy-invitation>Copy code</button>
          </div>
          <p class="player-access-status" role="status" data-player-invitation-status></p>
          <div class="dashboard-task-list" role="list" data-player-invitation-list></div>
        </section>
      </div>
      <div id="playerAccessRequests" class="player-access-pane" data-player-access-pane="requests" hidden>
        <section class="player-access-surface" data-player-account-requests aria-labelledby="playerAccountRequestsTitle" hidden>
          <header class="player-access-header">
            <h3 id="playerAccountRequestsTitle">Player account requests</h3>
            <button type="button" class="player-access-quiet" data-player-requests-refresh>Refresh</button>
          </header>
          <p class="player-access-status" role="status" data-player-requests-status></p>
          <div class="dashboard-task-list" role="list" data-player-requests-list></div>
        </section>
      </div>
    </section>
  `;
}

export function mountPlayerAppNavigation(management, signal) {
  const navigation = management.querySelector(".player-access-nav");
  const buttons = Array.from(navigation.querySelectorAll("[data-player-access-view]"));
  const panes = management.querySelectorAll("[data-player-access-pane]");

  function show(view, moveFocus = false) {
    const selected = buttons.find((button) => button.dataset.playerAccessView === view);
    if (!selected) return;
    for (const button of buttons) button.setAttribute("aria-pressed", String(button === selected));
    for (const pane of panes) pane.hidden = pane.dataset.playerAccessPane !== view;
    if (moveFocus) selected.focus({ preventScroll: true });
  }

  navigation.hidden = false;
  show("accounts");
  management.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-player-access-view], [data-player-access-open]");
    if (!trigger) return;
    const shortcut = trigger.dataset.playerAccessOpen;
    show(shortcut || trigger.dataset.playerAccessView, Boolean(shortcut));
  }, { signal });
  return navigation;
}
