import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import fs from "node:fs";
import { rateLimitBuckets } from "../api/_lib/platform-security.js";
import { createSdpHandler } from "../api/sdp.js";
import { readSnapshot, signEvidence, writeSnapshot } from "../api/_lib/sdp-database.js";

test.beforeEach(() => rateLimitBuckets.clear());

const id = n => "20000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [actor, team, staff, other, attachmentId] = [1, 2, 3, 4, 5].map(id);
const pdf = { id: attachmentId, name: "Review.pdf", mime: "application/pdf", size: 800 };

const owner = { id: actor, status: "active", role: "admin", appMetadataRole: "admin", canPreviewWorkspaces: true };
function fixture({ admin = false, account = owner, actorRole } = {}) {
  const snapshot = {
    actorId: actor, teamId: team, actorRole: actorRole || (admin ? "admin" : "medical"), admin,
    library: { version: 0 },
    staff: [
      { id: actor, canManage: admin, name: "Self" },
      { id: staff, canManage: true, name: "Subject", managerId: actor },
    ],
    plans: {
      [staff]: { version: 0, managerId: actor, profile: { ambitions: "Leadership" } },
      [actor]: { version: 2, sharedFeedback: "Shared", profile: { ambitions: "Confidential" } },
      [other]: { version: 1, sharedFeedback: "Another team" },
    },
    privateNotes: {
      [staff]: { version: 2, notes: [{ body: "A private note" }] },
      [actor]: { version: 1, notes: [{ body: "Another manager" }] },
    },
  };
  const writes = [], reads = [], suggestions = [], files = [];
  const handler = createSdpHandler({
    readAccess: async () => ({}),
    getCurrentActor: async () => account,
    readSnapshot: async (...args) => { reads.push(args); return structuredClone(snapshot); },
    writeSnapshot: async write => writes.push(write),
    suggest: async input => { suggestions.push(input); return { enabled: false }; },
    signEvidence: async (...args) => { files.push(args); return { url: "https://example.invalid" }; },
  });

  async function request(command, opts = {}) {
    const body = command ? { command, teamId: team, staffId: staff, version: 0, ...opts.body } : {};
    const req = Readable.from([JSON.stringify(body)]);
    Object.assign(req, { method: opts.method || (command ? "POST" : "GET"), url: opts.url || "/api/sdp", headers: {} });
    const headers = {};
    let json;
    const res = { setHeader(key, value) { headers[key] = value; }, end(value) { json = JSON.parse(value); } };
    await handler(req, res);
    assert.equal(headers["Cache-Control"], "private, no-store");
    return { code: res.statusCode, json };
  }
  return { snapshot, request, reads, writes, suggestions, files };
}

test("SDP rejects unauthenticated, paused, player-only and guest actors, invalid scope and methods", async () => {
  const invalidAccounts = [
    [null, 401], [{ id: actor, status: "paused" }, 403], [{ id: actor, playerOnly: true }, 403],
  ];
  for (const [account, code] of invalidAccounts) {
    const api = fixture({ account });
    assert.equal((await api.request()).code, code);
    assert.equal(api.reads.length, 0);
  }
  assert.equal((await fixture({ actorRole: "guest" }).request()).code, 403);
  const api = fixture();
  assert.equal((await api.request(null, { method: "DELETE" })).code, 405);
  assert.equal((await api.request(null, { url: "/api/sdp?teamId=legacy" })).code, 400);
  assert.equal((await api.request({ type: "profile", responsibilities: "x".repeat(200000) })).code, 413);
  assert.equal(api.reads.length, 0);
});

test("A staff or admin role never grants SDP without the verified owner, including reminders and evidence", async () => {
  for (const change of [{ canPreviewWorkspaces: false }, { role: "coach" }, { appMetadataRole: "coach" },
    { status: "paused" }, { playerOnly: true }, { role: "team-admin", appMetadataRole: "team-admin" }]) {
    rateLimitBuckets.clear(); // Each identity is a separate test scenario.
    const api = fixture({ admin: true, account: { ...owner, ...change } });
    assert.equal((await api.request()).code, 403);
    assert.equal((await api.request(null, { url: "/api/sdp?reminders=1" })).code, 403);
    for (const type of ["prepare", "upload", "download", "meeting", "private", "library", "assign", "share"]) {
      assert.equal((await api.request({ type, canPreviewWorkspaces: true })).code, 403);
    }
    assert.deepEqual([api.reads, api.writes, api.suggestions, api.files], [[], [], [], []]);
  }
});

test("SDP limits self reads to shared feedback and scope to authorized records", async () => {
  const api = fixture();
  const response = await api.request();
  assert.equal(response.code, 200);
  assert.deepEqual(api.reads, [[actor, null, null]]);
  assert.deepEqual(response.json.plans[actor], { sharedFeedback: "Shared" });
  assert.equal(response.json.plans[other], undefined);
  assert.equal(response.json.privateNotes[actor], undefined);
  assert.equal(response.json.privateNotes[staff].notes[0].body, "A private note");
});

test("SDP navigation gets one reminder bit, without meeting or staff details", async () => {
  const api = fixture();
  const url = "/api/sdp?reminders=1";
  assert.deepEqual((await api.request(null, { url })).json, { ok: true, actorId: actor, dueSoon: false });
  api.snapshot.plans[staff].commitments = [{ id: "one", action: "Confidential", dueDate: "2025-04-02", status: "open" }];
  assert.deepEqual((await api.request(null, { url })).json, { ok: true, actorId: actor, dueSoon: true });
  api.snapshot.staff[1].canManage = false;
  assert.equal((await api.request(null, { url })).json.dueSoon, false);
});

test("SDP enforces delegation before uploads, AI, private notes, assignment or edits", async () => {
  const api = fixture();
  for (const target of [actor, other]) {
    for (const type of ["prepare", "upload", "download", "private", "share", "meeting", "profile"]) {
      const result = await api.request({ type }, { body: { staffId: target, admin: true } });
      assert.equal(result.code, 403);
    }
  }
  for (const type of ["assign", "library"]) assert.equal((await api.request({ type })).code, 403);
  assert.equal(api.writes.length + api.suggestions.length + api.files.length, 0);
});

test("SDP prepares from the authorized server document, never a form or private draft", async () => {
  const api = fixture();
  const cmd = { type: "prepare", templateId: "initial", plan: {}, provider: "fake", privateNotes: "secret" };
  const result = await api.request(cmd, { body: { actorId: other } });
  assert.deepEqual(result.json, { ok: true, enabled: false });
  assert.equal(api.suggestions[0].plan.profile.ambitions, "Leadership");
  assert.equal(api.suggestions[0].staff.id, staff);
  assert.equal(JSON.stringify(api.suggestions).includes("private"), false);
  assert.equal((await api.request({ ...cmd, meetingId: other })).code, 400);
  assert.equal(api.suggestions.length, 1);
  assert.equal(api.writes.length, 0);
});

test("SDP command saves are server-authored, revision checked and separated by visibility", async () => {
  const api = fixture({ admin: true });
  assert.equal((await api.request({ type: "assign", managerId: staff })).code, 400);
  assert.equal((await api.request({ type: "assign", managerId: other })).code, 400);
  assert.equal((await api.request({ type: "assign", managerId: actor })).code, 200);
  const command = { type: "profile", ambitions: "Mentoring", managerId: other, notes: ["injected"] };
  assert.equal((await api.request(command, { body: { version: 3 } })).code, 409);
  assert.equal((await api.request(command, { body: { actorId: other, document: { managerId: other } } })).code, 200);
  assert.equal(api.writes[1].document.managerId, actor);
  assert.equal(api.writes[1].document.notes, undefined);
  assert.equal(api.writes[1].document.history[0].actorId, actor);
  const note = { type: "private", kind: "reflection", body: "Listen more." };
  assert.equal((await api.request(note)).code, 409);
  const saved = await api.request(note, { body: { version: 2 } });
  assert.equal(saved.code, 200);
  const written = api.writes[2].document.notes.at(-1);
  assert.deepEqual(saved.json, { ok: true, noteId: written.id, createdAt: written.createdAt });
  assert.equal(api.writes[2].document.notes.length, 2);
  assert.equal(api.writes[2].document.profile, undefined);
  assert.equal((await api.request({ type: "library", kind: "roles", name: "Tutor" })).code, 200);
  assert.equal(api.writes[3].staffId, null);
  assert.deepEqual(api.writes[3].document.roles, ["Tutor"]);
});

test("Completing a conversation sets only the new booking time and validates it before writing", async () => {
  const api = fixture({ admin: true });
  const cmd = { type: "meeting", templateId: "initial", status: "completed", duration: 45,
    date: "2025-01-10", time: "10:00", nextDate: "2025-02-10", nextTime: "14:35" };
  for (const nextTime of ["", "9:00", "24:00", "12:60", "14:35:00", null, ["14:35"]]) {
    assert.equal((await api.request({ ...cmd, nextTime })).code, 400);
  }
  assert.equal((await api.request({ ...cmd, status: "scheduled" })).code, 400);
  assert.equal((await api.request({ ...cmd, nextDate: "" })).code, 400);
  assert.equal((await api.request(cmd, { body: { version: 1 } })).code, 409);
  assert.equal(api.writes.length, 0);
  assert.equal((await api.request(cmd)).code, 200);
  assert.equal(api.writes.length, 1);
  const { meetings } = api.writes[0].document;
  assert.deepEqual(meetings.map(m => [m.status, m.date, m.time]), [
    ["completed", cmd.date, cmd.time], ["scheduled", cmd.nextDate, cmd.nextTime],
  ]);
  assert.equal(meetings[0].followUpId, meetings[1].id);
  assert.ok(meetings.every(m => !("nextTime" in m)));
});

test("SDP observation attachments reject arbitrary object paths, file types and injected fields", async () => {
  const api = fixture();
  const observation = { type: "observation", observation: "Listened first", date: "2026-09-20" };
  for (const change of [{ id: "../other" }, { mime: "text/html" }, { name: "file.js" }, { size: 99999999 }]) {
    assert.equal((await api.request({ ...observation, attachment: { ...pdf, ...change } })).code, 400);
  }
  assert.equal((await api.request({ ...observation, attachment: { ...pdf, url: "injected" } })).code, 200);
  assert.deepEqual(api.writes[0].document.observations[0].attachment, pdf);
  assert.deepEqual(api.writes[0].command.attachment, pdf);
});

test("SDP database transport rejects scope mismatches, signs only scoped objects and withholds error details", async t => {
  const previous = { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.SUPABASE_URL = "https://project.example.invalid";
  process.env.SUPABASE_SECRET_KEY = "test-only";
  const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
    const path = new URL(url).pathname;
    if (path.endsWith("sdp_read")) return Response.json({ actorId: actor, teamId: other });
    if (path.endsWith("sdp_write")) return Response.json({ code: "40001", message: "Confidential" }, { status: 500 });
    if (path.includes("upload")) return Response.json({ url: path.replace("/storage/v1", "") + "?token=fake" });
    assert.deepEqual(JSON.parse(init.body), { expiresIn: 60 });
    return Response.json({ signedURL: path.replace("/storage/v1", "") + "?token=fake" });
  });
  await assert.rejects(readSnapshot(actor, team, staff), { status: 403 });
  await assert.rejects(writeSnapshot({ actorId: actor, teamId: team, staffId: staff, command: { type: "profile" } }),
    error => error.status === 409 && !error.message.includes("Confidential"));
  await assert.rejects(signEvidence(team, staff, { type: "download", id: attachmentId }, { observations: [] }), { status: 403 });
  assert.equal(mock.mock.callCount(), 2);
  const upload = await signEvidence(team, staff, { type: "upload", ...pdf });
  assert.notEqual(upload.attachment.id, pdf.id);
  assert.ok(upload.url.includes(team + "/" + staff + "/" + upload.attachment.id));
  const download = await signEvidence(team, staff, { type: "download", id: attachmentId }, { observations: [{ attachment: pdf }] });
  assert.ok(download.url.endsWith("token=fake&download=Review.pdf"));
});

test("SDP records are private and the write RPC rechecks scope, version, attachment and audit", () => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const matching = fs.readdirSync(directory).filter(name => /^\d{14}_staff_development_plan\.sql$/.test(name));
  assert.equal(matching.length, 1);
  const sql = fs.readFileSync(new URL(matching[0], directory), "utf8");
  for (const table of ["plans", "private_notes", "audit_log", "library"]) {
    assert.ok(sql.includes("alter table app_private.sdp_" + table + " enable row level security"));
  }
  for (const term of ["app_private.sdp_staff(p_team)", "m.organization_id = t.organization_id",
    "u.raw_app_meta_data->>'role'", "author_id = p_actor", "old_manager is distinct from p_actor",
    "version = p_version", "insert into app_private.sdp_audit_log", "with recursive chain",
    "from storage.objects", "from public, anon, authenticated, service_role"]) assert.ok(sql.includes(term), term);
});

test("Observation links are scoped, versioned and preserve the original formal observation", async () => {
  const api = fixture();
  const observation = { id: id(44), observation: "Waited for the player", areaId: "", actorId: staff, date: "2026-02-01" };
  const area = { id: id(45), name: "Communication" };
  Object.assign(api.snapshot.plans[staff], { observations: [observation], areas: [area] });
  const command = { type: "linkObservation", id: observation.id, areaId: area.id, observation: "Forged" };
  assert.equal((await api.request(command, { body: { staffId: other } })).code, 403);
  assert.equal((await api.request(command, { body: { version: 1 } })).code, 409);
  assert.equal((await api.request({ ...command, areaId: id(99) })).code, 400);
  assert.equal(api.writes.length, 0);
  assert.equal((await api.request(command)).code, 200);
  assert.deepEqual(api.writes[0].document.observations[0], { ...observation, areaId: area.id });
});

test("Experiment writes require subject delegation and the current document version", async () => {
  const api = fixture();
  api.snapshot.plans[staff].areas = [{ id: "a", startDate: "2026-01-01" }];
  const command = { type: "experiment", title: "Pause", behaviour: "Wait", areaId: "a", activity: "training",
    evidence: "Another reply", startDate: "2026-04-10", reviewDate: "2026-04-23" };
  assert.equal((await api.request(command, { body: { staffId: other } })).code, 403);
  assert.equal((await api.request(command, { body: { version: 8 } })).code, 409);
  assert.equal((await api.request(command)).code, 200);
  assert.equal(api.writes.length, 1);
  assert.equal(api.writes[0].document.experiments[0].actorId, actor);
  assert.equal((await api.request({ type: "reviewExperiment", id: "fake" }, { body: { staffId: other } })).code, 403);
});

test("A leadership focus belongs only to the author's own private document", async () => {
  const api = fixture({ admin: true });
  const cmd = { type: "private", kind: "leadershipFocus", body: "Ask one more question", month: "2027-01", review: "Waited" };
  assert.equal((await api.request(cmd, { body: { version: 2 } })).code, 403);
  const options = { body: { version: 1, staffId: actor } };
  assert.equal((await api.request({ ...cmd, month: "2026-13" }, options)).code, 400);
  assert.equal((await api.request(cmd, options)).code, 200);
  assert.equal(api.writes.length, 1);
  assert.equal(api.writes[0].staffId, actor);
  assert.equal(api.writes[0].document.notes.at(-1).review, "Waited");
});

test("Only a private reservation for this profile and context can supply a new meeting ID", async () => {
  const api = fixture();
  const result = await api.request({ type: "private", kind: "preparation", templateId: "initial",
    body: "Private guide", questions: ["One", "Two", "Three"] }, { body: { version: 2 } });
  assert.equal(result.code, 200);
  const { bookingId, noteId } = result.json;
  assert.ok(bookingId && bookingId !== noteId);
  const command = { type: "meeting", bookingId, status: "scheduled", templateId: "initial",
    time: "10:00", date: "2027-01-10", duration: 30 };
  assert.equal((await api.request(command)).code, 400);
  api.snapshot.privateNotes[staff] = api.writes[0].document;
  assert.equal((await api.request({ ...command, templateId: "annual" })).code, 400);
  assert.equal((await api.request(command)).code, 200);
  const plan = api.writes[1].document;
  assert.equal(plan.meetings[0].id, bookingId);
  assert.doesNotMatch(JSON.stringify(plan), /Private guide|Three/);
  api.snapshot.plans[staff] = { ...plan, version: 1 };
  assert.equal((await api.request(command, { body: { version: 1 } })).code, 400);
});

test("Only the verified platform owner can delete a closed conversation in a managed plan at its current version", async () => {
  const account = { id: actor, role: "admin", appMetadataRole: "admin", status: "active", canPreviewWorkspaces: true };
  const command = { type: "deleteMeeting", id: id(31) };
  for (const options of [
    { admin: true, account: { ...account, canPreviewWorkspaces: false } },
    { admin: true, account: { ...account, appMetadataRole: "coach" } },
    { admin: false, account },
    { account: { id: actor, status: "active", role: "coach" } },
  ]) {
    const denied = fixture(options);
    assert.equal((await denied.request({ ...command, canPreviewWorkspaces: true, admin: true })).code, 403);
    assert.deepEqual(denied.writes, []);
  }
  const api = fixture({ admin: true, account });
  const plan = api.snapshot.plans[staff];
  plan.meetings = [{ id: command.id, status: "completed", notes: "Private discussion" },
    { id: id(32), status: "scheduled" }];
  assert.equal((await api.request(command, { body: { staffId: other } })).code, 403);
  assert.equal((await api.request(command, { body: { version: 1 } })).code, 409);
  for (const key of [undefined, "", "other", id(32), id(33)]) {
    assert.equal((await api.request({ ...command, id: key })).code, 400);
  }
  assert.deepEqual(api.writes, []);
  const result = await api.request(command);
  assert.deepEqual(result, { code: 200, json: { ok: true } });
  assert.equal(api.writes.length, 1);
  const { document, ...scope } = api.writes[0];
  assert.deepEqual(scope, { actorId: actor, teamId: team, staffId: staff, version: 0, command });
  assert.deepEqual(document.meetings, [plan.meetings[1]]);
  assert.deepEqual(document.profile, plan.profile);
  assert.doesNotMatch(JSON.stringify(document), /Private discussion|A private note/);
});
