const endpoint = "/api/player-account-requests?view=invitations";
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function mountPlayerInvitations(section, { request, win, signal, isCurrent }) {
  if (!section) return;
  const document = section.ownerDocument;
  const form = section.querySelector("[data-player-invitation-form]");
  const select = form.elements.player;
  const list = section.querySelector("[data-player-invitation-list]");
  const status = section.querySelector("[data-player-invitation-status]");
  const result = section.querySelector("[data-player-invitation-result]");
  const code = result.querySelector("input");
  let currentInvitationId = "";
  let busy = false;

  function clearCode() {
    code.value = "";
    currentInvitationId = "";
    result.hidden = true;
  }

  function render(data) {
    if (!Array.isArray(data.players) || !Array.isArray(data.invitations)) throw new Error("Invalid invitations.");
    const players = new Map(data.players.map((player) => [player.id, player]));
    const openInvites = new Set(data.invitations.map(({ playerId }) => playerId));
    select.replaceChildren(new document.defaultView.Option("Choose a player", "", true, true));
    select.options[0].disabled = true;
    for (const { id, name, number } of players.values()) {
      if (!openInvites.has(id)) select.append(new document.defaultView.Option(number ? `${name} · #${number}` : name, id));
    }
    list.replaceChildren(...data.invitations.map((invitation) => {
      const row = document.createElement("div");
      row.className = "profile-image-field";
      row.setAttribute("role", "listitem");
      const details = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = players.get(invitation.playerId)?.name || "Squad player";
      const expires = document.createElement("span");
      expires.textContent = `Expires ${dateFormat.format(new Date(invitation.expiresAt))}`;
      details.append(name, expires);
      const revoke = document.createElement("button");
      revoke.type = "button";
      revoke.className = "dashboard-row-action";
      revoke.textContent = "Revoke code";
      revoke.setAttribute("aria-label", `Revoke code for ${name.textContent}`);
      revoke.addEventListener("click", () => void load("PATCH", { revokeId: invitation.id }));
      row.append(details, revoke);
      return row;
    }));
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
    clearCode();
    list.replaceChildren();
    select.replaceChildren();
    section.hidden = true;
  }, { once: true });
  void load();
}
