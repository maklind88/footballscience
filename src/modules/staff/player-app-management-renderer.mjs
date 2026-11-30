export function renderPlayerAppManagement() {
  return `
    <section class="staff-shell player-app-management" data-player-app-management aria-labelledby="teamPlayerAppTitle" hidden>
      <h2 id="teamPlayerAppTitle" class="team-workspace-sr-only">Player App</h2>
      <section class="profile-todo-card" data-player-linked-accounts hidden></section>
      <section class="profile-todo-card" data-player-invitations aria-labelledby="playerInvitationsTitle" hidden>
        <header class="dashboard-panel-head"><h3 id="playerInvitationsTitle">Player invitations</h3></header>
        <p>Choose a player and share their one-time code. The code expires after seven days.</p>
        <form class="platform-form player-request-approval" data-player-invitation-form>
          <label>Squad player <select name="player" required></select></label>
          <button type="submit" class="dashboard-row-action">Create invitation code</button>
        </form>
        <div class="profile-image-field" data-player-invitation-result hidden>
          <label class="platform-form">Invitation code <input type="text" readonly autocomplete="off"></label>
          <button type="button" class="dashboard-row-action" data-copy-invitation>Copy code</button>
        </div>
        <p role="status" data-player-invitation-status></p>
        <div class="dashboard-task-list" role="list" data-player-invitation-list></div>
      </section>
      <section class="profile-todo-card" data-player-account-requests aria-labelledby="playerAccountRequestsTitle" hidden>
        <header class="dashboard-panel-head">
          <div><h3 id="playerAccountRequestsTitle">Player account requests</h3></div>
          <button type="button" class="dashboard-row-action" data-player-requests-refresh>Refresh</button>
        </header>
        <p role="status" data-player-requests-status></p>
        <div class="dashboard-task-list" role="list" data-player-requests-list></div>
      </section>
    </section>
  `;
}
