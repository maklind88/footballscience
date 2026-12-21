import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const sameIds = (a, b) => a.length === b.length && a.every(id => b.includes(id));

function verifiedList(state, data, requestedIds) {
  if (!data?.ok || data.userId !== state.userId || !uuid.test(data.teamId)
    || (state.teamId && state.teamId !== data.teamId) || !data.teamName?.trim()
    || !Number.isSafeInteger(data.revision) || data.revision < 0
    || !Array.isArray(data.candidates) || !Array.isArray(data.readerIds)) return false;
  const ids = new Set();
  for (const person of data.candidates) {
    if (!uuid.test(person?.id) || person.id === state.userId || !person.name?.trim()
      || typeof person.role !== "string" || ids.has(person.id)) return false;
    ids.add(person.id);
  }
  // Membership changes can remove a candidate between two visits.
  const readers = [...new Set(data.readerIds.filter(id => ids.has(id)))];
  if (requestedIds && (!sameIds(readers, requestedIds) || data.revision <= state.revision)) return false;
  Object.assign(state, { teamId: data.teamId, revision: data.revision, readers });
  return true;
}

function renderList(state, { teamName, candidates }, saved) {
  const choices = candidates.map(({ id, name, role }) => `<label>
    <input type="checkbox" value="${esc(id)}"${state.readers.includes(id) ? " checked" : ""}>
    <span>${esc(name)}</span><small>${esc(role.replaceAll("-", " "))}</small>
  </label>`).join("");
  state.panel.innerHTML = `
    <p><strong>${esc(teamName)}</strong></p>
    <p>Each coach can read their own reflections. You and the people you select can read every coach’s past and future individual training reflections for this team. Other admins need your permission too.</p>
    ${choices ? `<fieldset><legend>Additional readers</legend>
      <div class="reflection-reader-list">${choices}</div>
    </fieldset>` : '<p>No other staff members are eligible.</p>'}
    <footer><span role="status">${saved ? "Access saved." : ""}</span>
      ${choices ? '<button type="button" data-reader-save disabled>Save access</button>' : ""}
    </footer>`;
}

// The server supplies the active team and eligible staff. The Admin directory
// can include unrelated teams and is never the source of a grant.
export function createAdminReflectionReaders({
  getCurrentPlatformUser, getPlatformAuthStore, getPlatformApiAccessToken,
  getUserTeamId, fetchRef = globalThis.fetch, win = globalThis,
}) {
  let current;

  function scope() {
    const auth = getPlatformAuthStore?.();
    const user = getCurrentPlatformUser?.();
    if (!user?.id || user.role !== "admin" || auth?.isDevMode?.()
      || auth?.canPreviewWorkspaces?.(user) !== true) return null;
    const localTeamId = uuid.test(user.teamId) ? user.teamId : getUserTeamId?.(user);
    return localTeamId ? { userId: user.id, localTeamId } : null;
  }

  function matches(state, next = scope()) {
    return state && state === current && state.userId === next?.userId && state.localTeamId === next.localTeamId;
  }

  function reset() {
    current?.controller.abort();
    current?.root.remove();
    current = null;
  }

  function showError(state, code) {
    const reason = code === 409 ? "Access changed. Reload before choosing readers again."
      : code === 403 ? "You no longer have access to this setting."
      : "Access could not be confirmed. Reload to check who can read reflections.";
    state.panel.innerHTML = `<p role="alert">${reason}</p>
      <button type="button" data-reader-reload>Reload access</button>`;
  }

  async function request(state, readerIds) {
    if (!matches(state) || state.busy) return;
    state.busy = true;
    const { signal } = state.controller;
    if (readerIds) {
      state.panel.querySelector("fieldset").disabled = true;
      state.panel.querySelector("[data-reader-save]").disabled = true;
      state.panel.querySelector("[role=status]").textContent = "Saving…";
    } else state.panel.innerHTML = '<p role="status">Loading staff…</p>';
    try {
      const token = await getPlatformApiAccessToken();
      if (!token || !matches(state)) throw new Error();
      const url = "/api/reflection-readers?teamId=" + encodeURIComponent(state.localTeamId);
      const response = await fetchRef(url, {
        method: readerIds ? "POST" : "GET", cache: "no-store", credentials: "omit", redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
        headers: { Authorization: "Bearer " + token, ...(readerIds && { "Content-Type": "application/json" }) },
        ...(readerIds && { body: JSON.stringify({ teamId: state.teamId, revision: state.revision, readerIds }) }),
      });
      if (!response.ok) throw Object.assign(new Error(), { status: response.status });
      const data = await response.json();
      if (!matches(state) || !verifiedList(state, data, readerIds)) throw new Error();
      renderList(state, data, Boolean(readerIds));
    } catch (error) {
      if (matches(state)) showError(state, error.status);
    } finally {
      state.busy = false;
      if (state === current && !matches(state)) reset();
    }
  }

  function create(root, owner) {
    root.className = "admin-settings-disclosure admin-reflection-readers";
    root.innerHTML = '<summary>Individual training reflections</summary><div></div>';
    const panel = root.querySelector("div");
    const state = { ...owner, root, panel, controller: new AbortController(),
      teamId: uuid.test(owner.localTeamId) ? owner.localTeamId : "" };
    const selected = () => Array.from(panel.querySelectorAll("input:checked"), input => input.value);
    root.addEventListener("toggle", () => {
      if (root.open && !state.busy) void request(state);
    });
    panel.addEventListener("change", () => {
      if (!matches(state) || state.busy) return;
      const changed = !sameIds(state.readers, selected());
      panel.querySelector("[data-reader-save]").disabled = !changed;
      panel.querySelector("[role=status]").textContent = changed ? "Unsaved changes" : "";
    });
    panel.addEventListener("click", event => {
      if (event.target.closest("[data-reader-save]")) void request(state, selected());
      if (event.target.closest("[data-reader-reload]")) void request(state);
    });
    return state;
  }

  win.addEventListener?.("platform:user-change", () => { if (!matches(current)) reset(); });
  return host => {
    const owner = host && scope();
    if (!matches(current, owner)) reset();
    if (!owner) return;
    current ??= create(host.ownerDocument.createElement("details"), owner);
    host.hidden = false;
    host.replaceChildren(current.root);
  };
}
