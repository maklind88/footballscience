import { playerPortraitUrl } from "../../core/player-portrait.mjs";
import { idpDevelopmentCategories } from "./constants/idp-options.mjs";
import { coachLabel, statusTone } from "./idp-status-presentation.mjs";
import { selectIdpFocus } from "./domain/idp-focus-selection.mjs";

export const goalCategories = idpDevelopmentCategories.filter((category) => category !== "Leadership");

export const defaultUiState = Object.freeze({
  selectedPlayerId: "",
  statusFilter: "All",
  ownerFilter: "All",
  openFilterMenu: "",
  searchQuery: "",
  profileView: "development",
  clipBankSearchQuery: "",
  actionMode: "",
  editGoalId: "",
  message: "",
  error: "",
  loading: false,
  selectedClipBankIds: [],
  idpPlayerBoardOpen: false,
  idpPlayerBoardPreviewOpen: false,
  idpPlayerBoardSelectedElementIds: [],
  idpPlayerBoardClipboard: [],
});

export const profileWorkflowPreviewLimit = 5;

export function escapeHtml(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function optionList(options = [], selected = "", labelFormatter = (option) => option) {
  return options.map((option) => `<option value="${escapeHtml(option)}" ${option === selected ? "selected" : ""}>${escapeHtml(labelFormatter(option))}</option>`).join("");
}

export function normalizeText(value = "", fallback = "") {
  return String(value || fallback).trim();
}

const staffDirectoryRoles = new Set(["admin", "club-admin", "team-admin", "coach", "analyst", "performance"]);
const idpCoachRole = "coach";

function normalizeUserRole(user = {}) {
  const rawRole = Array.isArray(user.roles) ? user.roles.find(Boolean) : user.role || user.platformRole || user.staffRole;
  return normalizeText(rawRole, "").toLowerCase();
}

function getUserId(user = {}) {
  return normalizeText(user.id || user.userId || user.user_id || user.email, "");
}

function defaultFormatUserName(user = {}) {
  return normalizeText(
    user.name
      || user.displayName
      || user.fullName
      || [user.firstName || user.first_name, user.lastName || user.last_name].filter(Boolean).join(" ")
      || user.email,
    "Staff"
  );
}

function getDirectoryUsers(options = {}) {
  const users = Array.isArray(options.users) ? options.users : [];
  const currentUser = options.currentUser ? [options.currentUser] : [];
  const unique = new Map();
  for (const user of [...users, ...currentUser]) {
    const id = getUserId(user);
    if (!id || unique.has(id)) continue;
    const role = normalizeUserRole(user);
    if (String(user.status || "active").toLowerCase() === "archived") continue;
    unique.set(id, { ...user, id, role });
  }
  return [...unique.values()].sort((a, b) => defaultFormatUserName(a).localeCompare(defaultFormatUserName(b)));
}

function getStaffUsers(options = {}) {
  return getDirectoryUsers(options).filter((user) => staffDirectoryRoles.has(normalizeUserRole(user)));
}

function getIdpCoachUsers(options = {}) {
  return getStaffUsers(options).filter((user) => normalizeUserRole(user) === idpCoachRole);
}

export function resolveStaffName(id, options) {
  const user = getDirectoryUsers(options).find((entry) => getUserId(entry) === id);
  if (!user) return "";
  const formatter = typeof options.formatUserName === "function" ? options.formatUserName : defaultFormatUserName;
  const label = normalizeText(formatter(user), defaultFormatUserName(user));
  return label === id && isLikelyTechnicalId(id) ? "" : label;
}

export function formatStaffName(ownerId = "", options = {}) {
  const id = normalizeText(ownerId, "");
  return id ? resolveStaffName(id, options) || "—" : "Unassigned";
}

function isLikelyTechnicalId(value = "") {
  return /^[0-9a-f-]{24,}$/i.test(String(value || ""));
}

export function timelineActorLabel(milestone = {}, options = {}) {
  const actorId = normalizeText(milestone.createdBy || milestone.created_by, "");
  if (!actorId) return "Actor not captured";
  return resolveStaffName(actorId, options) || (isLikelyTechnicalId(actorId) ? "Staff member" : actorId);
}

export function timelineSourceLabel(value = "") {
  const source = normalizeText(value, "");
  if (!source || source === "idp") return "";
  return coachLabel(source.replace(/[-_]/g, " "));
}

export function primaryOwnerId(profile = {}, focus = {}) {
  return normalizeText(profile.ownerId || focus.ownerId, "");
}

export function playerSquadNumber(profile = {}, fallback = "") {
  return normalizeText(profile.squadNumber || profile.squad_number || profile.number || profile.shirtNumber || profile.shirt_number, fallback);
}

export function staffSelectOptions(options = {}, selectedOwnerId = "") {
  const staff = getIdpCoachUsers(options);
  const selected = normalizeText(selectedOwnerId, "");
  const selectedMissing = selected && !staff.some((user) => getUserId(user) === selected);
  return [
    `<option value="" ${selected ? "" : "selected"}>Unassigned</option>`,
    selectedMissing ? `<option value="" selected>Choose IDP coach</option>` : "",
    ...staff.map((user) => {
      const id = getUserId(user);
      const label = formatStaffName(id, options);
      return `<option value="${escapeHtml(id)}" ${id === selected ? "selected" : ""}>${escapeHtml(label)}</option>`;
    }),
  ].join("");
}

export function ownerFilterItems(options = {}) {
  const coachUsers = getIdpCoachUsers(options);
  return [
    { value: "All", label: "All IDP Coaches", meta: "Whole squad" },
    { value: "__unassigned", label: "Unassigned", meta: "No IDP coach" },
    ...coachUsers.map((user) => {
      const id = getUserId(user);
      return { value: id, label: formatStaffName(id, options), meta: "Coach" };
    }),
  ];
}

export function initialsFromName(value = "", fallback = "IDP") {
  const parts = normalizeText(value, fallback).split(/\s+/).filter(Boolean);
  if (!parts.length) return fallback.slice(0, 3).toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase();
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
}

export function renderPlayerStatusBadge(status, playerName, { inProfile = false } = {}) {
  const label = escapeHtml(coachLabel(status));
  const classes = `idp-status-pill${inProfile ? " idp-profile-header-status" : ""} is-${statusTone(status)}`;
  if (status !== "New Clips To Review") return `<span class="${classes}">${label}</span>`;
  const profileView = inProfile ? ' data-idp-profile-view="clip-bank"' : "";
  return `<button type="button" class="${classes}" data-idp-clip-status${profileView}
    aria-label="${label} for ${escapeHtml(playerName)}. Open Clip Bank." title="Open Clip Bank">${label}</button>`;
}

export function isInactiveIdpProfile(profile = {}) {
  return normalizeText(profile.status, "").toLowerCase() === "none";
}

export function activeFocus(detail = {}, selectedId = "") {
  if (isInactiveIdpProfile(detail.profile || {})) return null;
  return selectIdpFocus(detail, selectedId);
}

function getPlayerPhotoUrl(profile = {}) {
  return playerPortraitUrl(profile, normalizeText(
    profile.photoUrl
      || profile.photo_url
      || profile.imageUrl
      || profile.image_url
      || profile.profileImageUrl
      || profile.profile_image_url,
    ""
  ));
}

export function renderPlayerHeaderMark(profile = {}) {
  const playerName = normalizeText(profile.playerName || profile.name, "Player");
  const photoUrl = getPlayerPhotoUrl(profile);
  const initials = initialsFromName(playerName, "P");
  return `
    <span class="idp-team-mark idp-player-profile-mark${photoUrl ? " has-photo" : " is-initials"}" aria-label="${escapeHtml(`${playerName} profile image`)}">
      ${photoUrl
        ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="lazy" onerror="this.hidden=true;this.closest('.idp-player-profile-mark')?.classList.remove('has-photo');this.closest('.idp-player-profile-mark')?.classList.add('is-initials');">`
        : ""}
      <strong class="idp-player-profile-mark-initials">${escapeHtml(initials)}</strong>
    </span>
  `;
}

export function renderOverviewPlayerAvatar(profile = {}) {
  const playerName = normalizeText(profile.playerName || profile.name, "Player");
  const photoUrl = getPlayerPhotoUrl(profile);
  const initials = initialsFromName(playerName, "P");
  return `
    <span class="idp-player-avatar${photoUrl ? " has-photo" : " is-initials"}" aria-label="${escapeHtml(`${playerName} profile image`)}">
      ${photoUrl
        ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="lazy" onerror="this.hidden=true;this.closest('.idp-player-avatar')?.classList.remove('has-photo');this.closest('.idp-player-avatar')?.classList.add('is-initials');">`
        : ""}
      <strong>${escapeHtml(initials)}</strong>
    </span>
  `;
}

export function profilePositionLabel(profile = {}) {
  const position = normalizeText(profile.position);
  const role = normalizeText(profile.role);
  if (!position || !role) return position || role || "Squad";
  const positionKey = position.toLowerCase();
  const roleKey = role.toLowerCase();
  if (positionKey === roleKey || (positionKey === "goalkeeper" && roleKey === "gk")) return position;
  return `${position} / ${role}`;
}

const observationDateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", timeZone: "UTC",
});

export function renderObservationDate(value = "") {
  const original = normalizeText(value, "");
  const calendarDate = original.slice(0, 10);
  const date = new Date(`${calendarDate}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== calendarDate) {
    return `<time>${escapeHtml(original || "--")}</time>`;
  }
  return `<time datetime="${calendarDate}">${observationDateFormatter.format(date)}</time>`;
}

export function daysUntil(value = "") {
  const text = normalizeText(value, "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const target = new Date(`${text}T00:00:00Z`);
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return Math.ceil((target.getTime() - today.getTime()) / 86400000);
}

export function upcomingReviewLabel(remaining) {
  if (remaining === null || remaining > 7) return "";
  if (remaining < 0) return "Review overdue";
  if (remaining === 0) return "Review today";
  if (remaining === 1) return "Review tomorrow";
  return `Review in ${remaining} days`;
}

export function newestFirst(items = [], dateKeys = "createdAt") {
  const keys = [...new Set([...(Array.isArray(dateKeys) ? dateKeys : [dateKeys]), "createdAt"].filter(Boolean))];
  const itemDate = (item = {}) => keys.map((key) => item[key]).find(Boolean) || "";
  return [...(Array.isArray(items) ? items : [])]
    .filter(Boolean)
    .sort((a, b) => String(itemDate(b)).localeCompare(String(itemDate(a))));
}

export function renderWorkflowMore(items = [], renderItem = () => "") {
  if (!items.length) return "";
  return `
    <details class="idp-workflow-more">
      <summary>
        <span>Show more</span>
        <strong>${escapeHtml(String(items.length))}</strong>
      </summary>
      <div class="idp-workflow-more-list">
        ${items.map(renderItem).join("")}
      </div>
    </details>
  `;
}

export function getDocument(activeRuntime = {}) {
  return activeRuntime?.context?.win?.document || globalThis.document || null;
}
