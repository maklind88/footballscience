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
      <div class="player-access-table-wrap player-access-rows" data-player-account-scroll>
        <table class="player-access-table" aria-label="Linked player accounts">
          <thead><tr>
            <th scope="col" class="player-register-name">Player</th>
            <th scope="col" class="player-register-email">Sign-in email</th>
            <th scope="col" class="player-register-access">Access</th>
            <th scope="col" class="player-register-action"><span class="team-workspace-sr-only">Actions</span></th>
          </tr></thead>
          <tbody data-player-account-list></tbody>
        </table>
      </div>
      <p class="player-access-status" data-player-search-empty hidden>No players match your search.</p>
    </div>
    <aside id="playerAccountDetail" class="player-access-detail" data-player-account-detail aria-labelledby="playerAccountDetailName" hidden>
      <button type="button" class="player-access-back player-access-quiet" data-player-account-back>Back to accounts</button>
      <div class="player-access-identity">
        <span class="player-access-initials" data-player-account-initials aria-hidden="true"></span>
        <h4 id="playerAccountDetailName" data-player-account-name tabindex="-1"></h4>
      </div>
      <dl class="player-access-fields">
        <div><dt>Sign-in email</dt><dd data-player-account-email></dd></div>
        <div><dt>Access</dt><dd data-player-account-state></dd></div>
        <div data-player-account-linked-since hidden><dt>Linked since</dt><dd><time></time></dd></div>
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
    </aside>
  </div>
`;

export function playerInitials(name) {
  return String(name || "").trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0] || "").join("").toUpperCase();
}

export function renderPlayerAccountRow(document, account) {
  const row = document.createElement("tr");
  row.dataset.playerRegisterRow = account.userId;
  row.innerHTML = `
    <td class="player-register-name">
      <div class="player-register-person">
        <span class="player-access-initials" aria-hidden="true"></span>
        <span class="player-access-entry"><strong></strong><small class="player-register-mobile-email"></small></span>
      </div>
    </td>
    <td class="player-register-email"></td>
    <td class="player-register-access"><span data-player-register-state></span></td>
    <td class="player-register-action">
      <button type="button" class="player-access-manage player-access-quiet" data-player-account-row aria-controls="playerAccountDetail" aria-expanded="false">Manage</button>
    </td>`;
  const email = account.email || "Sign-in email unavailable";
  const button = row.querySelector("[data-player-account-row]");
  button.dataset.playerAccountRow = account.userId;
  button.setAttribute("aria-label", `Manage ${account.name}`);
  row.querySelector(".player-access-initials").textContent = playerInitials(account.name);
  row.querySelector("strong").textContent = account.name;
  row.querySelector(".player-register-email").textContent = email;
  row.querySelector(".player-register-mobile-email").textContent = email;
  return row;
}
