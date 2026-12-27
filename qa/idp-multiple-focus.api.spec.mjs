import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { createIdpActions } from "../src/modules/idp/idp-actions.mjs";
import { createIdpStore } from "../src/modules/idp/idp-state.mjs";
import { normalizeIdpReview, normalizeIdpMilestone } from "../src/modules/idp/domain/idp.models.mjs";
import { renderIdpWorkspace } from "../src/modules/idp/idp-renderer.mjs";
import { reviewContext } from "../src/modules/idp/idp-review.mjs";
import { selectIdpFocus, availableFocusLevels } from "../src/modules/idp/domain/idp-focus-selection.mjs";
import { buildIdpPlayerBoardBlock, blockToInterventionPatch } from "../src/modules/idp/idp-player-board-helpers.mjs";
import { renderFocusSelect } from "../src/modules/idp/idp-focus-controls.mjs";

const require = createRequire(import.meta.url);
const api = require("../api/_lib/idp-database.js");
const actor = { id: "coach-1", clubId: "club-ncc", teamId: "team-ncc-first" };
const mainId = "11111111-1111-4111-8111-111111111111";
const secondId = "22222222-2222-4222-8222-222222222222";
const foreignId = "33333333-3333-4333-8333-333333333333";

function installDatabaseMock() {
  const scope = { organization_id: actor.clubId, team_id: actor.teamId, player_id: "p1", deleted_at: null, row_version: 1 };
  const tables = {
    idp_profiles: [{ ...scope, id: randomUUID() }],
    idp_focuses: [
      { ...scope, id: mainId, title: "Crossing", focus_level: "main", status: "Active" },
      { ...scope, id: secondId, title: "Scanning", focus_level: "secondary", status: "Active" },
      { ...scope, player_id: "other-player", id: foreignId, title: "Other", focus_level: "main", status: "Active" },
    ],
    idp_development_interventions: [], idp_development_goals: [], idp_audit_events: [],
  };
  const writes = [];
  const originalFetch = globalThis.fetch;
  const oldEnv = { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY };
  process.env.SUPABASE_URL = "https://idp-test.invalid";
  process.env.SUPABASE_SECRET_KEY = "test-only-key";
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    expect(url.hostname).toBe("idp-test.invalid");
    const table = url.pathname.split("/").at(-1);
    if (url.pathname.startsWith("/auth/v1/admin/users/")) return Response.json({ id: table, app_metadata: { status: "active" } });
    const rows = tables[table] ||= [];
    const matching = rows.filter((row) => [...url.searchParams].every(([key, value]) => {
      if (value.startsWith("eq.")) return String(row[key]) === value.slice(3);
      if (value.startsWith("gt.")) return row[key] > value.slice(3);
      if (value === "not.is.null") return row[key] != null;
      if (value === "is.null") return row[key] == null;
      return true;
    }));
    if (!options.method || options.method === "GET") return Response.json(matching);
    const body = JSON.parse(options.body);
    writes.push({ table, body, params: url.searchParams, method: options.method });
    if (options.method === "POST") {
      if (body.id && rows.some((row) => row.id === body.id)) return Response.json({ error: "Conflict" }, { status: 409 });
      const row = { id: randomUUID(), row_version: 1, deleted_at: null, ...body };
      rows.push(row);
      return Response.json([row]);
    }
    expect(options.method).toBe("PATCH");
    matching.forEach((row) => Object.assign(row, body, { row_version: row.row_version + 1 }));
    return Response.json(matching);
  };
  return { tables, writes, restore() {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(oldEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  } };
}

test("focus selection is stable by priority, explicit selection wins, multiple categories need not be unique", () => {
  const main = { id: mainId, focusLevel: "main", status: "Active", category: "Technical" };
  const secondary = { id: secondId, focusLevel: "secondary", status: "Active", category: "Technical" };
  const detail = { focuses: [secondary, main] };
  expect(selectIdpFocus(detail)).toBe(main);
  expect(selectIdpFocus(detail, secondId)).toBe(secondary);
  expect(availableFocusLevels(detail)).toEqual(["personal"]);
  expect(availableFocusLevels(detail, mainId)).toEqual(["main", "personal"]);
});

test("draft and unlinked existing exercises never acquire the current focus implicitly", () => {
  const detail = { profile: { playerId: "p1" }, focuses: [{ id: mainId, title: "Crossing", status: "Active" }], interventions: [] };
  const draft = buildIdpPlayerBoardBlock(detail);
  expect(draft.focusId).toBe("");
  expect(draft.title).toBe("Individual exercise 1");
  const linked = { id: randomUUID(), focusId: secondId, title: "Saved", boardState: {}, rowVersion: 3 };
  expect(blockToInterventionPatch(buildIdpPlayerBoardBlock(detail, { intervention: linked }))).toMatchObject({ focusId: secondId, rowVersion: 3 });
  expect(buildIdpPlayerBoardBlock(detail, { intervention: { ...linked, focusId: "" } }).focusId).toBe("");
  expect(renderFocusSelect(detail, secondId)).toContain(`value="${secondId}" selected>Archived focus (linked)`);
});

test("API saves free exercises then links, switches and unlinks focus without changing drawing or identity", async () => {
  const mock = installDatabaseMock();
  try {
    const created = await api.createDevelopmentIntervention({ playerId: "p1", title: "Free exercise", boardState: { tacticalElements: [{ id: "cone", type: "cone", x: 20, y: 30 }] } }, actor);
    expect(created.ok).toBe(true);
    let row = created.payload.intervention;
    expect(row.focus_id).toBeNull();
    const originalBoard = structuredClone(row.board_state);
    for (const changes of [{ focusId: mainId }, { title: "Renamed exercise" }, { focusId: secondId }, { focusId: "" }]) {
      const result = await api.updateDevelopmentIntervention({ id: row.id, playerId: "p1", rowVersion: row.row_version, ...changes }, actor);
      expect(result.ok, result.reason).toBe(true);
      expect(result.payload.intervention.focus_id).toBe((changes.focusId ?? row.focus_id) || null);
      expect(result.payload.intervention.title).toBe(changes.title ?? row.title);
      expect(result.payload.intervention.board_state).toEqual(originalBoard);
      row = result.payload.intervention;
    }
    expect(mock.tables.idp_development_interventions).toHaveLength(1);
    expect(mock.tables.idp_audit_events).toHaveLength(5);
    const patches = mock.writes.filter((write) => write.method === "PATCH");
    expect(patches).toHaveLength(4);
    for (const { body, params } of patches) {
      expect(params.has("row_version")).toBe(true);
      expect(body).not.toHaveProperty("board_state");
      expect(body).not.toHaveProperty("pitch_mode");
    }
  } finally { mock.restore(); }
});

test("API rejects wrong-player focus, invalid IDs and stale exercise versions without writes", async () => {
  const mock = installDatabaseMock();
  try {
    const created = await api.createDevelopmentIntervention({ playerId: "p1", title: "Free" }, actor);
    const row = created.payload.intervention;
    const count = mock.writes.length;
    for (const [focusId, status] of [[foreignId, 404], ["invalid", 400]]) {
      const result = await api.updateDevelopmentIntervention({ id: row.id, playerId: "p1", rowVersion: 1, focusId }, actor);
      expect(result).toMatchObject({ ok: false, status });
    }
    expect(await api.updateDevelopmentIntervention({ id: row.id, playerId: "p1", rowVersion: 7, focusId: mainId }, actor)).toMatchObject({ ok: false, status: 409 });
    expect(await api.addEvidence({ playerId: "p1", focusId: foreignId, note: "Wrong" }, actor)).toMatchObject({ ok: false, status: 404 });
    expect(await api.completeReview({ playerId: "p1", focusId: foreignId }, actor)).toMatchObject({ ok: false, status: 404 });
    expect(mock.writes).toHaveLength(count);
  } finally { mock.restore(); }
});

test("review decisions keep other focuses intact, replace the due date and appear once in History", async () => {
  const mock = installDatabaseMock();
  try {
    const [main, second] = mock.tables.idp_focuses;
    Object.assign(second, { profile_id: mock.tables.idp_profiles[0].id, review_date: "2021-01-01", evidence_status: "Has Evidence" });
    const review = { playerId: "p1", focusId: secondId, rowVersion: 1, reviewId: randomUUID(), decision: "adjust",
      nextAction: "Scan before <receiving>", followUpOn: "2099-01-12", progressSummary: "Better first touch" };
    for (const bad of [{ decision: "archive" }, { nextAction: " " }, { followUpOn: "2099-02-29" }, { followUpOn: "2001-01-01" }]) {
      expect(await api.completeReview({ ...review, ...bad }, actor)).toMatchObject({ ok: false, status: 400 });
    }
    expect(mock.writes).toHaveLength(0);
    const saved = await api.completeReview(review, actor);
    expect(saved).toMatchObject({ ok: true, payload: { warning: "", review: { id: review.reviewId, focus_id: secondId,
      metadata: { decision: "adjust", follow_up_on: "2099-01-12", focus_title: "Scanning" } } } });
    expect(main).toMatchObject({ row_version: 1, status: "Active" });
    expect(second).toMatchObject({ row_version: 2, status: "Reviewed", review_date: "2099-01-12" });
    expect(api.dashboardStatus({}, second, 0)).toBe("On Track");
    expect(mock.tables.idp_next_actions[0]).toMatchObject({ focus_id: secondId, due_on: "2099-01-12", source_id: review.reviewId });
    const patch = mock.writes.find((write) => write.method === "PATCH");
    expect(Object.fromEntries(patch.params)).toMatchObject({ row_version: "eq.1", id: "eq." + secondId,
      player_id: "eq.p1", deleted_at: "is.null", team_id: "eq." + actor.teamId, organization_id: "eq." + actor.clubId });
    expect(await api.completeReview(review, actor)).toMatchObject({ ok: false, status: 409 });
    expect(await api.completeReview({ ...review, rowVersion: 2 }, actor)).toMatchObject({ ok: false, status: 409 });
    expect(mock.tables.idp_reviews).toHaveLength(1);
    expect(mock.tables.idp_next_actions).toHaveLength(1);
    for (const milestones of [mock.tables.idp_milestones, []]) {
      const html = renderIdpWorkspace({
        ui: { selectedPlayerId: "p1", profileView: "history" },
        playerDetail: { profile: { playerId: "p1" }, reviews: [normalizeIdpReview(saved.payload.review)], milestones: milestones.map(normalizeIdpMilestone) },
      });
      expect(html.match(/Review completed/g)).toHaveLength(1);
      for (const copy of ["Adjust", "Scanning", "Scan before &lt;receiving&gt;", "Better first touch", "12 Jan 2099"]) expect(html).toContain(copy);
    }
    const ref = { playerId: "p1", focusId: secondId };
    await api.completeReview({ ...ref, rowVersion: 2, decision: "continue", followUpOn: "" }, actor);
    expect(second).toMatchObject({ row_version: 3, status: "Reviewed", review_date: null });
    await api.completeReview({ ...ref, rowVersion: 3, decision: "complete" }, actor);
    expect(second).toMatchObject({ row_version: 4, status: "Completed", completed_at: expect.any(String), deleted_at: null });
    expect(await api.completeReview({ ...ref, rowVersion: 4, decision: "continue" }, actor)).toMatchObject({ ok: false, status: 409 });
  } finally { mock.restore(); }
});

test("review warns about failed follow-up writes and refresh without retrying the saved decision", async () => {
  const mock = installDatabaseMock();
  try {
    const request = globalThis.fetch;
    globalThis.fetch = (url, options) => {
      if (options.method === "PATCH") return Response.json([]);
      if (options.method === "POST" && url.endsWith("/idp_milestones")) return Promise.reject(new Error("Unavailable"));
      return request(url, options);
    };
    const store = createIdpStore({ ui: { selectedPlayerId: "p1", actionMode: "review" },
      playerDetail: { profile: { playerId: "p1" }, focuses: [{ id: mainId, rowVersion: 1 }] } });
    const actions = createIdpActions({ store, api: {
      completeReview: async (review) => (await api.completeReview(review, actor)).payload,
      loadDashboard: async () => ({}), loadPlayer: async () => { throw new Error("Offline"); },
    } });
    const form = new FormData();
    form.set("focusId", mainId);
    form.set("decision", "continue");
    form.set("nextAction", "Change direction");
    await actions.completeReview(form);
    const { ui } = store.getState();
    expect(ui.actionMode).toBe("");
    expect(ui.error).toMatch(/Review saved.*focus status and date.*next action.*milestone.*Reload/);
    expect(mock.tables.idp_reviews).toHaveLength(1);
    expect(mock.writes.some((write) => write.table === "idp_next_actions")).toBe(false);
  } finally { mock.restore(); }
});

test("Coach Assist and review count only new observations linked to the selected focus", () => {
  const playerDetail = {
    profile: { playerId: "p1", nextReviewOn: "2001-01-01" },
    focuses: [{ id: secondId, status: "Reviewed", title: "Scanning" }],
    reviews: [
      { focusId: mainId, createdAt: "2026-12-15T18:00Z" },
      { focusId: secondId, createdAt: "2026-12-14T14:00Z" },
      { focusId: secondId, createdAt: "2026-12-14T15:00Z" },
    ],
    evidence: [
      { focusId: secondId, createdAt: "2026-12-14T14:30Z" },
      { focusId: mainId, createdAt: "2026-12-14T17:00Z" },
      { focusId: secondId, createdAt: "2026-12-14T17:00Z", status: "archived" },
      { focusId: secondId, createdAt: "2026-12-14T17:00Z", playerId: "other" },
      { focusId: secondId, createdAt: "2026-12-14T17:00Z", note: "After the review" },
    ],
  };
  expect(reviewContext(playerDetail, secondId).observations.map((row) => row.note)).toEqual(["After the review"]);
  const render = () => renderIdpWorkspace({ ui: { selectedPlayerId: "p1" }, playerDetail }, { canEdit: true });
  expect(render()).toContain("1 observation since review");
  playerDetail.evidence.pop();
  expect(render()).toContain("No new observations");
  playerDetail.focuses[0].reviewDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  expect(render()).toContain('<strong id="idp-coach-assist-label">Add observation</strong>');
  playerDetail.clipBank = [{ status: "New" }];
  playerDetail.focuses[0].reviewDate = "2001-01-01";
  expect(render()).toContain('<strong id="idp-coach-assist-label">Complete review</strong>');
});

test("staff check-ins respect newer staff measurements without counting player attempts or unrelated records", async () => {
  const mock = installDatabaseMock();
  try {
    const goal = { ...mock.tables.idp_profiles[0], id: randomUUID(), current_value: 8, player_tracks_attempts: true };
    mock.tables.idp_development_goals.push(goal);
    const newer = { ...goal, goal_id: goal.id, checkin_on: "2026-12-15", entry_source: "staff", value: 8 };
    mock.tables.idp_goal_checkins = [newer, ...[
      { value: null }, { entry_source: "player_attempts" }, { deleted_at: "2026-12-16" }, { team_id: "other" },
      { player_id: "p2" }, { goal_id: randomUUID() }, { organization_id: "another" },
    ].map((row) => ({ ...newer, ...row }))];
    const earlier = { playerId: "p1", goalId: goal.id, checkinId: randomUUID(), rowVersion: 1, checkinOn: "2026-12-10", value: 0 };
    expect((await api.addGoalCheckin(earlier, actor)).payload).toMatchObject({ backdated: true, refreshShare: false });
    expect(await api.addGoalCheckin(earlier, actor)).toMatchObject({ ok: false, status: 409 });
    expect(mock.tables.idp_goal_checkins.filter((row) => row.id === earlier.checkinId)).toHaveLength(1);
    expect(goal).toMatchObject({ row_version: 1, current_value: 8 });
    newer.checkin_on = earlier.checkinOn;
    for (const value of [null, "8.00"]) {
      const result = await api.addGoalCheckin({ ...earlier, checkinId: randomUUID(), value }, actor);
      expect(result.payload.refreshShare).toBe(false);
    }
    expect(mock.writes.some((write) => write.method === "PATCH")).toBe(false);
    const result = await api.addGoalCheckin({ ...earlier, checkinId: randomUUID() }, actor);
    expect(result.payload).toMatchObject({ refreshShare: true, warning: "", backdated: false });
    expect(goal).toMatchObject({ row_version: 2, current_value: 0 });
    expect(mock.writes.find((write) => write.method === "PATCH").params.get("row_version")).toBe("eq.1");
    expect(await api.addGoalCheckin({ ...earlier, checkinId: randomUUID() }, actor)).toMatchObject({ ok: false, status: 409 });
  } finally { mock.restore(); }
});

test("staff check-in saved before a concurrent goal edit is reported once without prompting another write", async () => {
  const mock = installDatabaseMock();
  try {
    const goal = { ...mock.tables.idp_profiles[0], current_value: 2 };
    mock.tables.idp_development_goals.push(goal);
    const request = globalThis.fetch;
    globalThis.fetch = (url, options) => {
      if (options.method === "PATCH") goal.row_version += 1;
      return request(url, options);
    };
    const store = createIdpStore({ ui: { selectedPlayerId: "p1", actionMode: "goal-checkin" },
      playerDetail: { profile: { playerId: "p1" }, goals: [{ id: goal.id, rowVersion: 1 }] } });
    const actions = createIdpActions({ store, api: {
      addGoalCheckin: async (payload) => (await api.addGoalCheckin(payload, actor)).payload,
      loadDashboard: async () => ({}), loadPlayer: async () => { throw new Error("Offline"); },
    } });
    await actions.addGoalCheckin(new Map([["goalId", goal.id], ["value", "9"]]));
    expect(goal.current_value).toBe(2);
    expect(mock.tables.idp_goal_checkins).toHaveLength(1);
    expect(store.getState().ui).toMatchObject({ actionMode: "", error: expect.stringMatching(/Check-in saved.*current value.*Reload/) });
  } finally { mock.restore(); }
});

test("goals persist the chosen focus, allow explicit unlink and preserve unchanged archived links", async () => {
  const mock = installDatabaseMock();
  try {
    const created = await api.createDevelopmentGoal({ playerId: "p1", title: "Scan twice", focusId: secondId }, actor);
    expect(created.ok).toBe(true);
    const goal = created.payload.goal;
    expect(goal.focus_id).toBe(secondId);
    mock.tables.idp_focuses.find((focus) => focus.id === secondId).deleted_at = "2026-09-23";
    expect((await api.updateDevelopmentGoal({ id: goal.id, playerId: "p1", rowVersion: 1, focusId: secondId, title: "Scan three times" }, actor)).ok).toBe(true);
    expect((await api.updateDevelopmentGoal({ id: goal.id, playerId: "p1", rowVersion: 2, focusId: "" }, actor)).ok).toBe(true);
    expect(mock.tables.idp_development_goals[0].focus_id).toBeNull();
    expect(mock.tables.idp_development_goals).toHaveLength(1);
  } finally { mock.restore(); }
});

test("weekly player attempts require an eligible coach, a linked active focus and a weekly count", async () => {
  const mock = installDatabaseMock();
  try {
    const coach = { ...actor, id: randomUUID(), role: "coach", status: "active" };
    const team = { id: randomUUID(), organization_id: randomUUID(), status: "active",
      "metadata->>legacyTeamId": "team-north-carolina-courage", "platform_organizations.status": "active",
      "platform_organizations.metadata->>legacyOrganization": "football-science-live" };
    mock.tables.platform_teams = [team];
    const membership = { user_id: coach.id, team_id: team.id, organization_id: team.organization_id,
      status: "active", role: "coach", scope: "team" };
    mock.tables.platform_memberships = [membership];
    mock.tables.idp_focuses[1].status = "Completed";
    const fields = { playerId: "p1", focusId: mainId, title: "Try ten runs", goalRole: "primary",
      metricType: "count", cadence: "weekly", targetValue: "10", playerTracksAttempts: true };
    for (const denied of [{ role: "analyst" }, { playerOnly: true }, { teamId: "other" }, { status: "paused" }]) {
      expect(await api.createDevelopmentGoal(fields, { ...coach, ...denied })).toMatchObject({ ok: false, status: 403 });
    }
    membership.role = "analyst";
    expect(await api.createDevelopmentGoal(fields, coach)).toMatchObject({ ok: false, status: 403 });
    membership.role = "coach";
    team["metadata->>legacyTeamId"] = "other";
    expect(await api.createDevelopmentGoal(fields, coach)).toMatchObject({ ok: false, status: 403 });
    team["metadata->>legacyTeamId"] = "team-north-carolina-courage";
    for (const invalid of [{ playerTracksAttempts: "true" }, { player_tracks_attempts: true }, { focusId: "" },
      { focusId: secondId }, { status: "paused" }, { metricType: "rating" }, { cadence: "monthly" },
      { goalRole: "leadership" }, { category: "Leadership" }, { targetValue: 0 }, { targetValue: 2.001 },
      { targetValue: true }, { targetValue: 10000 }]) {
      expect(await api.createDevelopmentGoal({ ...fields, ...invalid }, coach)).toMatchObject({ ok: false, status: 400 });
    }
    expect(await api.createDevelopmentGoal({ ...fields, focusId: foreignId }, coach)).toMatchObject({ ok: false, status: 404 });
    expect(mock.writes).toHaveLength(0);
    const created = await api.createDevelopmentGoal(fields, coach);
    expect(created.payload.goal).toMatchObject({ player_tracks_attempts: true, target_value: 10 });
    const update = { playerId: "p1", id: created.payload.goal.id, rowVersion: 1 };
    for (const invalid of [{ focusId: "" }, { targetValue: 1.5 }, { metricType: "percentage" }]) {
      expect(await api.updateDevelopmentGoal({ ...update, ...invalid }, coach)).toMatchObject({ ok: false, status: 400 });
    }
    const paused = await api.updateDevelopmentGoal({ ...update, status: "paused" }, coach);
    expect(paused.payload.goal.player_tracks_attempts).toBe(true);
    expect(mock.writes.find((write) => write.method === "PATCH").body).not.toHaveProperty("player_tracks_attempts");
    const disable = { ...update, playerTracksAttempts: false, rowVersion: 2 };
    expect(await api.updateDevelopmentGoal(disable, { ...coach, role: "analyst" })).toMatchObject({ ok: false, status: 403 });
    expect((await api.updateDevelopmentGoal(disable, coach)).payload.goal.player_tracks_attempts).toBe(false);
    expect(await api.updateDevelopmentGoal(disable, coach)).toMatchObject({ ok: false, status: 409 });
    const enabled = await api.updateDevelopmentGoal({ ...update, rowVersion: 3, status: "active", playerTracksAttempts: true }, coach);
    expect(enabled.payload.goal.player_tracks_attempts).toBe(true);
    expect(mock.writes.every(({ table }) => ["idp_development_goals", "idp_audit_events"].includes(table))).toBe(true);
  } finally { mock.restore(); }
});

test("editing a secondary focus leaves the main focus untouched and rejects stale writes", async () => {
  const mock = installDatabaseMock();
  try {
    expect((await api.updateFocus({ id: secondId, playerId: "p1", rowVersion: 1, title: "Better scanning", focusLevel: "secondary" }, actor)).ok).toBe(true);
    expect(mock.tables.idp_focuses[0].title).toBe("Crossing");
    expect(await api.updateFocus({ id: secondId, playerId: "p1", rowVersion: 1, title: "Overwrite" }, actor)).toMatchObject({ ok: false, status: 409 });
    expect(await api.updateFocus({ id: foreignId, playerId: "p1", rowVersion: 1, title: "Wrong" }, actor)).toMatchObject({ ok: false, status: 404 });
  } finally { mock.restore(); }
});

const gameModelSelection = {
  gameModelActionId: "build-up-6-find-the-free-third-player",
  gameModelPositionId: "CMF-6",
};

const gameModelSnapshot = {
  actionId: gameModelSelection.gameModelActionId,
  positionId: gameModelSelection.gameModelPositionId,
  positionLabel: "CMF – 6",
  phase: "In Possession",
  subPhase: "Build Up",
  title: "Find the free third player",
  when: "You receive with pressure close to you.",
  detail: "Adapt your first touch or first-time pass to the situation — FT3.",
};

test("creating a focus saves the canonical Game Model action alongside the coach's text", async () => {
  const mock = installDatabaseMock();
  try {
    const result = await api.createFocus({
      playerId: "p1",
      title: "Receive under pressure",
      description: "Keep the existing coaching vocabulary.",
      focusLevel: "personal",
      category: "Technical",
      ...gameModelSelection,
    }, actor);
    expect(result.ok).toBe(true);
    expect(result.payload.focus).toMatchObject({
      player_id: "p1",
      title: "Receive under pressure",
      description: "Keep the existing coaching vocabulary.",
      focus_level: "personal",
      category: "Technical",
      metadata: { game_model_action: gameModelSnapshot },
    });
    expect(mock.tables.idp_focuses).toHaveLength(4);
  } finally { mock.restore(); }
});

test("linking an existing focus only adds Game Model metadata and keeps the original history", async () => {
  const mock = installDatabaseMock();
  try {
    const focus = mock.tables.idp_focuses.find((item) => item.id === secondId);
    Object.assign(focus, {
      description: "Coach note with  original spacing.\nSecond line.",
      category: "Technical",
      status: "Reviewed",
      evidence_status: "Has Evidence",
      owner_id: "coach-2",
      review_date: "2026-12-08",
      linked_phase: "Legacy phase",
      linked_sub_phase: "Legacy sub-phase",
      mini_game_principle_id: "legacy-principle",
      metadata: { imported: { source: "staff" } },
    });
    mock.tables.idp_focuses.push({
      ...focus, id: randomUUID(), focus_level: "personal", title: "Personal focus",
    });
    const related = {
      idp_development_goals: [{ id: randomUUID(), focus_id: secondId, title: "Linked goal" }],
      idp_development_interventions: [{ id: randomUUID(), focus_id: secondId, board_state: { drawing: "Keep" } }],
      idp_evidence: [{ id: randomUUID(), focus_id: secondId, note: "Keep this observation." }],
      idp_reviews: [{ id: randomUUID(), focus_id: secondId, status: "complete" }],
      idp_clip_bank_items: [{ id: randomUUID(), linked_focus_id: secondId, clip_id: "clip-1" }],
    };
    Object.assign(mock.tables, related);
    const before = structuredClone(focus);
    const relatedBefore = structuredClone(related);
    const otherFocuses = structuredClone(mock.tables.idp_focuses.filter((item) => item.id !== secondId));

    const linked = await api.updateFocus({ id: secondId, playerId: "p1", rowVersion: 1, ...gameModelSelection }, actor);
    expect(linked.ok).toBe(true);
    expect(linked.payload.focus).toMatchObject({
      ...before,
      row_version: 2,
      metadata: { ...before.metadata, game_model_action: gameModelSnapshot },
    });
    expect(Object.fromEntries(Object.keys(related).map((table) => [table, mock.tables[table]]))).toEqual(relatedBefore);
    expect(mock.tables.idp_focuses.filter((item) => item.id !== secondId)).toEqual(otherFocuses);
    expect(mock.writes.map(({ table, method }) => [table, method])).toEqual([
      ["idp_focuses", "PATCH"],
      ["idp_audit_events", "POST"],
    ]);
    const [write] = mock.writes;
    expect(write.params.get("id")).toBe(`eq.${secondId}`);
    expect(write.params.get("row_version")).toBe("eq.1");
    expect(write.params.get("player_id")).toBe("eq.p1");
    expect(write.body).toEqual({
      updated_by: actor.id,
      metadata: { ...before.metadata, game_model_action: gameModelSnapshot },
    });

    const edited = await api.updateFocus({ id: secondId, playerId: "p1", rowVersion: 2, title: "Coach's edited focus title" }, actor);
    expect(edited.ok).toBe(true);
    expect(edited.payload.focus.metadata).toEqual(linked.payload.focus.metadata);

    const unlinked = await api.updateFocus({
      id: secondId, playerId: "p1", rowVersion: 3, gameModelActionId: "", gameModelPositionId: "",
    }, actor);
    expect(unlinked.ok).toBe(true);
    expect(unlinked.payload.focus).toMatchObject({
      ...before, title: "Coach's edited focus title", row_version: 4, metadata: before.metadata,
    });
    expect(unlinked.payload.focus.metadata).toEqual(before.metadata);
  } finally { mock.restore(); }
});

test("invalid Game Model pairs and stale or foreign focus links do not write", async () => {
  const mock = installDatabaseMock();
  try {
    const edit = { id: secondId, playerId: "p1", rowVersion: 1 };
    for (const invalidSelection of [
      { ...gameModelSelection, gameModelPositionId: "CB" },
      { ...gameModelSelection, gameModelActionId: "unknown-action" },
      { gameModelActionId: gameModelSelection.gameModelActionId },
    ]) {
      expect(await api.updateFocus({ ...edit, ...invalidSelection }, actor)).toMatchObject({ ok: false, status: 400 });
    }
    expect(await api.createFocus({
      playerId: "p1", title: "Invalid action", ...gameModelSelection, gameModelPositionId: "CB",
    }, actor)).toMatchObject({ ok: false, status: 400 });
    expect(await api.updateFocus({ ...edit, ...gameModelSelection, rowVersion: 2 }, actor)).toMatchObject({ ok: false, status: 409 });
    expect(await api.updateFocus({ ...edit, ...gameModelSelection, id: foreignId }, actor)).toMatchObject({ ok: false, status: 404 });
    expect(mock.writes).toHaveLength(0);
  } finally { mock.restore(); }
});

test("goal actions do not substitute the main focus when No focus was explicitly selected", async () => {
  const store = createIdpStore({ ui: { selectedPlayerId: "p1" }, playerDetail: { profile: { playerId: "p1" }, focuses: [{ id: mainId, title: "Crossing" }] } });
  const sent = [];
  const actions = createIdpActions({ store, api: {
    createGoal: async (payload) => sent.push(payload), loadDashboard: async () => ({ players: [] }), loadPlayer: async () => ({ profile: { playerId: "p1" }, focuses: [] }),
  } });
  for (const focusId of [secondId, ""]) {
    const form = new FormData(); form.set("title", "Goal"); form.set("focusId", focusId);
    await actions.saveGoal(form);
  }
  expect(sent.map((payload) => payload.focusId)).toEqual([secondId, ""]);
});
