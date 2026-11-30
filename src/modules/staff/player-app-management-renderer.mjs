export function renderPlayerAppManagement() {
  return `
    <section class="staff-shell player-app-management" data-player-app-management aria-labelledby="teamPlayerAppTitle" hidden>
      <h2 id="teamPlayerAppTitle" class="team-workspace-sr-only">Player App</h2>
      <section class="player-access-surface" data-player-linked-accounts hidden></section>
      <div class="player-access-onboarding">
        <section data-player-invitations aria-labelledby="playerInvitationsTitle" hidden>
          <header class="player-access-header"><h3 id="playerInvitationsTitle">Player invitations</h3></header>
          <form class="platform-form player-request-approval" data-player-invitation-form>
            <label>Squad player <select name="player" required></select></label>
            <button type="submit" class="player-access-quiet">Create invitation code</button>
          </form>
          <p class="player-access-status">Share the code with the player to set up their account. One-time codes expire after seven days.</p>
          <div class="profile-image-field" data-player-invitation-result hidden>
            <label class="platform-form">Invitation code <input type="text" readonly autocomplete="off"></label>
            <button type="button" class="player-access-quiet" data-copy-invitation>Copy code</button>
          </div>
          <p class="player-access-status" role="status" data-player-invitation-status></p>
          <div class="dashboard-task-list" role="list" data-player-invitation-list></div>
        </section>
        <section data-player-account-requests aria-labelledby="playerAccountRequestsTitle" hidden>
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
