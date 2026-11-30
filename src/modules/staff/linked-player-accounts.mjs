import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";

const endpoint = "/api/player-account-requests?view=accounts";

export function mountLinkedPlayerAccounts(section, { request, win, signal, isCurrent }) {
  if (!section || signal.aborted) return;
  section.innerHTML = `
    <header class="dashboard-panel-head">
      <div><h3 id="linkedPlayerAccountsTitle">Linked player accounts</h3></div>
      <button type="button" class="dashboard-row-action" data-linked-accounts-refresh>Refresh</button>
    </header>
    <p role="status" data-linked-accounts-status>Loading player accounts…</p>
    <div data-linked-accounts-controls hidden>
      <div class="platform-form player-request-approval">
        <label>Player account <select name="account"></select></label>
        <button type="button" class="dashboard-row-action" data-revoke-player-access>Revoke access</button>
      </div>
      <form class="platform-form player-request-approval" hidden>
        <label>New password <input type="password" name="password" autocomplete="new-password" minlength="8" maxlength="72" required></label>
        <button type="submit" class="dashboard-row-action">Save password</button>
      </form>
    </div>
  `;
  const status = section.querySelector("[data-linked-accounts-status]");
  const controls = section.querySelector("[data-linked-accounts-controls]");
  const select = section.querySelector("select");
  const form = section.querySelector("form");
  const password = form.elements.password;
  const revoke = section.querySelector("[data-revoke-player-access]");
  const refresh = section.querySelector("[data-linked-accounts-refresh]");
  let accounts = [];
  let busy = false;

  const current = () => !signal.aborted && isCurrent();
  const selected = () => accounts.find(({ userId }) => userId === select.value);
  const label = ({ name, email }) => email ? `${name} · ${email}` : name;
  const updateControls = () => {
    form.reset();
    form.hidden = selected()?.canSetPassword !== true;
    revoke.hidden = !selected();
  };

  function renderAccounts() {
    const previous = select.value;
    const option = (text, value) => {
      const entry = section.ownerDocument.createElement("option");
      entry.textContent = text;
      entry.value = value;
      return entry;
    };
    const placeholder = option("Choose a player account", "");
    placeholder.disabled = true;
    select.replaceChildren(placeholder, ...accounts.map((account) => option(label(account), account.userId)));
    select.value = accounts.some(({ userId }) => userId === previous) ? previous : "";
    controls.hidden = accounts.length === 0;
    updateControls();
  }

  const setBusy = (value) => {
    busy = value;
    for (const input of section.querySelectorAll("button, input, select")) input.disabled = value;
  };

  async function run(operation) {
    if (busy || !current()) return;
    setBusy(true);
    try {
      await operation();
    } catch (error) {
      if (current()) status.textContent = error.reason || "Player account management is temporarily unavailable. Try again.";
    } finally {
      if (current()) setBusy(false);
    }
  }

  function load() {
    return run(async () => {
      status.textContent = "Loading player accounts…";
      const data = await request("GET", undefined, endpoint);
      if (!data || !current()) return;
      if (!Array.isArray(data.accounts)) throw new Error("Invalid linked account list.");
      accounts = data.accounts;
      renderAccounts();
      status.textContent = accounts.length ? "" : "No linked player accounts.";
    });
  }

  function changeAccount(action) {
    return run(async () => {
      const account = selected();
      if (!account) return;
      const { playerId, userId, linkedAt } = account;
      const body = { action, playerId, userId, linkedAt };
      if (action === "revoke") {
        const confirmed = await confirmPlatformAction({
          title: "Revoke Player App access?",
          message: `${label(account)} will lose access to the Player App. The player's profile and history will be kept.`,
          confirmLabel: "Revoke access", tone: "danger", win,
        });
        if (!confirmed || !current()) return;
      } else {
        body.password = password.value;
        form.reset();
      }
      const data = await request("PATCH", body, endpoint);
      if (!data || !current()) return;
      if (action === "revoke") {
        accounts = accounts.filter((item) => item !== account);
        renderAccounts();
      }
      status.textContent = action === "revoke" ? "Player App access revoked." : "Player password updated.";
    });
  }

  section.setAttribute("aria-labelledby", "linkedPlayerAccountsTitle");
  section.hidden = false;
  refresh.addEventListener("click", load, { signal });
  select.addEventListener("change", updateControls, { signal });
  revoke.addEventListener("click", () => void changeAccount("revoke"), { signal });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (selected()?.canSetPassword === true) void changeAccount("set-password");
  }, { signal });
  signal.addEventListener("abort", () => {
    form.reset();
    accounts = [];
    section.replaceChildren();
    section.hidden = true;
  }, { once: true });
  void load();
}
