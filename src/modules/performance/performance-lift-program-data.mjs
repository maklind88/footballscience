import { decodeSource } from "./performance-intake.mjs";
import { maxExercises, newExercise } from "./performance-lift-data.mjs";
import { youtubeId } from "./performance-lift-media.mjs";

export const programCsv = "Exercise,Sets,Reps,Load,Rest,Coaching cue,YouTube\r\n";
const columns = programCsv.trim().toLowerCase().split(",");
export const filledRows = editor => editor.exercises.filter(({ id, ...fields }) =>
  Object.values(fields).some(Boolean) || fields.link !== undefined);

export function parseProgram(raw, fileName) {
  if (raw.trimStart().startsWith("[") || raw.includes("\uFFFD")) throw Error("Use the UTF-8 CSV template.");
  const { rows, headers } = decodeSource(raw);
  const names = headers.map(h => h.toLowerCase());
  if (new Set(names).size !== names.length || !columns.slice(0, 3).every(key => names.includes(key))
      || names.some(key => !columns.includes(key))) throw Error("Use Exercise, Sets and Reps and the optional columns in the template.");
  if (rows.length > maxExercises) throw Error(`Use up to ${maxExercises} exercises per program.`);
  const exercises = rows.map((source, index) => {
    const [name, sets, reps, load, rest, note, link] = columns.map(key => source[headers[names.indexOf(key)]] || "");
    const fail = message => { throw Error(`Exercise ${index + 1} · ${message}`); };
    if (!name || !reps || !/^[1-9]\d?$/.test(sets)) fail("Enter an exercise, 1–99 sets and reps.");
    if (name.length > 100 || note.length > 500 || [reps, load, rest].some(value => value.length > 40)
        || [name, reps, load, rest, note].some(value => /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))) fail("Check text and field lengths.");
    if (link && !youtubeId(link)) fail("Check the YouTube link.");
    return { ...newExercise(), name, sets: Number(sets), reps, load, rest, note,
      ...(link && { media: { kind: "youtube", id: youtubeId(link) } }) };
  });
  return { csvTitle: fileName.replace(/\.csv$/i, "").trim().slice(0, 100), exercises };
}

// Names only. Staff set the dosage for their player or use their own saved versions.
export const startingExercises = [
  "Back squat", "Bench press", "Bulgarian split squat", "Calf raise", "Copenhagen plank",
  "Deadlift", "Dumbbell row", "Hip thrust", "Nordic hamstring curl", "Pallof press",
  "Pull-up", "Romanian deadlift", "Single-leg bridge", "Split squat", "Step up", "Trap bar deadlift",
];
