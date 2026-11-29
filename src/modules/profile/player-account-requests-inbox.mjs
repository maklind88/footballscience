const reviewerRoles = new Set(["admin", "club-admin"]);
const reviewEndpoint = "/api/player-account-requests";
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function reviewerKey(user) {
  if (!user?.id || user.playerOnly || !reviewerRoles.has(user.role)) return "";
  return JSON.stringify([user.id, user.role, user.status, user.clubId, user.teamId]);
}

function renderRequest(document, request, markHandled) {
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

  const button = document.createElement("button");
  button.type = "button";
  button.className = "dashboard-row-action";
  button.textContent = "Mark handled";
  button.setAttribute("aria-label", `Mark request from ${name.textContent || email.textContent} handled`);
  button.addEventListener("click", () => void markHandled(request.id));
  row.append(details, button);
  return row;
}

export function createPlayerAccountRequestsInbox({ getActiveWorkspaceId, getCurrentUser, win }) {
  let active = null;

  function readUser() {
    const store = win.platformAuthStore;
    return typeof store?.getCurrentUser === "function" ? store.getCurrentUser() : getCurrentUser();
  }

  function clear() {
    if (!active) return;
    const { section, controller, observer, list, status } = active;
    active = null;
    controller.abort();
    observer?.disconnect();
    section.hidden = true;
    list.replaceChildren();
    status.textContent = "";
  }

  function mount(section) {
    const key = reviewerKey(readUser());
    if (!section || !key || getActiveWorkspaceId() !== "my-profile") return;

    const document = section.ownerDocument;
    const list = section.querySelector("[data-player-requests-list]");
    const status = section.querySelector("[data-player-requests-status]");
    const refresh = section.querySelector("[data-player-requests-refresh]");
    const controller = new AbortController();
    const isCurrent = () => active?.controller === controller && section.isConnected &&
      getActiveWorkspaceId() === "my-profile" && reviewerKey(readUser()) === key;
    const observer = typeof win.MutationObserver === "function" ? new win.MutationObserver(() => {
      if (active?.controller === controller && !isCurrent()) clear();
    }) : null;
    active = { section, controller, observer, list, status };
    if (document.body) observer?.observe(document.body, { attributes: true, attributeFilter: ["data-active-workspace"] });
    win.addEventListener?.("platform:user-change", ({ detail }) => {
      if (active?.controller === controller && reviewerKey(detail?.user) !== key) clear();
    }, { signal: controller.signal });

    async function request(method, id) {
      const token = await win.platformAuthStore?.getAccessToken?.();
      if (!isCurrent()) return null;
      if (!token) {
        clear();
        return null;
      }
      const response = await win.fetch(reviewEndpoint, {
        method,
        cache: "no-store",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(method === "PATCH" ? { "Content-Type": "application/json" } : {}),
        },
        body: method === "PATCH" ? JSON.stringify({ id }) : undefined,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
      });
      if (!isCurrent()) return null;
      if (response.status === 401 || response.status === 403) {
        clear();
        return null;
      }
      const data = await response.json();
      if (!isCurrent()) return null;
      if (!response.ok || data?.ok !== true) throw new Error("Player account requests are unavailable.");
      return data;
    }

    let busy = false;
    function setBusy(next) {
      busy = next;
      refresh.disabled = next;
      for (const button of list.querySelectorAll("button")) button.disabled = next;
    }

    async function load(id) {
      if (busy || !isCurrent()) return;
      setBusy(true);
      status.textContent = id ? "Marking request handled…" : "Loading requests…";
      let handled = false;
      try {
        if (id) {
          if (!await request("PATCH", id)) return;
          handled = true;
          list.replaceChildren();
        }
        const data = await request("GET");
        if (!data) return;
        if (!Array.isArray(data.requests)) throw new Error("Invalid player account request response.");
        list.replaceChildren(...data.requests.map((row) => renderRequest(document, row, load)));
        status.textContent = [
          handled ? "Request marked handled." : "",
          data.requests.length ? "" : "No pending player account requests.",
          data.hasMore ? "More requests will appear as you handle these." : "",
        ].filter(Boolean).join(" ");
        section.hidden = false;
      } catch {
        if (!isCurrent()) return;
        status.textContent = handled ? "Request marked handled. Refresh to see the latest requests."
          : id ? "The request could not be marked handled. Try again."
          : "Player account requests could not be loaded. Try again.";
        section.hidden = false;
      } finally {
        if (isCurrent()) setBusy(false);
      }
    }

    refresh.addEventListener("click", () => void load(), { signal: controller.signal });
    void load();
  }

  return { clear, mount };
}
