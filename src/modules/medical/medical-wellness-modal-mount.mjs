import { uuidPattern } from "./medical-wellness-body-report-model.mjs";
import { bindMedicalWellnessReports, createMedicalWellnessRequest } from "./medical-wellness-body-reports.mjs";
import { createMedicalWellnessReviewPanel, createMedicalWellnessReviewRequest } from "./medical-wellness-review.mjs";

const identityPath = "/api/platform-identity";
const identitySchema = "footballscience-platform-identity-scope-v1";
const legacyCourageTeam = "team-north-carolina-courage";
const courageTeamSlugs = new Set(["north-carolina-courage", "north-carolina-courage-first-team"]);
const validUuid = (value) => typeof value === "string" && uuidPattern.test(value);

function coversMedicalTeam(membership, team) {
  if (membership?.role !== "medical" || membership.status !== "active"
    || membership.organizationId !== team.organizationId) return false;
  if (membership.scope === "team") return membership.teamId === team.id;
  if (membership.scope === "club") return Boolean(team.clubId && membership.clubId === team.clubId);
  return membership.scope === "organization";
}

export function resolveMedicalWellnessTeam(identity, actorId, workspaceTeamId) {
  if (!validUuid(actorId) || identity?.ok !== true || identity.schema !== identitySchema
    || identity.actor?.id !== actorId || identity.actor.status !== "active" || identity.actor.role !== "medical") return null;
  const { teams, memberships, organizations } = identity.scope || {};
  if (![teams, memberships, organizations].every(Array.isArray)) return null;

  // The legacy Medical roster is still keyed by the Courage workspace slug.
  // Require the authenticated identity response to select exactly one team.
  const candidates = teams.filter((team) => team?.status === "active" && validUuid(team.id)
    && (team.id === workspaceTeamId || (workspaceTeamId === legacyCourageTeam && courageTeamSlugs.has(team.slug))));
  if (candidates.length !== 1) return null;
  const [team] = candidates;
  if (!organizations.some((organization) => organization?.id === team.organizationId && organization.status === "active")
    || !memberships.some((membership) => coversMedicalTeam(membership, team))) return null;
  return team.id;
}

export async function readIdentity(getAccessToken, fetchImpl, signal) {
  const token = await getAccessToken();
  if (typeof token !== "string" || !/^[A-Za-z0-9._~-]{1,8192}$/.test(token)) return null;
  signal.throwIfAborted();
  const response = await fetchImpl(identityPath, {
    method: "GET", cache: "no-store", credentials: "same-origin", redirect: "error", referrerPolicy: "no-referrer", signal,
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
  });
  if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") || "")) return null;
  return response.json();
}

export function createMedicalWellnessModalMount({
  getCurrentUser = () => null,
  getWorkspaceTeamId = () => null,
  getAccessToken = () => "",
  fetchImpl = globalThis.fetch,
} = {}) {
  const readReports = createMedicalWellnessRequest({ getAccessToken, fetchImpl });
  const requestReview = createMedicalWellnessReviewRequest({ getAccessToken, fetchImpl });
  let disposeCurrent;

  return async (host) => {
    disposeCurrent?.();
    if (!host) return false;

    const user = getCurrentUser();
    const workspaceTeamId = getWorkspaceTeamId();
    const playerId = host.dataset.medicalWellnessPlayer;
    const initialDate = host.dataset.medicalReportDate;
    const view = host.closest('[data-workspace-view="medical-team"]');
    const win = host.ownerDocument.defaultView;
    if (user?.role !== "medical" || !validUuid(user.id) || (!validUuid(workspaceTeamId) && workspaceTeamId !== legacyCourageTeam)
      || !playerId || !host.isConnected || !view?.classList.contains("is-active") || view.hidden
      || typeof win?.MutationObserver !== "function") return false;

    const controller = new AbortController();
    const { signal } = controller;
    const isCurrent = () => !signal.aborted && host.isConnected && view.classList.contains("is-active") && !view.hidden
      && getWorkspaceTeamId() === workspaceTeamId && getCurrentUser()?.id === user.id && getCurrentUser()?.role === "medical";
    async function requestInScope(request, options) {
      if (!isCurrent()) {
        dispose();
        return;
      }
      const result = await request(options);
      if (!isCurrent()) dispose();
      return result;
    }
    const panel = bindMedicalWellnessReports(host, {
      initialDate,
      request: (options) => requestInScope(readReports, options),
      createReviewControls: (doc, report) => createMedicalWellnessReviewPanel(doc, {
        signal, request: (options) => requestInScope(requestReview, { ...options, ...report }),
      }),
    });
    const observer = new win.MutationObserver(() => { if (!isCurrent()) dispose(); });
    function dispose() {
      controller.abort();
      panel.clear();
      observer.disconnect();
      win.removeEventListener("platform:user-change", dispose);
      win.removeEventListener("pagehide", dispose);
      if (disposeCurrent === dispose) disposeCurrent = undefined;
    }
    disposeCurrent = dispose;
    win.addEventListener("platform:user-change", dispose);
    win.addEventListener("pagehide", dispose);
    observer.observe(view, { attributes: true, attributeFilter: ["class", "hidden"] });

    try {
      const identity = await readIdentity(getAccessToken, fetchImpl, AbortSignal.any([signal, AbortSignal.timeout(12000)]));
      const teamId = resolveMedicalWellnessTeam(identity, user.id, workspaceTeamId);
      if (teamId && isCurrent()) return await panel.show({ role: "medical", actorId: user.id, teamId, playerId });
    } catch {
      // An unconfirmed identity leaves the report view closed.
    }
    dispose();
    return false;
  };
}
