import { normalizeDepartments } from "./department-access.mjs";
import { createWorkspaceHubStateHelpers } from "./workspace-hub-state.mjs";
import { platformSidebarMoreOrder } from "./workspace-defaults.mjs";
import { squadViewRoles, squadEditRoles } from "./platform-contracts.mjs";
import { academyAccessLevel, normalizeAcademyAccess } from "../modules/academy/academy-access.mjs";
import { explicitWorkspaceLevel, normalizePeople, normalizeRules, personalLevel } from "./workspace-person-access.mjs";

const ownerPreviewWorkspaces = new Set(platformSidebarMoreOrder);
const skunks = Object.freeze({
  id: "skunks", kind: "skunks", title: "Skunk Room", meta: "Training observations", status: "",
});
// Nutrition has a server-verified assignment, independent of shared hub roles.
const nutritionWorkspace = Object.freeze({
  id: "nutrition", kind: "nutrition", title: "Nutrition", meta: "Team meals & player plans", status: "",
});
// A personal workspace has no shared settings, hub record or role override.
const seasonReview = Object.freeze({
  id: "season-review", kind: "season-review", title: "Season Review", meta: "Private", status: "",
});
const playerBriefWorkspace = Object.freeze({ id: "player-brief", kind: "player-brief", title: "Player Brief", status: "" });
// Lift has its own Staff endpoint and uses only the Performance display container.
const liftWorkspace = Object.freeze({ id: "lift", kind: "lift", title: "Lift", status: "" });
const liftRoles = new Set(["performance", "admin", "club-admin", "team-admin"]);

export function createWorkspaceAccessRuntimeService(options = {}) {
const win = options.window ?? globalThis.window ?? {};
const defaultHubState = options.defaultHubState ?? { workspaces: [] };
const defaultWorkspaceAccess = options.defaultWorkspaceAccess ?? {};
const defaultWorkspaceEditAccess = options.defaultWorkspaceEditAccess ?? {};
const requiredWorkspaceAccess = options.requiredWorkspaceAccess ?? {};
const platformDefaultRoles = Array.isArray(options.defaultRoles) ? options.defaultRoles : ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical", "guest"];
const workspaceHubStorageKey = options.workspaceHubStorageKey || "football-workspace-hub-v3";
const workspaceLastActiveStorageKey = options.workspaceLastActiveStorageKey || "football-workspace-last-active-local-v1";
const workspaceHubDefaultActiveWorkspaceId = options.defaultActiveWorkspaceId || "home";
const getHubState = typeof options.getHubState === "function" ? options.getHubState : () => null;
const getCurrentPlatformUser = typeof options.getCurrentPlatformUser === "function" ? options.getCurrentPlatformUser : () => null;
const normalizePlatformRole = typeof options.normalizePlatformRole === "function" ? options.normalizePlatformRole : (role, fallback = "guest") => String(role || fallback).trim().toLowerCase();
const isPlatformManagementUser = typeof options.isPlatformManagementUser === "function" ? options.isPlatformManagementUser : (user = {}) => ["admin", "club-admin", "team-admin"].includes(normalizePlatformRole(user?.role, ""));
const isPlatformStaffUser = typeof options.isPlatformStaffUser === "function" ? options.isPlatformStaffUser : (user = {}) => platformDefaultRoles.includes(normalizePlatformRole(user?.role, "guest"));
const canUserAccessTransferRoom = typeof options.canUserAccessTransferRoom === "function" ? options.canUserAccessTransferRoom : () => false;
const canUserEditTransferRoom = typeof options.canUserEditTransferRoom === "function" ? options.canUserEditTransferRoom : () => false;
const logEvent = typeof options.logEvent === "function" ? options.logEvent : () => {};

function getAllWorkspacePool(sourceState = getHubState()) {
return Array.isArray(sourceState?.workspaces) && sourceState.workspaces.length
? sourceState.workspaces
: defaultHubState.workspaces;
}
function normalizeWorkspaceRoleList(roles = [], fallback = []) {
const knownRoles = new Set(platformDefaultRoles);
const sourceRoles = Array.isArray(roles) ? roles : fallback;
return Array.from(
new Set(["admin", ...sourceRoles.filter((role) => knownRoles.has(role))])
);
}
function normalizeWorkspaceAccessEntry(workspaceId, entry) {
if (workspaceId === "academy") return normalizeAcademyAccess(entry);
const defaultView = defaultWorkspaceAccess[workspaceId] ?? platformDefaultRoles;
const defaultEdit = defaultWorkspaceEditAccess[workspaceId] ?? ["admin"];
const requiredView = requiredWorkspaceAccess[workspaceId]?.view ?? [];
const requiredEdit = requiredWorkspaceAccess[workspaceId]?.edit ?? [];
const withRequiredAccess = (permission) => {
const view = normalizeWorkspaceRoleList([...(permission.view ?? []), ...requiredView], defaultView);
const edit = normalizeWorkspaceRoleList([...(permission.edit ?? []), ...requiredEdit], defaultEdit).filter((role) =>
view.includes(role)
);
return {
view,
edit: normalizeWorkspaceRoleList(edit, ["admin"]),
...normalizeDepartments(entry),
...normalizePeople(workspaceId, entry?.people),
...normalizeRules(workspaceId, entry?.rules),
};
};
if (Array.isArray(entry)) {
return withRequiredAccess({
view: normalizeWorkspaceRoleList(entry, defaultView),
edit: normalizeWorkspaceRoleList(defaultEdit, ["admin"]),
});
}
if (entry && typeof entry === "object") {
const view = normalizeWorkspaceRoleList(entry.view, defaultView);
const edit = normalizeWorkspaceRoleList(entry.edit, defaultEdit).filter((role) => view.includes(role));
return withRequiredAccess({
view,
edit: normalizeWorkspaceRoleList(edit, ["admin"]),
});
}
return withRequiredAccess({
view: normalizeWorkspaceRoleList(defaultView, platformDefaultRoles),
edit: normalizeWorkspaceRoleList(defaultEdit, ["admin"]),
});
}
function getWorkspaceAccessConfig(sourceState = getHubState()) {
const configuredAccess = sourceState?.workspaceAccess ?? {};
const workspaceIds = new Set([
...Object.keys(defaultWorkspaceAccess),
...Object.keys(defaultWorkspaceEditAccess),
...Object.keys(configuredAccess),
]);
workspaceIds.delete(nutritionWorkspace.id);
workspaceIds.delete(skunks.id);
// The independent Lift endpoint never derives rights from persisted legacy role arrays.
if (!configuredAccess[liftWorkspace.id]?.rules && !configuredAccess[liftWorkspace.id]?.departments) workspaceIds.delete(liftWorkspace.id);
return Array.from(workspaceIds).reduce((config, workspaceId) => {
config[workspaceId] = normalizeWorkspaceAccessEntry(workspaceId, configuredAccess[workspaceId]);
return config;
}, {});
}
function getWorkspaceByIdFromPool(workspaceId, sourceState = getHubState()) { return getAllWorkspacePool(sourceState).find((workspace) => workspace.id === workspaceId) ?? null; }
// Academy reads Schedule and writes through Squad. Saved menu overrides may
// restrict it further, but cannot grant access beyond either source.
function hasAcademySourceAccess(user, accessConfig, edit = false) {
  if (options.isAcademyRestricted?.()) return false;
  if (!user?.id || !user.teamId || user.status !== "active" || user.playerOnly || user.staffIdentityUnknown || !isPlatformStaffUser(user)) return false;
  const role = normalizePlatformRole(user.role, "");
  if (!(edit ? squadEditRoles : squadViewRoles).includes(role)) return false;
const level = academyAccessLevel({ ...user, role }, accessConfig.academy);
if (level === "none" || (edit && level !== "edit")) return false;
  return ["player-profiles", "schedule"].every(id => canUserAccessWorkspace(getWorkspaceByIdFromPool(id), user, accessConfig))
    && (!edit || canUserEditWorkspace("player-profiles", user, accessConfig));
}
function canUserAccessWorkspace(
workspace,
user = getCurrentPlatformUser(),
accessConfig = getWorkspaceAccessConfig()
) {
if (!workspace) {
return false;
}
if (workspace.id === nutritionWorkspace.id) return options.canAccessNutrition?.(user) === true;
if (workspace.id === skunks.id) {
  return Boolean(user?.id && user.status === "active" && !user.playerOnly && !user.staffIdentityUnknown &&
    ["admin", "club-admin", "team-admin", "coach", "analyst"].includes(normalizePlatformRole(user.role, "")) &&
    canUserEditWorkspace("analysis-room", user, accessConfig));
}
if (workspace.id === seasonReview.id || workspace.id === "sdp") {
return !win.platformAuthStore?.isDevMode?.() && win.platformAuthStore?.canPreviewWorkspaces?.(user) === true;
}
if (workspace.id === "academy") return hasAcademySourceAccess(user, accessConfig);
const choice = explicitWorkspaceLevel(workspace.id, accessConfig[workspace.id], user);
if (choice === "none") return false;
if (workspace.id === liftWorkspace.id) {
return Boolean(user?.id && user.status === "active" && !user.playerOnly && !win.platformAuthStore?.isDevMode?.() &&
  liftRoles.has(normalizePlatformRole(user.role, "")));
}
if (ownerPreviewWorkspaces.has(workspace.id)) {
if (win.platformAuthStore?.canPreviewWorkspaces?.(user) === true) return true;
if (!choice || !user?.id || !isPlatformStaffUser(user)) return false;
if (workspace.id === "transfer-room") return canUserAccessTransferRoom(user);
return !workspace.requiresAdmin || isPlatformManagementUser(user);
}
if (choice) return true;
const normalizedRole = normalizePlatformRole(user?.role, "guest");
if (normalizedRole === "admin") {
return true;
}
if (workspace.id === "transfer-room") {
return canUserAccessTransferRoom(user);
}
if (workspace.requiresAdmin) {
return isPlatformManagementUser(user);
}
const permission = normalizeWorkspaceAccessEntry(workspace.id, accessConfig[workspace.id]);
const override = personalLevel(permission, user);
if (override !== undefined) return override === "view" || override === "edit";
if (!permission.view.length) {
return true;
}
return permission.view.includes(normalizedRole);
}
function canCurrentUserAccessWorkspace(workspace) { return canUserAccessWorkspace(workspace); }
function canUserEditWorkspace(
workspaceId,
user = getCurrentPlatformUser(),
accessConfig = getWorkspaceAccessConfig()
) {
if (workspaceId === "player-brief" || workspaceId === liftWorkspace.id) {
return false;
}
if (workspaceId === "academy") return hasAcademySourceAccess(user, accessConfig, true);
if (workspaceId === nutritionWorkspace.id) return canUserAccessWorkspace(nutritionWorkspace, user, accessConfig);
if (workspaceId === skunks.id) return canUserAccessWorkspace(skunks, user, accessConfig);
if (workspaceId === seasonReview.id || workspaceId === "sdp") return canUserAccessWorkspace({ id: workspaceId }, user, accessConfig);
const choice = explicitWorkspaceLevel(workspaceId, accessConfig[workspaceId], user);
if (choice !== undefined) {
  if (choice !== "edit" || !user?.id || !isPlatformStaffUser(user)) return false;
  if (workspaceId === "transfer-room") return canUserEditTransferRoom(user);
  return workspaceId !== "staff" || isPlatformManagementUser(user);
}
if (workspaceId === "performance-room") return false;
if (ownerPreviewWorkspaces.has(workspaceId)) {
return win.platformAuthStore?.canPreviewWorkspaces?.(user) === true;
}
const normalizedRole = normalizePlatformRole(user?.role, "guest");
if (normalizedRole === "admin") {
return true;
}
const workspace = getWorkspaceByIdFromPool(workspaceId);
if (!workspace) {
return false;
}
if (workspaceId === "transfer-room") {
return canUserEditTransferRoom(user);
}
if (workspace.requiresAdmin) {
return isPlatformManagementUser(user);
}
if (!isPlatformStaffUser(user)) {
return false;
}
const permission = normalizeWorkspaceAccessEntry(workspaceId, accessConfig[workspaceId]);
const override = personalLevel(permission, user);
if (override !== undefined) return override === "edit";
return permission.view.includes(normalizedRole) && permission.edit.includes(normalizedRole);
}
function canCurrentUserEditWorkspace(workspaceId) { return canUserEditWorkspace(workspaceId); }
function canEditScheduleWorkspace() { return canCurrentUserEditWorkspace("schedule"); }
function canEditSessionPlanner() { return canCurrentUserEditWorkspace("session-planner"); }
function canEditPeriodizationWorkspace() { return canCurrentUserEditWorkspace("periodization"); }
function canEditGameSimulatorWorkspace() { return canCurrentUserEditWorkspace("game-simulator"); }
function canEditScoutingWorkspace() { return canCurrentUserEditWorkspace("scouting"); }
function getAccessibleWorkspacePool(sourceState = getHubState()) {
  const accessConfig = getWorkspaceAccessConfig(sourceState);
  const currentUser = getCurrentPlatformUser();
  const pool = getAllWorkspacePool(sourceState).filter((workspace) =>
    workspace.id !== nutritionWorkspace.id && workspace.id !== skunks.id && canUserAccessWorkspace(workspace, currentUser, accessConfig)
  );
  if (canUserAccessWorkspace(nutritionWorkspace, currentUser, accessConfig)) pool.push(nutritionWorkspace);
  if (canUserAccessWorkspace(skunks, currentUser, accessConfig)) pool.push(skunks);
  return pool;
}
function getVisibleWorkspacePool(sourceState = getHubState()) {
  return getAccessibleWorkspacePool(sourceState).filter((workspace) => !workspace.hiddenFromNav);
}
function getFirstAccessibleWorkspaceId(sourceState = getHubState()) {
  const fallbackWorkspace = getAccessibleWorkspacePool(sourceState)[0];
  return fallbackWorkspace ? fallbackWorkspace.id : workspaceHubDefaultActiveWorkspaceId;
}
function mergeWorkspaceDefinitions(sourceWorkspaces = []) {
const sourceById = new Map(sourceWorkspaces.map((workspace) => [workspace.id, workspace]));
const defaultsById = new Map(defaultHubState.workspaces.map((workspace) => [workspace.id, workspace]));
return defaultHubState.workspaces.map((defaultWorkspace) => {
const workspace = sourceById.get(defaultWorkspace.id);
if (!workspace || !defaultsById.has(workspace.id)) {
return { ...defaultWorkspace };
}
const fallback = defaultsById.get(workspace.id) ?? {};
const mergedWorkspace = {
...fallback,
...workspace,
};
const isSquadWorkspace = defaultWorkspace.id === "player-profiles" || defaultWorkspace.id === "academy";
if (defaultWorkspace.id === "session-planner" || isSquadWorkspace) {
mergedWorkspace.kind = defaultWorkspace.kind;
mergedWorkspace.status = defaultWorkspace.status;
}
if (isSquadWorkspace) {
mergedWorkspace.title = defaultWorkspace.title;
mergedWorkspace.meta = defaultWorkspace.meta;
mergedWorkspace.description = defaultWorkspace.description;
}
return mergedWorkspace;
});
}
const {
cloneHubState,
clonePersistableWorkspaceHubState,
} = createWorkspaceHubStateHelpers({
defaultHubState,
defaultWorkspaceAccess,
mergeWorkspaceDefinitions,
});
function repairWorkspaceState(candidateState = getHubState()) {
  const repairedState = candidateState ?? cloneHubState(defaultHubState);
  const mergedWorkspaces = mergeWorkspaceDefinitions(
    Array.isArray(repairedState.workspaces) && repairedState.workspaces.length
      ? repairedState.workspaces
      : defaultHubState.workspaces
  );
  const accessConfig = getWorkspaceAccessConfig(repairedState);
  const activeExists = (repairedState.activeWorkspaceId === playerBriefWorkspace.id && isPlayerBriefLink()) ||
    (repairedState.activeWorkspaceId === liftWorkspace.id && canUserAccessWorkspace(liftWorkspace)) ||
    (repairedState.activeWorkspaceId === seasonReview.id && canUserAccessWorkspace(seasonReview)) ||
    (repairedState.activeWorkspaceId === nutritionWorkspace.id && canUserAccessWorkspace(nutritionWorkspace)) ||
    (repairedState.activeWorkspaceId === skunks.id && canUserAccessWorkspace(skunks)) ||
    mergedWorkspaces.some(
    (workspace) =>
      workspace.id === repairedState.activeWorkspaceId &&
      canUserAccessWorkspace(workspace, getCurrentPlatformUser(), accessConfig)
  );
  repairedState.workspaces = mergedWorkspaces;
  repairedState.workspaceAccess = accessConfig;
  if (!activeExists) {
    repairedState.activeWorkspaceId = getFirstAccessibleWorkspaceId(repairedState);
  }
  return repairedState;
}
function getWorkspaceIdFromUrl() {
try {
const params = new URLSearchParams(win.location.search);
const requested = params.get("workspace") ?? params.get("space") ?? null;
// The staff Lift endpoint is independent of the owner-only preview. Resolve
// only an explicit Lift link, never another Performance tab or a saved hub id.
if (requested === "performance-room" && params.get("performancePlan") === "lift" &&
    !getSafeWorkspaceId(requested) && canUserAccessWorkspace(liftWorkspace)) return liftWorkspace.id;
return requested;
} catch {
return null;
}
}
function readRememberedWorkspaceId() {
try {
return (
win.sessionStorage.getItem(workspaceLastActiveStorageKey) ||
win.localStorage.getItem(workspaceLastActiveStorageKey) ||
null
);
} catch {
return null;
}
}
function rememberActiveWorkspaceId(workspaceId) {
const safeWorkspaceId = typeof workspaceId === "string" ? workspaceId.trim() : "";
if (!safeWorkspaceId || [seasonReview.id, liftWorkspace.id, nutritionWorkspace.id, skunks.id].includes(safeWorkspaceId)) {
return;
}
try {
win.sessionStorage.setItem(workspaceLastActiveStorageKey, safeWorkspaceId);
} catch {}
try {
win.localStorage.setItem(workspaceLastActiveStorageKey, safeWorkspaceId);
} catch {}
}
function readWorkspaceHubState() {
try {
const raw = win.localStorage.getItem(workspaceHubStorageKey);
if (!raw) {
return cloneHubState(defaultHubState);
}
const parsed = JSON.parse(raw);
return cloneHubState({
...defaultHubState,
...parsed,
activeWorkspaceId: workspaceHubDefaultActiveWorkspaceId,
profile: {
...defaultHubState.profile,
...(parsed?.profile ?? {}),
},
workspaces: mergeWorkspaceDefinitions(
Array.isArray(parsed?.workspaces) && parsed.workspaces.length
? parsed.workspaces
: defaultHubState.workspaces
),
workspaceAccess: {
...defaultWorkspaceAccess,
...(parsed?.workspaceAccess ?? {}),
},
});
} catch {
return cloneHubState(defaultHubState);
}
}
function writeWorkspaceHubState() {
const hubState = getHubState();
if (!hubState) {
return false;
}
try {
win.localStorage.setItem(workspaceHubStorageKey, JSON.stringify(clonePersistableWorkspaceHubState(hubState)));
return true;
} catch {
logEvent("Workspace hub settings could not be written to local storage.");
return false;
}
}
function isPlayerBriefLink() {
  const params = new URLSearchParams(win.location?.search);
  if (params.get("workspace") !== playerBriefWorkspace.id && params.get("playerBrief") !== "1") return false;
  const token = params.get("token") || params.get("briefToken");
  return Boolean(token?.trim() || (win.platformAuthStore?.isDevMode?.() &&
    (params.get("gameplan") || params.get("plan")) && params.get("player")));
}
function getWorkspaceById(workspaceId) {
if (workspaceId === nutritionWorkspace.id) return canUserAccessWorkspace(nutritionWorkspace) ? nutritionWorkspace : null;
if (workspaceId === skunks.id) return canUserAccessWorkspace(skunks) ? skunks : null;
if (workspaceId === liftWorkspace.id) return canUserAccessWorkspace(liftWorkspace) ? liftWorkspace : null;
if (workspaceId === seasonReview.id) return canUserAccessWorkspace(seasonReview) ? seasonReview : null;
if (workspaceId === playerBriefWorkspace.id) return isPlayerBriefLink() ? playerBriefWorkspace : null;
const workspaces = getAccessibleWorkspacePool();
return workspaces.find((workspace) => workspace.id === workspaceId) ?? null;
}
function getWorkspaceByIdUnfiltered(workspaceId, sourceState = getHubState()) {
const workspaces = getAllWorkspacePool(sourceState);
return workspaces.find((workspace) => workspace.id === workspaceId) ?? null;
}
function getSafeWorkspaceId(workspaceId, sourceState = getHubState()) {
if (workspaceId === nutritionWorkspace.id) return canUserAccessWorkspace(nutritionWorkspace) ? nutritionWorkspace.id : null;
if (workspaceId === skunks.id) return canUserAccessWorkspace(skunks) ? skunks.id : null;
if (workspaceId === liftWorkspace.id) return canUserAccessWorkspace(liftWorkspace) ? liftWorkspace.id : null;
if (workspaceId === seasonReview.id) return canUserAccessWorkspace(seasonReview) ? seasonReview.id : null;
if ((workspaceId === playerBriefWorkspace.id || workspaceId === "gameplan") && isPlayerBriefLink()) {
return playerBriefWorkspace.id;
}
const workspace = getWorkspaceByIdUnfiltered(workspaceId, sourceState);
if (!workspace) {
return null;
}
const user = getCurrentPlatformUser();
const accessConfig = getWorkspaceAccessConfig(sourceState);
if (!canUserAccessWorkspace(workspace, user, accessConfig)) {
return null;
}
return workspace.id;
}
function getWorkspaceViewId(workspaceId) {
const workspace = getWorkspaceById(workspaceId);
if (!workspace) {
return "home";
}
if (workspace.kind === "simulator") {
return "game-simulator";
}
if (workspace.kind === "dashboard") {
return "home";
}
if (workspace.kind === "profile") {
return "profile";
}
if (workspace.kind === "staff") {
return "staff";
}
if (workspace.kind === "admin") {
return "admin";
}
if (workspace.kind === "medical") {
return "medical-team";
}
if (workspace.kind === "player-profiles") {
return "player-profiles";
}
if (workspace.id === "academy") return "academy";
if (workspace === seasonReview) return seasonReview.id;
if (workspace === nutritionWorkspace) return nutritionWorkspace.id;
if (workspace === skunks) return skunks.id;
if (workspace.kind === "sdp") return "sdp";
if (workspace.kind === "idp") {
return "idp";
}
if (workspace.kind === "analysis-room") {
return "analysis-room";
}
if (workspace.kind === "transfer-room") {
return "transfer-room";
}
if (workspace.kind === "scouting") {
return "scouting";
}
if (workspace.kind === "schedule") {
return "schedule";
}
if (workspace.kind === "game-model") {
return "game-model";
}
if (workspace.kind === "gameplan" || workspace.kind === playerBriefWorkspace.kind) {
return "gameplan";
}
if (workspace.kind === "periodization") {
return "periodization";
}
if (workspace.id === "performance-room" || workspace === liftWorkspace) {
return "performance-room";
}
if (workspace.kind === "session") {
return "session-planner";
}
if (workspace.kind === "set-pieces-room") {
return "set-pieces-room";
}
return "placeholder";
}

return {
getAllWorkspacePool,
normalizeWorkspaceRoleList,
normalizeWorkspaceAccessEntry,
getWorkspaceAccessConfig,
getExplicitWorkspaceLevel: id => explicitWorkspaceLevel(id, getHubState()?.workspaceAccess?.[id], getCurrentPlatformUser()),
getWorkspaceByIdFromPool,
canUserAccessWorkspace,
canCurrentUserAccessWorkspace,
canUserEditWorkspace,
canCurrentUserEditWorkspace,
canEditScheduleWorkspace,
canEditSessionPlanner,
canEditPeriodizationWorkspace,
canEditGameSimulatorWorkspace,
  canEditScoutingWorkspace,
  getAccessibleWorkspacePool,
  getVisibleWorkspacePool,
  mergeWorkspaceDefinitions,
  cloneHubState,
  clonePersistableWorkspaceHubState,
  repairWorkspaceState,
  getFirstAccessibleWorkspaceId,
  getWorkspaceIdFromUrl,
readRememberedWorkspaceId,
rememberActiveWorkspaceId,
readWorkspaceHubState,
writeWorkspaceHubState,
getWorkspaceById,
getWorkspaceByIdUnfiltered,
getSafeWorkspaceId,
getWorkspaceViewId,
};
}
