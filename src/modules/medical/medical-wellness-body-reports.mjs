import { projectMedicalReports, uuidPattern } from "./medical-wellness-body-report-model.mjs";
import { buildMedicalWellnessView } from "./medical-wellness-body-report-view.mjs";

const endpoint = "/api/performance-load-plan";
const timeout = 12000;

function getMedicalScope(value) {
  const { role, actorId, teamId, playerId } = value || {};
  if (role !== "medical" || typeof actorId !== "string" || !uuidPattern.test(actorId)
    || typeof teamId !== "string" || !uuidPattern.test(teamId)
    || typeof playerId !== "string" || !playerId.length || playerId.length > 193 || playerId !== playerId.trim()
    || /[\x00-\x1f\x7f]/.test(playerId)) return null;
  return { actorId, teamId, playerId };
}

function sameScope(a, b) {
  return Boolean(a && b && a.actorId === b.actorId && a.teamId === b.teamId && a.playerId === b.playerId);
}

export function createMedicalWellnessRequest({ getAccessToken, fetchImpl = globalThis.fetch }) {
  return async ({ teamId, playerId, signal }) => {
    const token = await getAccessToken();
    if (typeof token !== "string" || !/^[A-Za-z0-9._~-]{1,8192}$/.test(token)) {
      throw Object.assign(new Error("Medical sign-in required"), { status: 401 });
    }
    signal.throwIfAborted();
    const query = new URLSearchParams({ view: "wellness-body-reports", teamId, player: playerId });
    const response = await fetchImpl(`${endpoint}?${query}`, {
      method: "GET", cache: "no-store", redirect: "error", credentials: "same-origin", signal,
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    });
    if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") || "")) {
      throw Object.assign(new Error("Medical body reports are unavailable"), { status: response.status });
    }
    return response.json();
  };
}

export function bindMedicalWellnessReports(container, { request, createReviewControls, initialDate }) {
  const doc = container.ownerDocument;
  let scope;
  let pending;
  let outcome;
  container.hidden = true;

  function clear() {
    pending?.abort();
    pending = undefined;
    scope = undefined;
    outcome = undefined;
    container.hidden = true;
    container.replaceChildren();
  }

  function showStatus(message, retry = false) {
    const paragraph = doc.createElement("p");
    paragraph.setAttribute("role", "status");
    paragraph.textContent = message;
    container.replaceChildren(paragraph);
    if (retry) {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "medical-wellness-reset";
      button.textContent = "Try again";
      button.addEventListener("click", () => { void load(); });
      container.append(button);
    }
  }

  async function load() {
    if (!scope || pending) return false;
    const { teamId, playerId } = scope;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]);
    pending = controller;
    outcome = false;
    showStatus("Loading body reports…");
    try {
      const data = await request({ teamId, playerId, signal });
      if (controller !== pending || controller.signal.aborted) return false;
      signal.throwIfAborted();
      const reports = projectMedicalReports(data);
      if (!reports) throw new Error("Invalid Medical body reports");
      const createReview = createReviewControls && ((date) => createReviewControls(doc, { teamId, playerId, date }));
      if (initialDate && !reports.some(entry => entry.date === initialDate)) {
        showStatus("This report is no longer available. Return to Inbox and refresh.", true);
        return false;
      }
      container.replaceChildren(buildMedicalWellnessView(doc, reports, { createReview, initialDate }));
      outcome = true;
    } catch (error) {
      if (controller !== pending || controller.signal.aborted) return false;
      if (error?.status === 401 || error?.status === 403) {
        showStatus("Medical access is no longer available.");
      } else {
        showStatus("Body reports could not be loaded.", true);
      }
    } finally {
      if (pending === controller) pending = undefined;
    }
    return outcome;
  }

  function show(value) {
    const next = getMedicalScope(value);
    if (!next) {
      clear();
      return Promise.resolve(false);
    }
    if (sameScope(scope, next) && (outcome || pending)) return Promise.resolve(outcome);
    clear();
    scope = next;
    container.hidden = false;
    return load();
  }

  return { show, refresh: load, clear };
}
