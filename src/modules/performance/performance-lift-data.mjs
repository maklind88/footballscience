import { isValidDate, weekDates } from "./performance-overview.mjs";

export const maxExercises = 24;

export function newExercise() {
  return { id: crypto.randomUUID(), name: "", sets: "", reps: "", load: "", rest: "", note: "" };
}

export function createEditor(session, copy = false) {
  if (!session) return { exercises: [newExercise()] };
  const exercises = session.exercises.map(({ id, name, sets, reps, load, rest, note, media }) =>
    ({ id: copy ? crypto.randomUUID() : id, name, sets, reps, load, rest, note,
      ...(media && { media, origin: session.programId ? { programId: session.programId, exerciseId: id }
        : { playerId: session.playerId, day: session.day, revision: session.revision, exerciseId: id } }),
    }));
  return { exercises };
}

export function canEdit({ day, data, saved }) {
  return day >= data.today && !["published", "archived"].includes(saved?.status) && !saved?.exercises.some(item => item.done);
}

export function liftPayload({ playerId, day, saved, editor }, action) {
  const address = { action, playerId, day, revision: saved?.revision || 0 };
  if (action === "withdraw" || action === "archive") return address;
  const exercises = editor.exercises.map(({ id, name, sets, reps, load, rest, note, media }) => ({
    id, name: name.trim(), sets: Number(sets), reps: reps.trim(),
    load: load.trim(), rest: rest.trim(), note: note.trim(), ...(media && { media }),
  }));
  if (action === "save-program") return { action, title: editor.title.trim(), exercises };
  // Preserve existing session text only on its own player/day. Copies start with no private note.
  return { ...address, title: saved?.title || editor.title || "Strength training", note: saved?.note ?? "", exercises };
}

function validWeek(data, week) {
  if (!data?.ok || data.week !== week || !isValidDate(data.today) ||
    !Array.isArray(data.players) || !Array.isArray(data.sessions)) return false;
  const days = weekDates(week);
  const players = new Set(data.players.map(p => p?.id));
  if (players.size !== data.players.length || !data.players.every(p =>
    typeof p?.id === "string" && p.id && typeof p.name === "string" && p.name)) return false;
  const seen = new Set();
  return data.sessions.every(session => {
    const key = JSON.stringify([session?.playerId, session?.day]);
    if (seen.has(key) || !players.has(session?.playerId) || !days.includes(session.day)) return false;
    seen.add(key);
    return ["published", "draft", "withdrawn", "archived"].includes(session.status) &&
      Number.isSafeInteger(session.revision) && session.revision > 0 &&
      typeof session.title === "string" && typeof session.note === "string" &&
      Array.isArray(session.exercises) && session.exercises.length > 0 && session.exercises.length <= maxExercises &&
      session.exercises.every(item => Number.isInteger(item?.sets) && typeof item.done === "boolean" &&
        ["id", "name", "reps", "load", "rest", "note"].every(key => typeof item[key] === "string"));
  });
}

export async function liftRequest(week, token, signal, body, program) {
  if (!token) throw Object.assign(new Error(), { status: 401 });
  const params = new URLSearchParams({ view: "lift", week });
  if (program) params.set("program", program);
  const response = await fetch(`/api/performance-load-plan?${params}`, {
    cache: "no-store", method: body ? "POST" : "GET",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok) {
    const reason = [400, 409, 422].includes(response.status) && typeof data?.reason === "string" ? data.reason : "";
    throw Object.assign(new Error(), { status: response.status, reason });
  }
  return data;
}

export async function requestLift(week, token, signal, body) {
  const data = await liftRequest(week, token, signal, body);
  if (!validWeek(data, week)) throw new Error();
  if (body) {
    const saved = data.sessions.find(row => row.day === body.day && row.playerId === body.playerId);
    const status = { draft: "draft", publish: "published", withdraw: "withdrawn", archive: "archived" }[body.action];
    if (saved?.status !== status || saved.revision <= body.revision) throw new Error();
  }
  return data;
}
