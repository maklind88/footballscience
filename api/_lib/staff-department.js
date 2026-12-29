const { departmentKey, validDepartmentKey } = require("../../src/core/staff-workspace-policy.cjs");

const clean = value => typeof value === "string" ? value.trim() : "";
const verifiedAdmin = actor => actor?.role === "admin" && actor.appMetadataRole === "admin" &&
  actor.status === "active" && !actor.playerOnly && !actor.staffIdentityUnknown;

// Absent means a legacy account, eligible only through its reviewed ID.
// An invalid or cleared claim must never reactivate an old roster assignment.
function staffDepartmentFields(metadata, display) {
  if (!Object.hasOwn(metadata, "fs_staff_department") || metadata.role === "player-portal") return {};
  const key = metadata.fs_staff_department;
  if (!validDepartmentKey(key)) return { staffDepartment: "", department: "" };
  const [organizationId, clubId, teamId, department] = JSON.parse(key);
  // Preserve equivalent legacy team IDs and the original capitalization, but
  // never take the department or team from a conflicting editable profile.
  const scopeMatches = departmentKey({ organizationId, clubId: display.clubId, teamId: display.teamId, department }) === key;
  const labelMatches = departmentKey({ organizationId, clubId, teamId, department: display.department }) === key;
  return {
    staffDepartment: key,
    ...(organizationId && { organizationId }),
    ...(!scopeMatches && { clubId, teamId }),
    ...(!labelMatches && { department }),
  };
}

function departmentChange(actor, body, target) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { status: 400, reason: "Invalid staff profile." };
  const explicit = body?.assignStaffDepartment === true;
  const denied = { status: 403, reason: "A platform administrator must assign staff departments." };
  const invalid = { status: 400, reason: "Choose a valid team and staff department." };
  if (!verifiedAdmin(actor) || (target && actor.id === target.id) || target?.playerOnly) {
    return explicit ? denied : {};
  }
  const fields = ["clubId", "teamId", "department"];
  const submitted = fields.filter(field => Object.hasOwn(body, field));
  if (!submitted.length) return explicit ? invalid : {};
  if (submitted.some(field => typeof body[field] !== "string")) return invalid;
  const known = validDepartmentKey(target?.staffDepartment) ? JSON.parse(target.staffDepartment) : [];
  if (target && !explicit) {
    // Legacy forms send unchanged profile fields (and sometimes alternate
    // IDs). Never infer a grant from this. Detach a reviewed legacy account
    // only on a real move, so an old member list cannot retain its access.
    const fieldsOf = (patch = {}) => ({
      clubId: patch.clubId ?? target.clubId, teamId: patch.teamId ?? target.teamId,
      department: patch.department ?? target.department, organizationId: target.organizationId,
    });
    if (departmentKey(fieldsOf()) === departmentKey(fieldsOf(body))) return {};
    if (!known.length) return { assignment: "" };
  }
  const [organizationId = "", oldClub, oldTeam, oldDepartment] = known;
  const department = clean(body.department ?? oldDepartment);
  const teamId = clean(body.teamId ?? oldTeam);
  const clubId = clean(body.clubId ?? oldClub);
  // A legacy transfer without a complete assignment must detach any old
  // ID-based group, never copy missing fields from writable metadata.
  if (!department || !teamId || (!known.length && !Object.hasOwn(body, "clubId"))) {
    if (explicit && department) return invalid;
    return { assignment: "" };
  }
  const assignment = departmentKey({ organizationId, clubId, teamId, department });
  return validDepartmentKey(assignment) ? { assignment } : invalid;
}

// Authorizing a delegated change to an assigned account needs a trusted
// scope on both sides. Matching editable team names or profile IDs cannot
// substitute for the server-owned assignments.
function delegatedScope(actor, target) {
  if (target.staffDepartment === undefined) return undefined;
  if (!validDepartmentKey(actor.staffDepartment) || !validDepartmentKey(target.staffDepartment)) return false;
  const [org, club, team] = JSON.parse(actor.staffDepartment);
  const [otherOrg, otherClub, otherTeam] = JSON.parse(target.staffDepartment);
  if (org !== otherOrg || !club || club !== otherClub) return false;
  return actor.role === "club-admin" || (actor.role === "team-admin" && team === otherTeam);
}

module.exports = { departmentChange, delegatedScope, staffDepartmentFields };
