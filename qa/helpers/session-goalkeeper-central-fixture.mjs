import transport from "../../api/_lib/session-state-transport.js";
import { applyLibraryChange } from "../../src/modules/exercise-library/library-save-protocol.mjs";
import { applySessionDateChange, sessionDateValue } from "../../src/modules/session-planner/session-save-protocol.mjs";
import { installSetPiecesCentralFixture } from "./set-pieces-central-fixture.mjs";

const sessionKey = "football-session-planner-v3";
export const libraryKey = "football-session-exercise-library-v1";

export async function useSessionsCentralFixture(page, sessions, supportingEntries = {}) {
  const auth = await installSetPiecesCentralFixture(page);
  auth.actor.app_metadata.role = "coach";
  const server = {
    state: { selectedDate: Object.keys(sessions)[0], sessions: structuredClone(sessions) },
    revision: 10, writes: [], libraryWrites: [],
    library: () => JSON.parse(supportingEntries[libraryKey] || "[]"),
  };
  const supportingRevisions = new Map();
  if (!Object.hasOwn(supportingEntries, libraryKey)) supportingEntries[libraryKey] = "[]";
  server.updateSupportingEntry = (key, value) => {
    supportingEntries[key] = value;
    supportingRevisions.set(key, (supportingRevisions.get(key) ?? 10) + 1);
  };
  const metadata = (key = sessionKey) => ({
    revision: key === sessionKey ? server.revision : (supportingRevisions.get(key) ?? 10),
    organizationId: "set-pieces-org",
  });

  await page.route("**/api/app-state**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      const keys = new URL(request.url()).searchParams.get("keys")?.split(",") || [sessionKey];
      const stateEntries = { ...supportingEntries, [sessionKey]: JSON.stringify(server.state) };
      const presentKeys = keys.filter((key) => Object.hasOwn(stateEntries, key));
      return route.fulfill({ json: {
        ok: true,
        entries: Object.fromEntries(presentKeys.map((key) => [key, stateEntries[key]])),
        metadata: Object.fromEntries(presentKeys.map((key) => [key, metadata(key)])),
        absentKeys: keys.filter((key) => !Object.hasOwn(stateEntries, key)),
      } });
    }
    const body = request.postDataJSON();
    if (body.key === libraryKey && body.libraryChange) {
      const currentRevision = metadata(libraryKey).revision;
      const result = applyLibraryChange(server.library(), body.libraryChange);
      if (!result.ok || currentRevision !== body.baseRevision) {
        return route.fulfill({ status: 409, json: { ok: false, currentRevision, conflicts: result.conflicts } });
      }
      server.updateSupportingEntry(libraryKey, result.value);
      server.libraryWrites.push(body.libraryChange);
      return route.fulfill({ json: {
        ok: true, value: result.value, metadata: metadata(libraryKey), libraryChange: { id: body.libraryChange.id },
      } });
    }
    if (body.key !== sessionKey || !body.sessionChange) {
      return route.fulfill({ status: 400, json: { ok: false, reason: "Expected a Sessions date command." } });
    }
    const change = JSON.parse(await transport.decodeSessionStateValue(sessionKey, body.sessionChange));
    if (server.revision !== body.baseRevision) {
      return route.fulfill({ status: 409, json: { ok: false, currentRevision: server.revision } });
    }
    const result = applySessionDateChange(server.state, change);
    if (!result.ok) {
      return route.fulfill({ status: 409, json: { ok: false, currentRevision: server.revision, conflicts: result.conflicts } });
    }
    server.state = result.state;
    server.writes.push(change);
    server.revision++;
    return route.fulfill({ json: {
      ok: true,
      metadata: metadata(),
      sessionChange: JSON.stringify({ id: change.id, date: change.date, value: sessionDateValue(server.state, change.date) }),
    } });
  });
  return server;
}
