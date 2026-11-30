import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { playerAccountDirectoryMarkup, playerInitials, renderPlayerAccountRow } from "./player-account-directory-view.mjs";

const endpoint = "/api/player-account-requests?view=accounts";
const linkedDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const searchText = (value) => String(value || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase().trim();

export function mountLinkedPlayerAccounts(section, { request, win, signal, isCurrent }) {
  if (!section || signal.aborted) return;
  section.innerHTML = playerAccountDirectoryMarkup;
  const find = (selector) => section.querySelector(selector);
  const listStatus = find("[data-linked-accounts-status]");
  const actionStatus = find("[data-player-account-action-status]");
  const controls = find("[data-linked-accounts-controls]");
  const search = find("[data-player-account-search]");
  const list = find("[data-player-account-list]");
  const noMatches = find("[data-player-search-empty]");
  const details = find("[data-player-account-detail]");
  const detailName = find("[data-player-account-name]");
  const linkedSince = find("[data-player-account-linked-since]");
  const linkedTime = linkedSince.querySelector("time");
  const back = find("[data-player-account-back]");
  const tableScroll = find("[data-player-account-scroll]");
  const form = find("#playerAccountPasswordForm");
  const password = form.elements.password;
  const accountActions = find(".player-access-actions");
  const changePassword = find("[data-player-change-password]");
  const revoke = find("[data-revoke-player-access]");
  const refresh = find("[data-linked-accounts-refresh]");
  let accounts = new Map();
  let selectedId = "";
  let verified = false;
  let busy = false;
  let listScrollTop = 0;

  const current = () => !signal.aborted && isCurrent();
  const selected = () => accounts.get(selectedId);

  function showPassword(open) {
    form.hidden = !open;
    accountActions.hidden = open;
    changePassword.setAttribute("aria-expanded", String(open));
    if (open) password.focus();
    else form.reset();
  }

  function updateButtons() {
    refresh.disabled = busy;
    search.disabled = busy;
    back.disabled = busy;
    for (const row of list.querySelectorAll("button")) row.disabled = busy;
    for (const input of form.querySelectorAll("button, input")) input.disabled = busy || !verified;
    changePassword.disabled = busy || !verified;
    revoke.disabled = busy || !verified;
  }

  function selectAccount(id) {
    const account = accounts.get(id);
    const nextId = account ? id : "";
    if (selectedId !== nextId) {
      selectedId = nextId;
      showPassword(false);
      actionStatus.textContent = "";
    }
    for (const row of list.querySelectorAll("[data-player-register-row]")) {
      const rowSelected = row.dataset.playerRegisterRow === selectedId;
      row.querySelector("[data-player-account-row]").setAttribute("aria-expanded", String(rowSelected));
      const state = row.querySelector("[data-player-register-state]");
      state.textContent = verified ? "Linked" : "Refresh required";
      state.dataset.verified = String(verified);
    }
    controls.toggleAttribute("data-player-account-inspected", Boolean(account));
    details.hidden = !account;
    if (!account) return;
    find("[data-player-account-initials]").textContent = playerInitials(account.name);
    detailName.textContent = account.name;
    find("[data-player-account-email]").textContent = account.email || "Unavailable";
    find("[data-player-account-state]").textContent = verified ? "Linked" : "Refresh required";
    const linkedDate = new Date(account.linkedAt || "");
    linkedSince.hidden = !Number.isFinite(linkedDate.getTime());
    if (!linkedSince.hidden) {
      linkedTime.dateTime = linkedDate.toISOString();
      linkedTime.textContent = linkedDateFormat.format(linkedDate);
    }
    changePassword.hidden = account.canSetPassword !== true;
    find("[data-player-password-unavailable]").hidden = account.canSetPassword === true;
    if (!verified || account.canSetPassword !== true) showPassword(false);
  }

  function filterAccounts() {
    const terms = searchText(search.value).split(/\s+/).filter(Boolean);
    let hasMatches = false;
    let visibleSelection = "";
    for (const row of list.querySelectorAll("[data-player-register-row]")) {
      const id = row.dataset.playerRegisterRow;
      const account = accounts.get(id);
      const searchableText = searchText([account?.name, account?.email].filter(Boolean).join(" "));
      row.hidden = !terms.every((term) => searchableText.includes(term));
      if (!row.hidden) {
        hasMatches = true;
        if (id === selectedId) visibleSelection = id;
      }
    }
    noMatches.hidden = hasMatches;
    selectAccount(visibleSelection);
  }

  function renderAccounts() {
    list.replaceChildren(...Array.from(accounts.values(), (account) => renderPlayerAccountRow(section.ownerDocument, account)));
    controls.hidden = accounts.size === 0;
    filterAccounts();
  }

  async function run(operation, onFailure) {
    if (busy || !current()) return;
    busy = true;
    updateButtons();
    try {
      await operation();
    } catch (error) {
      if (current()) onFailure(error);
    } finally {
      if (current()) {
        busy = false;
        updateButtons();
      }
    }
  }

  function load() {
    return run(async () => {
      verified = false;
      showPassword(false);
      listStatus.textContent = "Loading player accounts…";
      actionStatus.textContent = "";
      const data = await request("GET", undefined, endpoint);
      if (!data || !current()) return;
      if (!Array.isArray(data.accounts)) throw new Error("Invalid linked account list.");
      accounts = new Map(data.accounts.map((account) => [account.userId, account]));
      verified = true;
      renderAccounts();
      listStatus.textContent = accounts.size ? "" : "No linked player accounts.";
    }, () => {
      selectAccount(selectedId);
      listStatus.textContent = accounts.size
        ? "The last loaded list is shown. Refresh successfully to manage access."
        : "Player accounts could not be loaded. Try Refresh.";
    });
  }

  function changeAccount(action) {
    return run(async () => {
      const account = selected();
      if (!account || !verified) return;
      const { playerId, userId, linkedAt } = account;
      const body = { action, playerId, userId, linkedAt };
      actionStatus.textContent = "";
      if (action === "revoke") {
        const confirmed = await confirmPlatformAction({
          title: "Revoke Player App access?",
          message: `${account.name} will lose access to the Player App. The player's profile and history will be kept.`,
          confirmLabel: "Revoke access", tone: "danger", win,
        });
        if (!confirmed || !current()) return;
      } else {
        if (account.canSetPassword !== true || form.hidden) return;
        body.password = password.value;
        showPassword(false);
      }
      const data = await request("PATCH", body, endpoint);
      if (!data || !current()) return;
      if (action === "revoke") {
        accounts.delete(userId);
        renderAccounts();
        listStatus.textContent = accounts.size ? "Player App access revoked." : "Player App access revoked. No linked player accounts.";
      } else {
        actionStatus.textContent = "Player password updated.";
      }
    }, (error) => {
      const message = action === "revoke" ? "Could not confirm the access change." : "Could not confirm the password change.";
      if (action === "set-password" && [400, 422].includes(error.status)) showPassword(true);
      if (!error.status || error.status === 409 || error.status >= 500) {
        verified = false;
        selectAccount(selectedId);
      }
      actionStatus.textContent = error.reason === "Player services are temporarily unavailable. Try again."
        ? `${message} Refresh before trying again.`
        : error.reason || `${message} Refresh before trying again.`;
    });
  }

  section.setAttribute("aria-labelledby", "linkedPlayerAccountsTitle");
  section.hidden = false;
  refresh.addEventListener("click", () => void load(), { signal });
  search.addEventListener("input", () => filterAccounts(), { signal });
  list.addEventListener("click", (event) => {
    const manage = event.target.closest("[data-player-account-row]");
    if (!manage || busy || !current()) return;
    listScrollTop = tableScroll.scrollTop;
    selectAccount(manage.dataset.playerAccountRow);
    detailName.focus({ preventScroll: true });
    detailName.scrollIntoView({ block: "nearest" });
  }, { signal });
  back.addEventListener("click", () => {
    const previous = Array.from(list.querySelectorAll("[data-player-account-row]"))
      .find((button) => button.dataset.playerAccountRow === selectedId);
    selectAccount("");
    tableScroll.scrollTop = listScrollTop;
    const focusTarget = previous || search;
    focusTarget.focus({ preventScroll: true });
    focusTarget.scrollIntoView({ block: "nearest" });
  }, { signal });
  changePassword.addEventListener("click", () => showPassword(form.hidden), { signal });
  find("[data-player-cancel-password]").addEventListener("click", () => {
    showPassword(false);
    changePassword.focus();
  }, { signal });
  revoke.addEventListener("click", () => void changeAccount("revoke"), { signal });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void changeAccount("set-password");
  }, { signal });
  signal.addEventListener("abort", () => {
    form.reset();
    accounts.clear();
    section.replaceChildren();
    section.hidden = true;
  }, { once: true });
  void load();
}
