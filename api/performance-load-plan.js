const { guardStaffWorkspace } = require("./_lib/staff-workspace-guard.js");
const { buildSupabaseKeyHeaders, getCurrentActor, parseJsonBody, readConfig, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { enforceApiPermission, guardApiRequest } = require("./_lib/platform-security.js");
const { resolvePlatformActorScope } = require("./_lib/platform-identity.js");
const { handleHomeTestTraining } = require("./_lib/home-test-training.js");
const { handleDevices } = require("./_lib/performance-gps-devices.js");
const { handleSourceRegister } = require("./_lib/performance-source-register.js");
const { handleGpsTestReport } = require("./_lib/performance-gps-test-report.js");
const { handleStaffLift } = require("./_lib/performance-lift.cjs");
const { readGpsHistory, readPublishedGpsWeek, readWeekGpsActuals } = require("./_lib/performance-gps-actuals.js");
const {
  gpsRangeBounds, readPublishedGpsSnapshots, summarizeGpsRange, parsePlayerGpsBaselineQuery, limitPlayerGpsBaselineQuery,
  summarizePlayerGpsBaseline,
} = require("./_lib/performance-gps-range.js");
const {
  resolvePerformanceTeam, readPerformanceActivities, readPerformanceRoster, readPerformanceSources,
  readArchivedPerformancePlayer, readArchivedPerformanceSources,
} = require("./_lib/performance-load-sources.js");
const { matchesPerformancePlayerHistoryTeam, parsePerformancePlayerHistoryQuery, readPerformancePlayerHistory } = require("./_lib/performance-player-history.js");

const { callCheckinRpc, handleStaffCheckins } = require("./_lib/performance-checkins.js");
const { canViewWellnessTest, readWellnessTest } = require("./_lib/performance-wellness-test.cjs");
const { isUuid } = require("./_lib/leaderboard-contract.js");
const { projectWellnessBodyHistory, projectWellnessBodyHeatmap } = require("./_lib/wellness-body-report.cjs");

const { readMedicalWellnessPolicy } = require("./_lib/medical-wellness-policy.cjs");
const { evaluateWellnessReviewRules } = require("./_lib/wellness-body-review-rules.cjs");
const { readMedicalWellnessActivityContext } = require("./_lib/medical-wellness-activity-context.cjs");

const route = "/api/performance-load-plan";
const { sessionBrief } = require("./_lib/performance-session-brief.js");
const metrics = ["distance", "hsr", "sprint"];
const unavailable = "Saved load plans are temporarily unavailable. Try again.";
const medicalReportUnavailable = "Wellness reports are temporarily unavailable.";
const playerHistoryUnavailable = "Player App submissions are temporarily unavailable.";
const archivedViews = new Map([
  ["archived-week", "week"],
  ["archived-checkins", "checkins"],
  ["archived-gps-player-baseline", "baseline"],
  ["archived-gps-range", "range"],
  ["archived-player-history", "history"],
]);

function readArchiveDateScope(archivedView, params) {
  const playerId = params.get("player");
  const isRange = archivedView === "range";
  const isWeek = archivedView === "week" || archivedView === "checkins";
  const hasDates = isRange || (isWeek && (params.has("from") || params.has("through")));
  const keys = ["view", "player", ...(isRange ? [] : ["week"]), ...(hasDates ? ["from", "through"] : [])];
  if (params.size !== keys.length || !keys.every((key) => params.getAll(key).length === 1) ||
      !playerId || playerId.length > 193 || playerId !== playerId.trim() || /[\u0000-\u001f\u007f]/.test(playerId)) return null;
  const dates = hasDates ? gpsRangeBounds(params.get("from"), params.get("through"),
    { maximumDays: isRange ? 366 : Infinity }) : null;
  return hasDates && !dates ? null : { playerId, dates };
}

async function readMedicalWellness(req, res, { actor, params, readScope, resolveTeam, readBodyReports, readBodyPolicy, readActivities, heatmap }) {
  const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return fail(405, "Method not allowed.");
  }
  const teamId = params.get("teamId");
  const playerId = params.get("player");
  if (params.size !== (heatmap ? 2 : 3) || !isUuid(teamId) || teamId !== teamId.trim().toLowerCase() ||
      (!heatmap && (!playerId || playerId.length > 193 || playerId !== playerId.trim() || /[\u0000-\u001f\u007f]/.test(playerId)))) {
    return fail(400, heatmap ? "Choose one verified team." : "Choose one verified team and Squad player.");
  }
  const forbidden = "Active Medical team membership is required.";
  try {
    const platform = await readScope(actor);
    if (!platform.ok) return platform.status >= 500 ? fail(503, medicalReportUnavailable) : fail(403, forbidden);
    const memberships = (platform.scope?.memberships ?? []).filter(({ role }) => role === "medical");
    const teams = (platform.scope?.teams ?? []).filter(({ id }) => id === teamId);
    if (!memberships.length || teams.length !== 1) return fail(403, forbidden);
    const scope = await resolveTeam({ ...platform, scope: { ...platform.scope, memberships, teams } }, "read");
    if (!scope || scope.teamId !== teamId || scope.actor.role !== "medical") return fail(403, forbidden);
    if (!enforceApiPermission(req, res, { route, actor: scope.actor, requireAuth: true }).ok) return;
    const fields = { p_actor_id: scope.actor.id, p_team_id: scope.teamId, p_organization_id: scope.organizationId };
    if (heatmap) {
      const aggregation = projectWellnessBodyHeatmap(await readBodyReports("read_performance_medical_wellness_body_heatmap", fields));
      return sendJson(res, 200, { ok: true, ...aggregation });
    }
    const playerFields = { ...fields, p_player_id: playerId };
    const reports = projectWellnessBodyHistory(await readBodyReports("read_performance_medical_wellness_body_reports", playerFields));
    const [policy, activityContext] = await Promise.all([
      readBodyPolicy(scope).catch(() => null),
      readMedicalWellnessActivityContext(playerFields, reports, { rpc: readBodyReports, readActivities }).catch(() => []),
    ]);
    const reviewAlerts = policy ? evaluateWellnessReviewRules(reports, policy.alerts) : [];
    return sendJson(res, 200, { ok: true, reports, ...(reviewAlerts.length ? { reviewAlerts } : {}), activityContext });
  } catch (error) {
    return error?.code === "42501" ? fail(403, forbidden) : fail(503, medicalReportUnavailable);
  }
}

function weekEnd(week) {
  if (typeof week !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return "";
  const date = new Date(`${week}T00:00:00Z`);
  if (date.getUTCDay() !== 1 || date.toISOString().slice(0, 10) !== week) return "";
  date.setUTCDate(date.getUTCDate() + 7);
  return date.toISOString().slice(0, 10);
}

function validRecordKey(kind, subjectKey, activityId, sources, weekKey) {
  if (kind === "week-goal") return subjectKey === weekKey && activityId === "";
  if (!sources.subjectKeys.has(subjectKey)) return false;
  if (kind === "baseline") return activityId === "";
  return kind === "plan" && subjectKey.startsWith("player:") && sources.activityIds.has(activityId);
}

function validateRecords(records, sources, weekKey) {
  if (!Array.isArray(records) || !records.length || records.length > 500) return false;
  const seen = new Set();
  return records.every((record) => {
    if (!record || typeof record !== "object") return false;
    const { kind, subjectKey, activityId, revision, targets } = record;
    const key = JSON.stringify([kind, subjectKey, activityId]);
    if (!validRecordKey(kind, subjectKey, activityId, sources, weekKey) ||
        seen.has(key) || !Number.isInteger(revision) || revision < 0 || revision >= 2147483647) return false;
    seen.add(key);
    if (kind === "week-goal" && record.basis !== "per-player") return false;
    const max = 1000000;
    return targets && typeof targets === "object" && !Array.isArray(targets) &&
      Object.entries(targets).every(([metric, value]) =>
        metrics.includes(metric) && Number.isInteger(value) && value >= 0 && value <= max
      );
  });
}

async function callPerformanceRpc(operation, scope, fields) {
  const config = readConfig();
  if (!config?.url || !config.serviceRoleKey) throw new Error(unavailable);
  const response = await fetch(`${config.url}/rest/v1/rpc/${operation}_performance_load_records`, {
    method: "POST",
    headers: buildSupabaseKeyHeaders(config.serviceRoleKey, { contentType: "application/json" }),
    body: JSON.stringify({
      p_actor_id: scope.actor.id,
      p_organization_id: scope.organizationId,
      p_team_id: scope.teamId,
      ...fields,
    }),
    signal: AbortSignal.timeout(8000),
  });
  const data = await response.text();
  return { ok: response.ok, data: data ? JSON.parse(data) : null };
}

function rpcRecord({ kind, subjectKey, activityId, revision, targets }) {
  return {
    kind, subject_key: subjectKey, activity_id: activityId, base_revision: revision,
    distance_m: targets.distance, hsr_m: targets.hsr, sprint_m: targets.sprint,
  };
}

function createPerformanceLoadPlanHandler({
  readActor = getCurrentActor, readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam,
  readSources = readPerformanceSources, rpc = callPerformanceRpc, readActuals, readGpsSnapshots = readPublishedGpsSnapshots,
  registerRpc = callCheckinRpc, gpsTestRpc = callCheckinRpc, homeTestStore, wellnessTestRpc, wellnessTestRows,
  liftRpc, liftToday, liftMedia,
  checkins = handleStaffCheckins, readBodyReports = callCheckinRpc, readBodyPolicy = readMedicalWellnessPolicy,
  readMedicalActivities = readPerformanceActivities,
  readHistoryRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
  readHistory = readPerformancePlayerHistory,
  readArchivedPlayer = readArchivedPerformancePlayer,
  readArchivedSources = readArchivedPerformanceSources, briefRpc, readAccess,
} = {}) {
  return async function performanceLoadPlan(req, res) {
    sendCorsHeaders(res);
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method === "OPTIONS") return res.end();
    const reply = (status, payload) => sendJson(res, status, payload);
    const fail = (status, reason) => reply(status, { ok: false, reason });

    try {
      const params = new URL(req.url, "http://localhost").searchParams;
      const view = params.get("view");
      const wellnessTest = params.getAll("view").includes("wellness-test");
      const actor = await readActor(req.headers?.authorization || req.headers?.Authorization, { fresh: wellnessTest });
      // A coach may confirm only their own reading of a specific published revision.
      // This dedicated branch can never fall through to a plan or check-in mutation.
      const receipt = view === "coach-receipt";
      const options = { route, actor, requireAuth: true, ...(receipt ? { action:"read" } : {}) };
      if (!guardApiRequest(req, res, { ...options, enforcePermission: false }).ok) return;
      if (wellnessTest && req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return fail(405, "Method not allowed.");
      }
      if (wellnessTest && (params.size !== 2 || !params.has("week"))) return fail(400, "Choose only a test week.");
      if (receipt && req.method !== "POST") return fail(405, "Method not allowed.");
      // Shared URL, different Staff workspaces. A receipt is a read action.
      const workspace = view === "lift" ? "lift"
        : ["wellness-body-reports", "wellness-body-heatmap"].includes(view) ? "medical-team"
        : receipt || view === "coach-brief" ? "session-planner" : "performance-room";
      const access = await guardStaffWorkspace(req, res, actor, workspace, { readAccess, write: !receipt && req.method !== "GET" });
      if (!access) return;
      if (view === "home-test-training") {
        return handleHomeTestTraining(req, res, { actor, params, readScope, resolveTeam, rpc: gpsTestRpc, store: homeTestStore });
      }
      if (view === "gps-test-report") {
        return handleGpsTestReport(req, res, { actor, params, readScope, resolveTeam, rpc: gpsTestRpc });
      }
      if (view === "lift") {
        return handleStaffLift(req, res, { actor, params, readScope, resolveTeam,
          readRoster: readHistoryRoster, rpc: liftRpc, today: liftToday, store: liftMedia });
      }
      if (view === "wellness-body-reports" || view === "wellness-body-heatmap") {
        return readMedicalWellness(req, res, { actor, params, readScope, resolveTeam, readBodyReports, readBodyPolicy,
          readActivities: readMedicalActivities,
          heatmap: view === "wellness-body-heatmap" });
      }
      const archivedView = archivedViews.get(view);
      const playerHistory = view === "player-history" || archivedView === "history";
      const playerGpsBaseline = view === "gps-player-baseline" || archivedView === "baseline";
      if ((playerHistory || playerGpsBaseline || archivedView) && req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return fail(405, "Method not allowed.");
      }
      const historyQuery = playerHistory ? parsePerformancePlayerHistoryQuery(params) : null;
      if (playerHistory && !historyQuery) return fail(400, "Choose one Squad player and a valid history page.");
      const baselineQuery = playerGpsBaseline ? parsePlayerGpsBaselineQuery(params) : null;
      if (playerGpsBaseline && !baselineQuery) return fail(400, "Choose one Squad player and the Monday of the plan week.");
      const archiveScope = archivedView && !playerHistory ? readArchiveDateScope(archivedView, params) : null;
      if (archivedView && !playerHistory && !archiveScope) return fail(400, "Choose one archived Squad player and a valid period.");
      const archivePlayerId = historyQuery?.playerId ?? archiveScope?.playerId;
      const write = req.method === "POST";
      const body = write ? await parseJsonBody(req, { maxBytes: 384 * 1024 }) : null;
      const week = write ? body?.week : params.get("week");
      const end = weekEnd(week);
      const archivedGpsRange = archivedView === "range";
      const gpsRange = !write && (view === "gps-range" || archivedGpsRange);
      const bounds = archivedGpsRange ? archiveScope.dates
        : gpsRange ? gpsRangeBounds(params.get("from"), params.get("through")) : null;
      if (!playerHistory && (gpsRange ? !bounds : !end)) return fail(400, gpsRange ? "Choose a GPS range of up to 366 days." : "Choose the Monday of the plan week.");

      const platform = await readScope(actor);
      if (!platform.ok) return fail(platform.status >= 500 ? 503 : 403, platform.status >= 500 ? unavailable : "Active team membership required.");
      const checkinsView = view === "checkins" || archivedView === "checkins";
      const individualCheckins = checkinsView || wellnessTest || view === "target-history" || playerHistory || view === "source-register" || view === "gps-devices";
      const scope = await resolveTeam(platform, (write && !receipt) || individualCheckins ? "write" : "read");
      if (!scope || (wellnessTest && scope.actor?.id !== actor.id)) return fail(403, "Performance planning is unavailable for this team.");
      if (!enforceApiPermission(req, res, { ...options, actor: scope.actor }).ok) return;
      if (receipt || view === "coach-brief") {
        if (!write && req.method !== "GET") return fail(405, "Method not allowed.");
        const sources = await readSources(week, end);
        return await sessionBrief({ scope, sources, params, write, body, reply, fail, rpc: briefRpc });
      }
      if (individualCheckins && (!scope.canEdit || !access.canEdit)) return fail(403, "Individual check-ins require Performance staff access.");
      if (wellnessTest) {
        return await readWellnessTest({ actor, scope, week, end, readRoster: readHistoryRoster,
          readRows: wellnessTestRows, rpc: wellnessTestRpc, reply, fail });
      }
      if (view === "source-register" || view === "gps-devices") {
        if (!write && req.method !== "GET") return fail(405, "Method not allowed.");
        const handle = view === "gps-devices" ? handleDevices : handleSourceRegister;
        return await handle({ params, scope, week, end, write, body, readSources, registerRpc, reply, fail });
      }
      if (playerHistory && !matchesPerformancePlayerHistoryTeam(platform, scope)) {
        return fail(403, "Player App submissions are unavailable for this team.");
      }
      const archivedPlayer = archivedView ? await readArchivedPlayer(archivePlayerId) : null;
      if (archivedView && !archivedPlayer) return fail(404, "This archived Squad player is unavailable.");

      if (playerHistory) {
        try {
          if (!archivedPlayer) {
            const players = await readHistoryRoster();
            if (!players.some(({ id }) => id === historyQuery.playerId)) return fail(404, "This Squad player is unavailable.");
          }
          return reply(200, await readHistory(scope, historyQuery));
        } catch {
          return fail(503, playerHistoryUnavailable);
        }
      }

      if (baselineQuery) {
        const query = archivedPlayer ? limitPlayerGpsBaselineQuery(baselineQuery, archivedPlayer.through) : baselineQuery;
        if (!query) return fail(400, "Choose a valid historical GPS range.");
        const { playerId, bounds } = query;
        const sources = archivedPlayer
          ? await readArchivedSources(bounds.from, bounds.end, archivedPlayer)
          : await readSources(bounds.from, bounds.end);
        if (!sources.squadPlayerIds.has(playerId)) return fail(404, "This Squad player is unavailable.");
        const snapshots = await readGpsSnapshots(scope, bounds);
        return reply(200, { ok: true, week: baselineQuery.week, playerId,
          gpsBaseline: summarizePlayerGpsBaseline(snapshots, sources.activities, query) });
      }

      if (bounds) {
        const effectiveBounds = archivedPlayer && archivedPlayer.through < bounds.through
          ? gpsRangeBounds(bounds.from, archivedPlayer.through) : bounds;
        if (!effectiveBounds) return fail(400, "Choose a range on or before the archive date.");
        const [snapshots, sources] = await Promise.all([
          readGpsSnapshots(scope, effectiveBounds),
          archivedPlayer ? readArchivedSources(effectiveBounds.from, effectiveBounds.end, archivedPlayer)
            : readSources(bounds.from, bounds.end),
        ]);
        return reply(200, {
          ok: true, from: bounds.from, through: effectiveBounds.through,
          ...(archivedPlayer ? { playerId: archivePlayerId } : {}),
          gpsRange: summarizeGpsRange(snapshots, sources),
        });
      }

      if (!write && params.get("view") === "gps-history") {
        const history = await readGpsHistory(readActuals, scope, week, end);
        return reply(200, { ok: true, week, history });
      }

      const dates = archiveScope?.dates;
      const firstDay = dates && dates.from > week ? dates.from : week;
      const endDay = dates && dates.end < end ? dates.end : end;
      if (archivedPlayer && (firstDay > archivedPlayer.through || firstDay >= endDay)) {
        return fail(400, "Choose a week that overlaps the historical period.");
      }
      const sources = archivedPlayer ? await readArchivedSources(firstDay, endDay, archivedPlayer) : await readSources(week, end);
      if (view === "target-history") {
        const player = params.get("player");
        const activity = params.get("activity");
        if (req.method !== "GET" || params.size !== 4 || !sources.subjectKeys.has("player:"+player) ||
          !sources.activityIds.has(activity)) return fail(400, "Select a current Squad player and activity.");
        const result = await rpc("revisions",scope,{p_subject:"player:"+player,p_activity:activity});
        if (!result.ok || !Array.isArray(result.data)) return fail(503,unavailable);
        return reply(200,{ok:true,week,player,activity,revisions:result.data});
      }
      if (checkinsView) {
        const result = await checkins({
          scope, week, sources, body, write, playerId: params.get("player"), ...(archivedPlayer ? { rpeOnly: true } : { includeWellnessSummary: true }),
        });
        if (req.method === "GET" && view === "checkins" && !params.has("player") && result.status === 200 &&
            result.payload?.ok && canViewWellnessTest(actor, scope)) {
          return reply(200, { ...result.payload, canViewWellnessTest: true });
        }
        return reply(result.status, result.payload);
      }
      const weekKey = `week:${week}`;
      // No squad-total goals existed at cutover. Keep old clients from treating
      // a per-player reference as a squad total or writing a multiplied target.
      const playerGoals = params.get("goalBasis") === "per-player";
      if (write && Array.isArray(body.records) && body.records.some(item => item?.kind === "week-goal") && !playerGoals) {
        return fail(409, "Reload Performance Room before saving per-player goals.");
      }
      if (write && !validateRecords(body.records, sources, weekKey)) {
        return fail(400, "Check the targets and make sure the player and activities are saved in Squad and Schedule.");
      }
      const reason = write ? body.reason : undefined;
      if (reason !== undefined && (!["match","minutes","role","periodization","individual"].includes(reason) ||
        body.records.some(record => record.kind !== "plan"))) return fail(400, "Choose one reason for the player targets.");
      const [result, gpsActuals] = write
        ? [await rpc(reason ? "save_explained" : "save", scope, {
          p_records: body.records.map(rpcRecord), ...(reason ? {p_reason:reason} : {}),
        })]
        : await Promise.all([
          rpc("read", scope, {
            p_subject_keys: archivedPlayer ? [...sources.subjectKeys] : [...sources.subjectKeys, weekKey],
            p_activity_ids: [...sources.activityIds],
          }),
          readWeekGpsActuals(readActuals, scope, week, sources),
        ]);
      if (!result.ok) {
        if (["40001", "23505"].includes(result.data?.code)) return fail(409, "The plan has changed. Reload saved values before editing again.");
        if (result.data?.code === "42501") return fail(403, "Your access to the plan has changed.");
        return fail(503, unavailable);
      }
      const records = write ? body.records.map(({ kind, subjectKey, activityId, revision, targets }) =>
        ({ kind, subjectKey, activityId, revision: revision + 1, targets })
      ) : result.data;
      if (!Array.isArray(records)) return fail(503, unavailable);
      const planningSources = write ? undefined : {
        playerIds: [...sources.subjectKeys].filter((key) => key.startsWith("player:")).map((key) => key.slice("player:".length)),
        activityIds: [...sources.activityIds],
      };
      const visibleRecords = archivedPlayer ? records.filter((record) =>
        record && ["baseline", "plan"].includes(record.kind)
        && validRecordKey(record.kind, record.subjectKey, record.activityId, sources, weekKey)
      ) : records.filter(record => record.kind !== "week-goal" || playerGoals)
        .map(record => record.kind === "week-goal" ? { ...record, basis: "per-player" } : record);
      return reply(200, { ok: true, week, ...(playerGoals && { goalBasis: "per-player" }), canEdit: !archivedPlayer && scope.canEdit && access.canEdit, records: visibleRecords, planningSources, gpsActuals });
    } catch (error) {
      if (error?.code === "BODY_TOO_LARGE") return fail(413, "The plan is too large.");
      return fail(503, unavailable);
    }
  };
}

module.exports = createPerformanceLoadPlanHandler({ readActuals: readPublishedGpsWeek });
module.exports.createPerformanceLoadPlanHandler = createPerformanceLoadPlanHandler;
