// Public demonstrations checked against publisher indexes on 2026-12-02.
// Links/posters only: no copied video, autoplay, patient identifiers or referrer.
const ucsf = "UCSF Sports Medicine";
const ankle = "https://sportsrehab.ucsf.edu/footankle";
const knee = "https://sportsrehab.ucsf.edu/knee";
const hamstring = "https://sportsrehab.ucsf.edu/hamstring";

export const medicalExerciseDemonstrations = Object.freeze({
  "adductor-squeeze-isometric": { videoId: "g3siHvGGUoE", title: "Ball / pillow knee squeeze", source: ucsf, sourceUrl: knee },
  "ankle-inversion-eversion-strength": { videoId: "OJ1dKIMCVww", title: "Resisted ankle movement", source: ucsf, sourceUrl: ankle },
  "heavy-calf-raise-progression": { videoId: "YRIG7yHxOqw", title: "Single-leg calf raise: movement example", source: ucsf, sourceUrl: ankle },
  "nordic-hamstring-progression": { videoId: "-QdT0ZR50nw", title: "Nordic hamstring curl", source: "University of Calgary", sourceUrl: "https://www.ucalgary.ca/shred-injuries/all-sports/football/nordic-hamstring-curl" },
  "single-leg-step-down-control": { videoId: "Pivfr1P-_qc", title: "Step-down variation", source: ucsf, sourceUrl: knee },
  "slider-hamstring-curl": { videoId: "JGgTgE0JhB0", title: "Hamstring sliders", source: ucsf, sourceUrl: hamstring },
  "romanian-deadlift-hip-hinge": { videoId: "wMWyKmLESYo", title: "Single-leg RDL variation", source: ucsf, sourceUrl: hamstring },
  "foot-intrinsic-short-foot": { videoId: "o9uOZ-Fbojs", title: "Foot doming", source: ucsf, sourceUrl: ankle },
  "quad-isometric-knee-extension": { videoId: "e37CaB2nvBY", title: "Quadriceps contraction: movement example", source: ucsf, sourceUrl: knee },
  "single-leg-balance-perturbation": { videoId: "2cBJznvQtoY", title: "Single-leg balance: base movement", source: ucsf, sourceUrl: ankle },
});

export function getMedicalExerciseDemonstration(exercise = {}) {
  return medicalExerciseDemonstrations[exercise.id] || null;
}

// Catalogue search previously inferred "knee" from the football demand of this foot exercise.
export function getMedicalExerciseBodyAreas(exercise = {}) {
  const areas = {
    "foot-intrinsic-short-foot": ["foot"],
    "quad-isometric-knee-extension": ["knee", "anterior thigh"],
    "ankle-inversion-eversion-strength": ["ankle"],
    "single-leg-step-down-control": ["knee"],
  };
  return areas[exercise.id] || exercise.bodyRegions || [];
}

export function renderMedicalExerciseMedia(exercise, escapeHtml) {
  const media = getMedicalExerciseDemonstration(exercise);
  if (!media) return `<div class="medical-exercise-media-empty"><span>Clinical exercise</span><small>No demonstration linked</small></div>`;
  return `<a class="medical-exercise-media" href="https://www.youtube.com/watch?v=${media.videoId}" target="_blank" rel="noopener noreferrer" aria-label="Watch ${escapeHtml(media.title)} on YouTube (opens in a new tab)">
<img src="https://i.ytimg.com/vi/${media.videoId}/hqdefault.jpg" alt="${escapeHtml(media.title)} video preview" width="480" height="360" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
<span class="medical-exercise-play" aria-hidden="true"></span><span class="medical-exercise-media-caption">Watch demonstration</span>
</a>`;
}
