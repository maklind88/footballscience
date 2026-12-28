function confirmedSelection(data, change) {
  if (!Array.isArray(data.people) || data.people.some(p => !p?.id || typeof p.name !== "string")) return false;
  const people = new Set(data.people.map(p => p.id));
  if (people.has(data.ownerId) || people.size !== data.people.length) return false;
  if (change && change.restricted !== data.restricted) return false;
  return ["viewerIds", "editorIds"].every(role => {
    const ids = data[role];
    if (!Array.isArray(ids) || (!data.restricted && ids.length)) return false;
    // Consume each directory entry once, even across roles.
    if (!ids.every(id => people.delete(id))) return false;
    return !change || (change[role]?.length === ids.length && ids.every(id => change[role].includes(id)));
  });
}

// Only the authenticated response can open a restricted date. Viewer data
// stays in the current window and is never written to the shared deck cache.
export function createPresentationAccessClient({ win, storageKey, services }) {
  const user = () => services.getUser();
  const scope = () => JSON.stringify([user()?.id, user()?.teamId, services.bridge()?.getReadScope?.()]);
  const canManage = () => user()?.role === "admin" && Boolean(services.canManage(user()));
  const revision = () => Number(services.bridge()?.getStatus?.().metadata?.[storageKey]?.revision || 0);
  const unavailable = "Could not verify presentation access. Check your connection and try again.";
  const stale = "This meeting changed. Reopen it before changing access.";
  const pending = "Wait for your presentation changes to sync, then try again.";

  async function request(target, signal, settings, body) {
    const before = scope();
    const current = user();
    if (!current?.id || (settings && !canManage())) throw new Error(unavailable);
    const params = new URLSearchParams({ date: target.dateValue, meetingType: target.meetingType });
    if (settings) {
      const teamId = services.getTeamId(current);
      if (!teamId) throw new Error("Choose a team before managing presentation access.");
      params.set("presentationAccess", teamId);
    } else params.set("presentationGate", "1");
    let response;
    try {
      const token = await services.getToken();
      if (!token || before !== scope()) throw new Error();
      response = await win.fetch("/api/app-state?" + params, {
        method: body ? "POST" : "GET", redirect: "error", cache: "no-store", credentials: "omit",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
        headers: { Authorization: "Bearer " + token, ...(body && { "Content-Type": "application/json" }) },
        ...(body && { body: JSON.stringify(body) }),
      });
      const data = await response.json();
      if (!response.ok || !data?.ok || !Number.isSafeInteger(data.revision) || data.revision < 0
        || signal.aborted || before !== scope()) throw new Error();
      return data;
    } catch {
      if (response?.status === 409) throw new Error(stale);
      if (response?.status === 403) {
        // A membership change need not bump the presentation revision. Request a
        // fresh projection so the sync bridge can retire the old read cache.
        if (!settings && !signal.aborted && before === scope() && !services.pending()) {
          refreshProjection().catch(() => {}); // Access remains denied if sync is unavailable.
        }
        throw new Error("You do not have access to this meeting.");
      }
      throw new Error(body ? "Access was not confirmed. Reopen access settings to check." : unavailable);
    }
  }

  async function check(target, signal) {
    const data = await request(target, signal, false);
    if (data.userId !== user()?.id || !["open", "owner", "editor", "viewer", "blocked"].includes(data.mode)
      || (data.mode === "open" && data.readOnly)
      || (data.mode === "owner" && !canManage())
      || (data.mode === "viewer" && (!data.deck || data.deck.access?.userId !== data.userId
        || data.deck.access?.mode !== "viewer" || data.deck.access.version !== data.version))
      || (data.mode !== "open" && !data.version)) throw new Error(unavailable);
    return data;
  }

  async function refreshProjection() {
    await services.bridge()?.hydrate?.({ fresh: true, keys: [storageKey] });
  }

  async function refresh(rev) {
    if (revision() >= rev) return;
    if (services.pending()) throw new Error(pending);
    await refreshProjection();
    if (revision() < rev) throw new Error(stale);
  }

  async function settings(target, signal, change) {
    await services.flush();
    if (services.pending()) throw new Error(pending);
    const data = await request(target, signal, true, change);
    if (!canManage() || data.ownerId !== user()?.id || typeof data.restricted !== "boolean"
      || !confirmedSelection(data, change)) {
      throw new Error("Access was not confirmed. Reopen access settings to check.");
    }
    return data;
  }
  return { check, refresh, settings, scope, canManage, revision };
}
