const centralAreas = {
  head: "Head", neck: "Neck", chest: "Chest", abdomen: "Abdomen",
  "upper-back": "Upper back", "lower-back": "Lower back",
};
const sidedAreas = [
  "shoulder", "upper-arm", "elbow", "forearm", "wrist", "hand", "hip", "groin",
  "quadriceps", "knee", "shin", "ankle", "foot", "glute", "hamstring",
  "back-of-knee", "calf", "heel",
];

const wellnessPainAreaLabels = Object.freeze({
  ...centralAreas,
  ...Object.fromEntries(["Left", "Right"].flatMap((side) => sidedAreas.map((region) => [
    `${side.toLowerCase()}-${region}`, `${side} ${region.replaceAll("-", " ")}`,
  ]))),
});

const performancePainAreaLabels = Object.freeze({
  ...wellnessPainAreaLabels, "left-thigh": "Left thigh", "right-thigh": "Right thigh",
});

function normalizeAreas(areas, labels) {
  if (!Array.isArray(areas) || areas.length < 1 || areas.length > Object.keys(labels).length ||
      new Set(areas).size !== areas.length ||
      areas.some((area) => typeof area !== "string" || !Object.hasOwn(labels, area))) return null;
  return [...areas].sort();
}

const normalizePainAreas = (areas) => normalizeAreas(areas, wellnessPainAreaLabels);
const normalizePerformancePainAreas = (areas) => normalizeAreas(areas, performancePainAreaLabels);

module.exports = { normalizePainAreas, wellnessPainAreaLabels, normalizePerformancePainAreas, performancePainAreaLabels };
