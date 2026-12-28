const { createHash } = require("node:crypto");
const { enrichClipBankItems } = require("./idp-clip-bank-metadata.js");
const { staffContext } = require("./home-staff-context.js");
const { readTrainingSource, idp, scopedRows } = require("./idp-training-source.js");
const { normalizeUuid, normalizeText, normalizeNote, buildTeamParams, patchRows, insertRow } = require("./idp-database-core.js");
const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");

const ratings = ["Needs More Work", "Improving", "Consistent"];
const delivered = new Set(["completed", "missed"]);
const conflict = () => ({ status: 409, payload: { reason: "This session or focus changed. Check the latest Player Board." } });
const invalid = reason => ({ status: 400, payload: { reason } });
const fail = () => ({ status: 503, payload: { reason: "IDP training is temporarily unavailable. Try again." } });
const signature = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function contextLabel(days, date) {
  const day = days?.[date];
  if (!day) return "";
  const labels = [day.mainFocus, day.subPhases, day.miniGamePrinciples].flat().filter(x =>
    typeof x === "string" && x.trim() && x.length <= 120);
  return normalizeText([...new Set(labels)].join(" · "), 180);
}

function exerciseOptions(source, profile, exercises, library) {
  const player = source.squad.get(profile.player_id);
  const choices = [];
  for (const level of ["main", "secondary"]) {
    const focus = source.focuses.find(f => f.profile_id === profile.id && f.player_id === profile.player_id && f.focus_level === level);
    if (!focus) continue;
    const saved = focus.metadata?.game_model_action;
    const action = source.actions.get(saved?.actionId);
    if (saved && !action?.positionIds?.includes(saved.positionId)) continue;
    const skillId = focus.metadata?.technical_skill_id || "";
    // Conditional skills only qualify when explicitly chosen by the coach.
    const linked = action && { ...saved, title: action.title,
      technicalSkillIds: skillId ? action.technicalSkillIds : action.directIds };
    const cards = exercises({
      focus: { ...focus, gameModelAction: linked }, skillId, library,
      position: player.position || profile.position_label, role: player.primaryRole || profile.role_label,
    });
    for (const card of cards) choices.push({ card, focus, action: linked?.title || "",
      contentVersion: card.sourceType === "individual" || (card.libraryExerciseId && library) ? signature(card) : "" });
  }
  return choices;
}

function previousBlock(b) {
  return { date: b.training_on, title: b.exercise_title, minutes: b.actual_minutes,
    rating: b.rating, note: b.coaching_note, measurement: b.measurement, clipId: b.clip_id, skillId: b.skill_id };
}

// An approval belongs to the selected practice, not to other alternatives,
// folder membership or unrelated edits in the team library.
function approvedSchedule(schedule, choice) {
  return choice?.contentVersion ? signature([schedule, choice.contentVersion]) : schedule;
}

function suggestion(source, profile, event, choices, skills) {
  const playerId = profile.player_id;
  const schedule = signature([event.date, event.start, event.end, event.playerIds]);
  const saved = source.blocks.find(b => b.player_id === playerId && b.activity_id === event.activityId);
  const duration = event.endMs && event.startMs ? (event.endMs - event.startMs) / 60000 : Infinity;
  const possible = choices.filter(c => c.card.minutes <= duration);
  if (!possible.length) return null;
  const current = possible.find(c => c.card.id === saved?.exercise_id && c.focus.id === saved.focus_id);
  const matches = current && saved.schedule_version === approvedSchedule(schedule, current)
    && current.focus.row_version === saved.focus_version;
  // A logged session is historical evidence even if staff later change the focus.
  if (saved && delivered.has(saved.status) && !matches) return null;
  const status = matches || (saved?.status === "removed" && saved.schedule_version === schedule) ? saved.status : "pending";
  if (event.stage === "review" && !["approved","completed","missed"].includes(status)) return null;
  const selected = (current || possible[0]);
  const { card, focus, action } = selected;
  const player = source.squad.get(playerId);
  const dates = [playerId, player.medicalPlayerId].filter(Boolean).map(key => source.participation?.get(event.date + "/" + key));
  const availability = dates.includes("hold") || !source.participation ? "hold" : dates.includes("full") ? "full" : "check";
  const history = source.blocks.filter(b => b.player_id === playerId && b.status === "completed" && b.skill_id === card.skillId &&
    b.activity_id !== event.activityId && b.training_on <= event.date);
  const version = signature([event.activityId, schedule, profile.id, profile.primary_owner_id, saved?.row_version,
    possible.map(c => [c.focus.id, c.focus.row_version, c.card.id, c.contentVersion]), availability]);
  return {
    playerId, activityId: event.activityId, version, date: event.date, time: event.start, endMs: event.endMs, stage: event.stage,
    status, availability, theme: contextLabel(source.days, event.date), action, focus: focus.title,
    focusId: focus.id, level: focus.focus_level, reviewDate: focus.review_date, skill: skills.get(card.skillId), card,
    alternatives: possible.map(c => ({ id: c.card.id, focusId: c.focus.id, focus: c.focus.title,
      title: c.card.title, minutes: c.card.minutes, skill: skills.get(c.card.skillId) })),
    previous: history[0] && previousBlock(history[0]),
    review: status === "completed" ? previousBlock(saved) : null,
    _save: { profile, schedule, saved, possible },
  };
}

async function trainingBoards(source) {
  if (!source) return [];
  const [{ idpTrainingExercises }, { gameModelTechnicalSkills }] = await Promise.all([
    import("../../src/modules/idp/idp-training-exercises.mjs"),
    import("../../src/modules/game-model/technical-skills.mjs"),
  ]);
  const skills = new Map(gameModelTechnicalSkills.map(s => [s.id, s.title]));
  const rows = [];
  let library;
  for (const profile of source.people) {
    const activities = source.activities.filter(a => !a.playerIds || a.playerIds.includes(profile.player_id));
    if (!activities.length) continue;
    let choices = exerciseOptions(source, profile, idpTrainingExercises, library);
    if (!library && source.loadLibrary && choices.some(c => c.card.libraryExerciseId)) {
      library = await source.loadLibrary();
      choices = exerciseOptions(source, profile, idpTrainingExercises, library);
    }
    for (const activity of activities) {
      const row = suggestion(source, profile, activity, choices, skills);
      if (row) rows.push(row);
    }
  }
  return rows;
}

async function listPendingIdpBoard(ctx, playerIds) {
  if (!playerIds?.length) return [];
  const rows = await trainingBoards(await readTrainingSource(ctx, playerIds));
  return rows.filter(r => r.status === "pending" && r.availability !== "hold")
    .map(({ playerId, date, time, endMs, activityId }) => ({ playerId, date, time, endMs, activityId }));
}

async function recentTraining(source, playerId) {
  const profile = source?.people.find(p => p.player_id === playerId);
  if (!profile) return [];
  const blocks = source.blocks.filter(b => b.player_id === playerId && b.profile_id === profile.id && delivered.has(b.status));
  if (!blocks.length) return [];
  const { gameModelTechnicalSkills } = await import("../../src/modules/game-model/technical-skills.mjs");
  const skills = new Map(gameModelTechnicalSkills.map(s => [s.id, s.title]));
  return blocks.map(b => ({
    status: b.status, date: b.training_on, title: b.exercise_title, skill: skills.get(b.skill_id),
    minutes: b.actual_minutes, rating: b.rating, measurement: b.measurement, note: b.coaching_note,
  }));
}

function publicBoard(row, playerId, canManage) {
  const { _save, ...safe } = row;
  if (row.playerId === playerId) return { ...safe, canManage };
  const { status, availability, date, time, card } = row;
  return { playerId: row.playerId, status, date, time, minutes: card.minutes, actualMinutes: row.review?.minutes,
    available: availability !== "hold" };
}

async function decide(row, body, actor, io) {
  const { profile, schedule, saved, possible } = row._save;
  const { status, version, stage } = row;
  if (body.version !== version) return conflict();
  const next = body.decision;
  const allowed = {
    pending: ["changed","approved","removed"], changed: ["changed","approved","removed"],
    approved: ["changed","removed","completed","missed"], removed: ["changed"],
    completed: ["completed"], missed: [],
  };
  if (!allowed[status]?.includes(next) || (stage === "plan" && delivered.has(next)) ||
      (stage === "review" && !delivered.has(next))) return conflict();
  if (next === "approved" && (row.availability === "hold" || body.confirmed !== true)) {
    return invalid("Check availability, restrictions, staff and time before approving.");
  }
  const choice = possible.find(c => c.card.id === body.exerciseId && c.focus.id === body.focusId);
  if (!choice || (next !== "changed" && (row.card.id !== body.exerciseId || row.focusId !== body.focusId))) return conflict();
  const { focus, card } = choice;
  const patch = {
    schedule_version: next === "removed" ? schedule : approvedSchedule(schedule, choice),
    training_on: row.date, focus_id: focus.id, focus_version: focus.row_version,
    exercise_id: card.id, exercise_title: card.title, skill_id: card.skillId, planned_minutes: card.minutes,
    updated_by: actor.id, status: next,
  };
  if (next === "completed") {
    const actual = body.actualMinutes ?? card.minutes;
    if (!Number.isInteger(actual) || actual < 1 || actual > card.minutes || (body.rating && !ratings.includes(body.rating))) {
      return invalid("Check the minutes and optional evaluation.");
    }
    if (body.clipId) {
      const clip = normalizeUuid(body.clipId);
      const clips = clip && await io.scopedRows("idp_clip_bank_items", "*", {
        player_id: "eq." + row.playerId, profile_id: "eq." + profile.id, id: "eq." + clip, deleted_at: "is.null", status: "not.in.(Hidden,Archived)",
      }, 1);
      const item = clips?.length && (await enrichClipBankItems(clips, { ...idp, actorId: actor.id }))[0];
      if (!item || !["Positive","Development"].includes(item.metadata?.idp_clip_classification?.outcome ?? item.outcome)) return invalid("Choose a Plus or Development clip for this player.");
    }
    Object.assign(patch, { actual_minutes: actual, rating: body.rating || null, coaching_note: normalizeNote(body.note, 500) || null,
      measurement: normalizeText(body.measurement, 180) || null, clip_id: body.clipId || null });
  }
  const where = buildTeamParams(idp);
  const key = { player_id: row.playerId, profile_id: profile.id, activity_id: row.activityId };
  let result;
  if (saved) {
    for (const [k, v] of Object.entries({ ...key, id: saved.id, row_version: saved.row_version })) where.set(k, "eq." + v);
    result = await io.patchRows("idp_training_blocks", where, patch);
  } else {
    result = await io.insertRow("idp_training_blocks", { ...key, ...patch, organization_id: idp.organizationId,
      team_id: idp.teamId, created_by: actor.id });
  }
  if ((!result.ok && result.status === 409) || (result.ok && !result.payload?.[0])) return conflict();
  if (!result.ok) return fail();
  return { status: 200, payload: { ok: true, status: next } };
}

async function handleTraining({ actor, query, body }, services = {}) {
  const io = { staffContext, readTrainingSource, scopedRows, insertRow, patchRows, ...services };
  const deny = { status: 403, payload: { reason: "IDP coaching access required." } };
  const playerId = query.get("playerId") || "";
  if (playerId.length > 160 || (body !== undefined && (!playerId || !body || typeof body !== "object"))) return invalid("Select a player.");
  if (!hasModulePermission(actor, "idp", body === undefined ? "read" : "write")) return deny;
  try {
    const ctx = await io.staffContext(actor, idp.teamId);
    if (!ctx?.canView?.("idp") || !ctx.canView("schedule") || !ctx.canView("player-profiles")) return deny;
    const source = await io.readTrainingSource(ctx, undefined, playerId);
    const rows = await trainingBoards(source);
    const canManage = row => ctx.canEdit?.("idp") === true && (["admin","club-admin","team-admin"].includes(actor.role) ||
      (actor.role === "coach" && row._save.profile.primary_owner_id?.toLowerCase() === actor.id.toLowerCase()));
    if (body === undefined) return { status: 200, payload: {
      ok: true, ...(playerId ? { recent: await recentTraining(source, playerId) } : {}),
      rows: rows.filter(r => !playerId || r.playerId === playerId).map(r => publicBoard(r, playerId, canManage(r))),
    } };
    const row = rows.find(r => r.playerId === playerId && r.activityId === body.activityId);
    if (!row) return conflict();
    if (!canManage(row)) return deny;
    return await decide(row, body, actor, io);
  } catch { return fail(); }
}
module.exports = { handleTraining, listPendingIdpBoard, trainingBoards };
