export const playerAccountDirectoryMarkup = `
  <header class="player-access-header">
    <h3 id="linkedPlayerAccountsTitle">Player accounts</h3>
    <div class="player-access-header-actions">
      <button type="button" class="player-access-quiet" data-linked-accounts-refresh>Refresh</button>
      <button type="button" class="player-access-primary" data-player-access-open="invitations">Invite player</button>
    </div>
  </header>
  <p class="player-access-status" role="status" data-linked-accounts-status>Loading player accounts…</p>
  <div class="player-access-layout" data-linked-accounts-controls hidden>
    <div class="player-access-directory">
      <input type="search" data-player-account-search aria-label="Search player accounts" placeholder="Search by name or email" autocomplete="off" spellcheck="false">
      <div class="player-access-rows" data-player-account-list aria-label="Linked player accounts"></div>
      <p class="player-access-status" data-player-search-empty hidden>No players match your search.</p>
    </div>
    <div class="player-access-detail">
      <p class="player-access-status" data-player-account-placeholder>Select a player to manage their login.</p>
      <div data-player-account-detail hidden>
        <div class="player-access-identity">
          <span class="player-access-initials" data-player-account-initials aria-hidden="true"></span>
          <h4 data-player-account-name></h4>
        </div>
        <dl class="player-access-fields">
          <div><dt>Sign-in email</dt><dd data-player-account-email></dd></div>
          <div><dt>Access</dt><dd data-player-account-state></dd></div>
        </dl>
        <div class="player-access-actions">
          <button type="button" class="player-access-primary" aria-expanded="false" aria-controls="playerAccountPasswordForm" data-player-change-password>Change password</button>
          <button type="button" class="player-access-quiet player-access-danger" data-revoke-player-access>Revoke access</button>
        </div>
        <p class="player-access-status" data-player-password-unavailable hidden>Password changes are unavailable for this account.</p>
        <form id="playerAccountPasswordForm" class="player-access-password" hidden>
          <label>New password <input type="password" name="password" autocomplete="new-password" minlength="8" maxlength="72" required></label>
          <div>
            <button type="submit" class="player-access-primary">Save password</button>
            <button type="button" class="player-access-quiet" data-player-cancel-password>Cancel</button>
          </div>
        </form>
        <p class="player-access-status" role="status" data-player-account-action-status></p>
      </div>
    </div>
  </div>
`;

export function playerInitials(name) {
  return String(name || "").trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0] || "").join("").toUpperCase();
}

export function renderPlayerAccountRow(document, account) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "player-access-row";
  button.dataset.playerAccountRow = account.userId;
  button.innerHTML = '<span class="player-access-initials" aria-hidden="true"></span><span class="player-access-entry"><strong></strong><small></small></span>';
  button.querySelector(".player-access-initials").textContent = playerInitials(account.name);
  button.querySelector("strong").textContent = account.name;
  button.querySelector("small").textContent = account.email || "Sign-in email unavailable";
  return button;
}
