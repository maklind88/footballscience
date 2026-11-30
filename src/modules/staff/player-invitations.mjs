const endpoint = "/api/player-account-requests?view=invitations";
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function mountPlayerInvitations(section, { request, win, signal, isCurrent }) {
  if (!section) return;
  const document = section.ownerDocument;
  const form = section.querySelector("[data-player-invitation-form]");
  const select = form.elements.player;
  const refresh = section.querySelector("[data-player-invitation-refresh]");
  const list = section.querySelector("[data-player-invitation-list]");
  const status = section.querySelector("[data-player-invitation-status]");
  const result = section.querySelector("[data-player-invitation-result]");
  const code = result.querySelector("input");
  let currentInvitationId = "";
  let busy = false;
  let expiryTimer;

  function clearCode() {
    code.value = "";
    currentInvitationId = "";
    result.hidden = true;
  }

  function render(data) {
    if (!Array.isArray(data.players) || !Array.isArray(data.invitations)) throw new Error("Invalid invitations.");
    win.clearTimeout(expiryTimer);
    const now = Date.now();
    const players = new Map(data.players.map((player) => [player.id, player]));
    const activeInvites = new Set();
    let nextExpiry = Infinity;
    const rows = data.invitations.map((invitation) => {
      const expiresAt = new Date(invitation.expiresAt || "");
      const timestamp = expiresAt.getTime();
      const expired = Number.isFinite(timestamp) && timestamp <= now;
      if (!expired) activeInvites.add(invitation.playerId);
      if (timestamp > now) nextExpiry = Math.min(nextExpiry, timestamp);
      if (expired && currentInvitationId === invitation.id) clearCode();

      const row = document.createElement("div");
      row.className = "profile-image-field";
      row.setAttribute("role", "listitem");
      const details = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = players.get(invitation.playerId)?.name || "Squad player";
      const state = document.createElement("span");
      state.className = "player-invitation-state";
      state.dataset.state = expired ? "expired" : "active";
      state.textContent = expired ? "Expired" : "Active";
      details.append(name, state);
      if (Number.isFinite(timestamp)) {
        const expires = document.createElement("time");
        expires.dateTime = expiresAt.toISOString();
        expires.textContent = `${expired ? "Expired" : "Expires"} ${dateFormat.format(expiresAt)}`;
        details.append(expires);
      }
      const revoke = document.createElement("button");
      revoke.type = "button";
      revoke.className = "dashboard-row-action";
      revoke.textContent = "Revoke code";
      revoke.hidden = expired;
      revoke.setAttribute("aria-label", `Revoke code for ${name.textContent}`);
      revoke.addEventListener("click", () => void load("PATCH", { revokeId: invitation.id }));
      row.append(details, revoke);
      return row;
    });
    const selection = select.value;
    select.replaceChildren(new document.defaultView.Option("Choose a player", "", true, true));
    select.options[0].disabled = true;
    for (const { id, name, number } of players.values()) {
      if (!activeInvites.has(id)) select.append(new document.defaultView.Option(number ? `${name} · #${number}` : name, id));
    }
    if (Array.from(select.options).some((option) => option.value === selection && selection)) select.value = selection;
    list.replaceChildren(...rows);
    if (Number.isFinite(nextExpiry) && !signal.aborted) {
      expiryTimer = win.setTimeout(() => {
        if (isCurrent()) render(data);
      }, Math.min(nextExpiry - now + 10, 2147483647));
    }
  }

  function setBusy(next) {
    busy = next;
    for (const control of section.querySelectorAll("select, button")) control.disabled = next;
  }

  async function load(method = "GET", body) {
    if (busy || signal.aborted) return;
    setBusy(true);
    status.textContent = "";
    try {
      let message = "";
      if (body) {
        const response = await request(method, body, endpoint);
        if (!response || signal.aborted) return;
        if (method === "POST") {
          currentInvitationId = response.id;
          code.value = response.code;
          result.hidden = false;
          message = "Code created. Copy it now to share with the player.";
        } else {
          if (currentInvitationId === body.revokeId) clearCode();
          message = "Invitation revoked.";
        }
      }
      const data = await request("GET", undefined, endpoint);
      if (!data || signal.aborted) return;
      render(data);
      status.textContent = message;
      section.hidden = false;
    } catch (error) {
      if (signal.aborted) return;
      status.textContent = error.reason || "Player invitations could not be loaded. Reopen My Team to try again.";
      section.hidden = false;
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  refresh.addEventListener("click", () => void load(), { signal });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (select.value) void load("POST", { playerId: select.value });
  }, { signal });
  section.querySelector("[data-copy-invitation]").addEventListener("click", async () => {
    if (!isCurrent()) return;
    try {
      await win.navigator.clipboard.writeText(code.value);
      if (!signal.aborted) status.textContent = "Code copied.";
    } catch {
      if (!signal.aborted) {
        code.focus();
        code.select();
        status.textContent = "Copy the selected code.";
      }
    }
  }, { signal });
  signal.addEventListener("abort", () => {
    win.clearTimeout(expiryTimer);
    clearCode();
    list.replaceChildren();
    select.replaceChildren();
    section.hidden = true;
  }, { once: true });
  void load();
}
