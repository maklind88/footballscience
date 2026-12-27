// Public demonstrations checked against publisher indexes on 2026-12-02.
// Posters are public; the external player is loaded only after an explicit click.
import { additionalMedicalDemonstrations, medicalIndividualProtocols } from "./medical-exercise-demonstration-additions.mjs";
const ucsf = "UCSF Sports Medicine";
const ankle = "https://sportsrehab.ucsf.edu/footankle";
const knee = "https://sportsrehab.ucsf.edu/knee";
const hamstring = "https://sportsrehab.ucsf.edu/hamstring";

export const medicalExerciseDemonstrations = Object.freeze({
  ...additionalMedicalDemonstrations,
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

// Display anatomy must not be inferred from unrelated words in a football demand.
export function getMedicalExerciseBodyAreas(exercise = {}) {
  const areas = {
    "foot-intrinsic-short-foot": ["foot"],
    "quad-isometric-knee-extension": ["knee", "anterior thigh"],
    "ankle-inversion-eversion-strength": ["ankle"],
    "single-leg-step-down-control": ["knee"],
    "achilles-energy-storage-hop": ["calf", "ankle"],
    "pogo-ankle-stiffness": ["calf", "ankle"],
    "toe-mtp-extension-loading": ["foot"],
    "tibialis-raise-dorsiflexion-control": ["ankle", "lower leg"],
    "rectus-femoris-lengthened-lunge": ["anterior thigh", "hip"],
    "cervical-isometric-control": ["neck"],
    "thoracic-mobility-rotation-breathing": ["thoracic spine"],
    "anti-rotation-press": ["trunk"],
    "hip-abductor-side-plank-control": ["hip", "trunk"],
    "rotator-cuff-external-rotation": ["shoulder"],
    "finger-thumb-tendon-glide-grip": ["hand"],
    "wrist-hand-grip-loading": ["wrist", "hand"],
  };
  return areas[exercise.id] || exercise.bodyRegions || [];
}

export function renderMedicalExerciseMedia(exercise, escapeHtml, { detail = false, inlineId = "" } = {}) {
  const media = getMedicalExerciseDemonstration(exercise);
  if (!media) return `<div class="medical-exercise-media-empty"><span>${medicalIndividualProtocols[exercise.id] ? "Individual clinical plan" : "Demonstration pending review"}</span><small>${escapeHtml(medicalIndividualProtocols[exercise.id] || "No verified movement demonstration linked yet.")}</small></div>`;
  const disclosure = inlineId ? ` aria-expanded="false" aria-controls="${escapeHtml(inlineId)}"` : "";
  return `<button type="button" class="medical-exercise-media" data-medical-exercise-${detail ? "play" : "watch"}="${escapeHtml(exercise.id)}" aria-label="Watch ${escapeHtml(media.title)}"${disclosure}>
<img src="https://i.ytimg.com/vi/${media.videoId}/hqdefault.jpg" alt="${escapeHtml(media.title)} video preview" width="480" height="360" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
<span class="medical-exercise-play" aria-hidden="true"></span><span class="medical-exercise-media-caption">Watch demonstration</span>
</button>`;
}

export function renderMedicalExercisePlayer(exercise, escapeHtml, origin = "https://footballscience.xyz") {
  const media = exercise?.rehabVideoId
    ? { videoId: exercise.rehabVideoId, title: exercise.name }
    : getMedicalExerciseDemonstration(exercise);
  if (!media || !/^[a-zA-Z0-9_-]{11}$/.test(media.videoId)) return "";
  const pageOrigin = new URL(origin).origin;
  const button = (action, label, icon) => `<button type="button" data-medical-video-action="${action}" aria-label="${label}" title="${label}" disabled><img src="/src/modules/medical/icons/${icon}.svg" width="20" height="20" alt="" /></button>`;
  return `<iframe class="medical-exercise-video" data-medical-exercise-video title="${escapeHtml(media.title)}" src="https://www.youtube-nocookie.com/embed/${media.videoId}?playsinline=1&amp;autoplay=0&amp;controls=0&amp;enablejsapi=1&amp;rel=0&amp;origin=${encodeURIComponent(pageOrigin)}" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
<div class="medical-video-controls" data-medical-video-controls role="group" aria-label="Video controls">${button("play", "Play video", "play")}${button("stop", "Stop video", "square")}${button("sound", "Mute video", "volume-2")}</div>
<p class="medical-video-status" data-medical-video-status role="status">Loading video...</p><button type="button" data-medical-video-retry hidden>Retry video</button>`;
}
