import { mountPlayerAppNavigation } from "./player-app-management-renderer.mjs";
import { mountLinkedPlayerAccounts } from "./linked-player-accounts.mjs";
import { mountPlayerInvitations } from "./player-invitations.mjs";
const reviewEndpoint = "/api/player-account-requests";
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function reviewerKey(user) {
  if (!user?.id || user.playerOnly || user.role !== "admin" || user.status !== "active") return "";
  return JSON.stringify([user.id, user.role, user.status, user.clubId, user.teamId]);
}

const registrationLabels = Object.freeze({
  "awaiting-account": "Waiting for the player to set up an account",
  "verify-email": "Waiting for email verification",
  ready: "Ready to review",
  unavailable: "This email cannot be used for player access",
});

function renderApproval(document, request, players, review) {
  const form = document.createElement("form");
  form.className = "platform-form player-request-approval";
  const label = document.createElement("label");
  label.textContent = "Squad player";
  const select = document.createElement("select");
  select.required = true;
  const prompt = new document.defaultView.Option("Choose a player", "", true, true);
  prompt.disabled = true;
  select.append(prompt);
  for (const { id, name, number } of players) {
    select.append(new document.defaultView.Option(number ? `${name} · #${number}` : name, id));
  }
  label.append(select);
  const button = document.createElement("button");
  button.type = "submit";
  button.className = "dashboard-row-action";
  button.textContent = "Link and approve";
  form.append(label, button);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (select.value) void review({ id: request.id, playerId: select.value });
  });
  return form;
}

function renderRequest(document, request, players, review) {
  const row = document.createElement("div");
  row.className = "profile-image-field";
  row.setAttribute("role", "listitem");

  const details = document.createElement("div");
  details.className = "dashboard-task-copy";
  const name = document.createElement("strong");
  name.textContent = [request.firstName, request.lastName].filter(Boolean).join(" ");
  const email = document.createElement("span");
  email.textContent = request.email;
  details.append(name, email);

  const requestedAt = new Date(request.requestedAt);
  if (request.requestedAt && Number.isFinite(requestedAt.getTime())) {
    const time = document.createElement("time");
    time.dateTime = requestedAt.toISOString();
    time.textContent = dateTime.format(requestedAt);
    details.append(time);
  }

  const status = registrationLabels[request.registration];
  if (status) {
    const note = document.createElement("span");
    note.className = "player-request-state";
    note.textContent = status;
    details.append(note);
  }

  const actions = document.createElement("div");
  actions.className = "player-request-actions";
  if (request.registration === "ready" && players.length) {
    actions.append(renderApproval(document, request, players, review));
  }

  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.className = "dashboard-row-action";
  dismiss.textContent = "Dismiss request";
  dismiss.setAttribute("aria-label", `Dismiss request from ${name.textContent || email.textContent}`);
  dismiss.addEventListener("click", () => void review({ id: request.id }));
  actions.append(dismiss);
  row.append(details, actions);
  return row;
}

// The archive still needs the original account links for access review and revocation.
// Filter only Team's active listings by their exact Squad IDs. Pending sign-up requests
// have no linked profile and must remain reviewable, even for a matching name.
function activePlayerListings(data, archivedIds) {
  if (!archivedIds.size) return data;
  const visible = { ...data };
  if (Array.isArray(data.players)) visible.players = data.players.filter(({ id }) => !archivedIds.has(id));
  for (const field of ["accounts", "invitations"]) {
    if (Array.isArray(data[field])) visible[field] = data[field].filter(({ playerId }) => !archivedIds.has(playerId));
  }
  return visible;
}

export function createPlayerAccountRequestsInbox({ getActiveWorkspaceId, getCurrentUser, getPlayerProfilesState, win }) {
  let active = null;

  function readUser() {
    const store = win.platformAuthStore;
    const user = typeof store?.getCurrentUser === "function" ? store.getCurrentUser() : getCurrentUser();
    return store?.canPreviewWorkspaces?.(user) === true ? user : null;
  }

  function clear() {
    if (!active) return;
    const { management, section, controller, observer, list, status } = active;
    active = null;
    controller.abort();
    observer?.disconnect();
    management.hidden = true;
    section.hidden = true;
    list.replaceChildren();
    status.textContent = "";
  }

  function mount(management) {
    const key = reviewerKey(readUser());
    if (!management || !key || getActiveWorkspaceId() !== "staff") return;
    const archivedIds = new Set((getPlayerProfilesState?.()?.archivedPlayers || []).map(({ id }) => id));
    const archiveKey = JSON.stringify([...archivedIds].sort());
    if (active?.management === management && active.key === key && active.archiveKey === archiveKey) return;
    clear();

    const section = management.querySelector("[data-player-account-requests]");
    const document = management.ownerDocument;
    const list = section.querySelector("[data-player-requests-list]");
    const status = section.querySelector("[data-player-requests-status]");
    const refresh = section.querySelector("[data-player-requests-refresh]");
    const controller = new AbortController();
    const navigation = mountPlayerAppNavigation(management, controller.signal);
    const requestCount = navigation.querySelector("[data-player-pending-count]");
    const requestTab = requestCount.closest("button");

    function showRequestCount(count, hasMore = false) {
      const label = hasMore ? `${count}+` : String(count);
      requestCount.hidden = count === 0;
      requestCount.textContent = count ? label : "";
      if (count) requestTab.setAttribute("aria-description", `${label} pending requests`);
      else requestTab.removeAttribute("aria-description");
    }

    showRequestCount(0);
    const unavailable = management.querySelector("[data-player-access-unavailable]");
    unavailable.hidden = true;
    const isCurrent = () => active?.controller === controller && management.isConnected &&
      getActiveWorkspaceId() === "staff" && reviewerKey(readUser()) === key;
    const observer = typeof win.MutationObserver === "function" ? new win.MutationObserver(() => {
      if (active?.controller === controller && !isCurrent()) clear();
    }) : null;
    active = { key, archiveKey, management, section, controller, observer, list, status };
    management.hidden = false;
    section.hidden = false;
    refresh.hidden = false;
    if (document.body) observer?.observe(document.body, { attributes: true, attributeFilter: ["data-active-workspace"] });
    win.addEventListener?.("platform:user-change", ({ detail }) => {
      if (active?.controller === controller && (reviewerKey(detail?.user) !== key || !isCurrent())) clear();
    }, { signal: controller.signal });

    function showUnavailable() {
      clear();
      management.hidden = false;
      navigation.hidden = true;
      unavailable.hidden = false;
    }

    async function request(method, decision, endpoint = reviewEndpoint) {
      const token = await win.platformAuthStore?.getAccessToken?.();
      if (!isCurrent()) return null;
      if (!token) {
        showUnavailable();
        return null;
      }
      const response = await win.fetch(endpoint, {
        method,
        cache: "no-store",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(decision ? { "Content-Type": "application/json" } : {}),
        },
        body: decision ? JSON.stringify(decision) : undefined,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
      });
      if (!isCurrent()) return null;
      if (response.status === 401 || response.status === 403) {
        showUnavailable();
        return null;
      }
      const data = await response.json();
      if (!isCurrent()) return null;
      if (!response.ok || data?.ok !== true) {
        const error = new Error("Player account requests are unavailable.");
        error.status = response.status;
        if (typeof data?.reason === "string") error.reason = data.reason;
        throw error;
      }
      return method === "GET" ? activePlayerListings(data, archivedIds) : data;
    }

    let busy = false;
    function setBusy(next) {
      busy = next;
      refresh.disabled = next;
      for (const control of list.querySelectorAll("button, select")) control.disabled = next;
    }

    async function load(decision) {
      if (busy || !isCurrent()) return;
      setBusy(true);
      const approval = Boolean(decision?.playerId);
      const done = approval ? "Player linked and approved." : "Request dismissed.";
      status.textContent = approval ? "Linking player…" : decision ? "Dismissing request…" : "Loading requests…";
      let handled = false;
      try {
        if (decision) {
          if (!await request("PATCH", decision)) return;
          handled = true;
          list.replaceChildren();
        }
        const data = await request("GET");
        if (!data) return;
        if (!Array.isArray(data.requests)) throw new Error("Invalid player account request response.");
        const players = Array.isArray(data.players) ? data.players : [];
        list.replaceChildren(...data.requests.map((row) => renderRequest(document, row, players, load)));
        showRequestCount(data.requests.length, data.hasMore === true);
        status.textContent = [
          handled ? done : "",
          data.requests.length ? "" : "No pending player account requests.",
          data.rosterUnavailable ? "Squad profiles could not be loaded. Refresh to try again." : "",
          Array.isArray(data.players) && !players.length ? "No active Squad profiles are available to link." : "",
          data.hasMore ? "More requests will appear as you handle these." : "",
        ].filter(Boolean).join(" ");
        management.hidden = false;
        section.hidden = false;
      } catch (error) {
        if (!isCurrent()) return;
        status.textContent = handled ? `${done} Refresh to see the latest requests.`
          : decision ? error.reason || "The request could not be updated. Try again."
          : "Player account requests could not be loaded. Try again.";
        management.hidden = false;
        section.hidden = false;
      } finally {
        if (isCurrent()) setBusy(false);
      }
    }

    refresh.addEventListener("click", () => void load(), { signal: controller.signal });
    const mountOptions = { request, win, signal: controller.signal, isCurrent };
    mountPlayerInvitations(management.querySelector("[data-player-invitations]"), mountOptions);
    mountLinkedPlayerAccounts(management.querySelector("[data-player-linked-accounts]"), mountOptions);
    void load();
  }

  return { clear, getReviewerKey: () => reviewerKey(readUser()), mount };
}
