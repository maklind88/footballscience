const line = exercise => [exercise.title, exercise.phase, exercise.dose, exercise.focusArea, exercise.detail].filter(Boolean).join(" | ");
export { line as medicalProgramExerciseLine };

// Preserve the existing board and tracker contract when an exercise is edited.
export function updateMedicalProgramExercise(board, plan, exercise, editingId = "") {
  const previous = editingId ? board.exercises.find(item => item.id === editingId) : null;
  if (editingId && !previous) return null;
  const next = previous ? { ...previous, ...exercise, id: previous.id, createdAt: previous.createdAt } : exercise;
  const exercises = previous ? board.exercises.map(item => item.id === previous.id ? next : item) : [...board.exercises, next];
  const current = Array.isArray(plan.rtpProgramExercises) ? plan.rtpProgramExercises : [];
  const nextLine = line(next);
  const oldLine = previous && line(previous);
  const lines = current.map(item => oldLine && item === oldLine ? nextLine : item);
  return { board: { ...board, exercises }, values: { rtpProgramExercises: lines.includes(nextLine) ? lines : [...lines, nextLine] } };
}
