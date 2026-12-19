export function createClient(context, signal) {
  return async (before, command) => {
    const token = await context.getAuthToken();
    if (!token || !context.isCurrent() || signal.aborted) throw denied();
    const response = await fetch("/api/season-review", {
      method: command ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: command && JSON.stringify({
        actorId: before.actorId, teamId: before.teamId, clubId: before.clubId,
        version: before.version, command,
      }),
      cache: "no-store", redirect: "error", signal,
    });
    const next = await response.json().catch(() => null);
    if (signal.aborted || !context.isCurrent()) throw denied();
    if (!response.ok || next?.ok !== true) {
      if ([401, 403, 404].includes(response.status)) throw denied();
      const message = response.status === 409 ? "This review has changed. Copy your edits and reload the page before trying again."
        : [400, 422].includes(response.status) && next?.reason ? next.reason : "Could not confirm your changes. Reload the page before trying again.";
      throw Object.assign(new Error(message), { status: response.status });
    }
    if (!next.actorId || next.actorId !== context.actorId || !next.teamId || !next.clubId ||
        (context.teamId && context.teamId !== next.teamId) ||
        (before && (before.teamId !== next.teamId || before.clubId !== next.clubId))) throw denied();
    return next;
  };
}

function denied() {
  return Object.assign(new Error("Access could not be verified. Reopen this workspace."), { status: 403 });
}
