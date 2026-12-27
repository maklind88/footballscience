import { createTrainingRequest } from "./performance-home-training.mjs";

export function createLoadPlanApi(getAuthToken, fetchImpl = globalThis.fetch) {
  async function request(week, records, archive, reason) {
    const token = await getAuthToken();
    if (!token) throw new Error("Sign in to open saved load plans.");
    const write = records !== undefined;
    const params = new URLSearchParams({ week, ...(archive ? { view: "archived-week", player: archive.playerId } : {}) });
    if (archive?.range) {
      params.set("from", archive.range.from);
      params.set("through", archive.range.through);
    }
    const hasGoal = records?.some(record => record.kind === "week-goal");
    if (!archive) params.set("goalBasis", "per-player");
    const url = write ? "/api/performance-load-plan" + (hasGoal ? "?goalBasis=per-player" : "") : `/api/performance-load-plan?${params}`;
    const timeout = AbortSignal.timeout(12000);
    const response = await fetchImpl(url, {
      method: write ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(write ? { "Content-Type": "application/json" } : {}),
      },
      body: write ? JSON.stringify({ week, records, reason }) : undefined,
      cache: "no-store",
      signal: archive?.signal ? AbortSignal.any([archive.signal, timeout]) : timeout,
    });
    const data = await response.json().catch(() => null);
    const archivedIds = data?.planningSources?.playerIds;
    if (!response.ok || !data?.ok || data.week !== week || !Array.isArray(data.records)
      || (archive && (data.canEdit !== false || archivedIds?.length !== 1 || archivedIds[0] !== archive.playerId))) {
      const error = new Error(data?.reason ?? "Saved load plans are unavailable. Try again.");
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async function readGpsHistory(week, signal) {
    const token = await getAuthToken();
    if (!token) throw new Error("Sign in to open GPS history.");
    const response = await fetchImpl(`/api/performance-load-plan?view=gps-history&week=${encodeURIComponent(week)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok || data.week !== week || !Array.isArray(data.history?.rows)) {
      throw new Error("GPS history is unavailable. Try again.");
    }
    return data.history;
  }

  async function requestGpsRange(from, through, signal, playerId) {
    const token = await getAuthToken();
    if (!token) throw new Error("Sign in to open GPS monitoring.");
    const params = new URLSearchParams({ view: playerId ? "archived-gps-range" : "gps-range", from, through });
    if (playerId) params.set("player", playerId);
    const response = await fetchImpl(`/api/performance-load-plan?${params}`, {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    const data = await response.json().catch(() => null);
    const matchesPeriod = playerId ? data?.playerId === playerId && /^\d{4}-\d{2}-\d{2}$/.test(data.through)
      && data.through >= from && data.through <= through : data?.through === through;
    if (!response.ok || !data?.ok || data.from !== from || !matchesPeriod ||
        !["ready", "not-connected"].includes(data.gpsRange?.status)) throw new Error("GPS monitoring is unavailable.");
    return data.gpsRange;
  }

  async function readGpsPlayerBaseline(week, playerId, signal, { archived = false } = {}) {
    const token = await getAuthToken();
    if (!token) throw new Error("Sign in to open the GPS baseline.");
    const params = new URLSearchParams({ view: archived ? "archived-gps-player-baseline" : "gps-player-baseline", week, player: playerId });
    const response = await fetchImpl(`/api/performance-load-plan?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    const data = await response.json().catch(() => null);
    const baseline = data?.gpsBaseline;
    const date = /^\d{4}-\d{2}-\d{2}$/;
    if (!response.ok || data?.ok !== true || data.week !== week || data.playerId !== playerId ||
        !["ready", "not-connected"].includes(baseline?.status) ||
        !date.test(baseline.from) || !date.test(baseline.through) || baseline.from > baseline.through || baseline.through >= week ||
        !Number.isSafeInteger(baseline.minimumSessions) || baseline.minimumSessions < 1 ||
        !baseline.metrics || typeof baseline.metrics !== "object" || Array.isArray(baseline.metrics)) {
      throw new Error("GPS history could not be loaded.");
    }
    return baseline;
  }

  async function requestGpsTestReport(body, signal) {
    const token = await getAuthToken();
    if (!token) throw new Error("Sign in to open the GPS test report.");
    const response = await fetchImpl("/api/performance-load-plan?view=gps-test-report", {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    const data = await response.json().catch(() => null);
    const report = data?.report;
    const validReport = report === null || (typeof report?.date === "string" &&
      ["distance", "hsr", "maxSpeed"].every((key) => Number.isFinite(report[key])));
    if (!response.ok || !data?.ok || typeof data.eligible !== "boolean" || !validReport ||
        (!data.eligible && report !== null) || (body && data.eligible && !report)) {
      const error = new Error("The GPS test report is temporarily unavailable.");
      error.status = response.status;
      throw error;
    }
    return { eligible: data.eligible, report };
  }

  async function requestCheckins(week, playerId, body, signal, { archived = false, range } = {}) {
    const token = await getAuthToken();
    if (!token) throw new Error("Sign in to open player check-ins.");
    const params = new URLSearchParams({ view: archived ? "archived-checkins" : "checkins", week });
    if (playerId) params.set("player", playerId);
    if (archived && range) {
      params.set("from", range.from);
      params.set("through", range.through);
    }
    const response = await fetchImpl(`/api/performance-load-plan?${params}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify({ ...body, week }) : undefined,
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok || data.week !== week || (body ? (body.action === "open-rpe" ? !Array.isArray(data.opened) : typeof data.linked !== "boolean")
      : !["players", "activities", "wellness", "rpe", "linkedPlayerIds"].every((key) => Array.isArray(data[key])))) {
      throw new Error(data?.reason ?? "Player check-ins are temporarily unavailable.");
    }
    return data;
  }

  return {
    read: request, save: (week, records, reason) => request(week, records, undefined, reason), readGpsHistory, readGpsPlayerBaseline,
    readGpsRange: (from, through, signal) => requestGpsRange(from, through, signal),
    readArchivedGpsRange: (from, through, playerId, signal) => requestGpsRange(from, through, signal, playerId),
    readArchivedWeek: (week, playerId, signal, { range } = {}) => request(week, undefined, { playerId, signal, range }),
    readGpsTestReport: (signal) => requestGpsTestReport(null, signal),
    publishGpsTestReport: requestGpsTestReport,
    requestTestTraining: createTrainingRequest(getAuthToken, fetchImpl),
    readCheckins: (week, playerId, signal, options) => requestCheckins(week, playerId, null, signal, options),
    openRpe: (week, activityId, playerIds) => requestCheckins(week, "", { action: "open-rpe", activityId, playerIds }),
    manageAccount: (week, playerId, email) => requestCheckins(week, "", {
      action: email === null ? "unlink-account" : "link-account", playerId, email,
    }),
  };
}
