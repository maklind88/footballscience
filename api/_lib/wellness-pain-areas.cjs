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

function normalizePainAreas(areas) {
  if (!Array.isArray(areas) || areas.length < 1 || areas.length > Object.keys(wellnessPainAreaLabels).length ||
      new Set(areas).size !== areas.length ||
      areas.some((area) => typeof area !== "string" || !Object.hasOwn(wellnessPainAreaLabels, area))) return null;
  return [...areas].sort();
}

module.exports = { normalizePainAreas, wellnessPainAreaLabels };
