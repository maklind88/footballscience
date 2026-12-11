export function createClient(context, signal) {
  async function request(path, body) {
    const token = await context.getAuthToken();
    if (!token || !context.isCurrent()) throw Object.assign(new Error("Sign in again to use Staff Development."), { status: 401 });
    const response = await fetch(path, {
      method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined, signal, cache: "no-store", redirect: "error",
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) throw Object.assign(
      new Error(payload?.reason || "Cannot reach Staff Development. Check your connection and try again."), { status: response.status });
    return payload;
  }
  async function load() {
    const data = await request("/api/sdp" + (context.teamId ? "?teamId=" + encodeURIComponent(context.teamId) : ""));
    if (data.actorId !== context.actorId || (context.teamId && data.teamId !== context.teamId)) {
      throw Object.assign(new Error("Your account or team has changed. Reopen Staff Development."), { status: 403 });
    }
    return data;
  }
  async function seasons(teamId) {
    const result = await request("/api/team-seasons").catch(() => null);
    return result?.team?.id === teamId ? result.seasons : [];
  }
  function send(model, staffId, command) {
    const document = command.type === "private" ? model.privateNotes[staffId] :
      command.type === "library" ? model.library : model.plans[staffId];
    return request("/api/sdp", { teamId: model.teamId, staffId, version: document?.version || 0, command });
  }
  async function upload(model, id, file) {
    const { url, attachment } = await send(model, id, { type: "upload", mime: file.type, size: file.size, name: file.name });
    const result = await fetch(url, {
      method: "PUT", credentials: "omit", headers: { "Content-Type": file.type }, body: file, signal, redirect: "error",
    });
    if (!result.ok) throw new Error("The attachment could not be uploaded. Try again.");
    return attachment;
  }
  return { load, seasons, send, upload };
}
