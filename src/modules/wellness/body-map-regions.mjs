// Landmarks refer to MakeHuman orthographic renders, 344 × 640 units.
// Left and right always refer to the player's own body.
const width = 344;
const height = 640;
export const bodyViews = Object.freeze({ front: "Front", back: "Back", left: "Left side", right: "Right side" });

const central = {
  head: "Head", neck: "Neck", chest: "Chest", abdomen: "Abdomen",
  "upper-back": "Upper back", "lower-back": "Lower back",
};
const paired = {
  shoulder: "shoulder", "upper-arm": "upper arm", elbow: "elbow", forearm: "forearm", wrist: "wrist", hand: "hand",
  hip: "hip", groin: "groin", quadriceps: "quadriceps", knee: "knee", shin: "shin", ankle: "ankle", foot: "foot",
  glute: "glute", hamstring: "hamstring", "back-of-knee": "back of knee", calf: "calf", heel: "heel",
  achilles: "Achilles tendon", "inner-ankle": "inner ankle", "outer-ankle": "outer ankle", "hip-flexor": "hip flexor",
  "outer-thigh": "outer thigh", "inner-thigh": "inner thigh", "patellar-tendon": "patellar tendon",
  "inner-knee": "inner knee", "outer-knee": "outer knee", "upper-trapezius": "upper trapezius",
};

export const regionNames = Object.freeze({
  ...central,
  ...Object.fromEntries(["left", "right"].flatMap(side => Object.entries(paired).map(([id, name]) => [
    `${side}-${id}`, `${side === "left" ? "Left" : "Right"} ${name}`,
  ]))),
});

const frontCore = {
  head: [172, 89, 35, 37], neck: [172, 128, 28, 19],
  chest: [172, 182, 58, 39], abdomen: [172, 233, 50, 29],
};
const backCore = {
  head: frontCore.head, neck: frontCore.neck,
  "upper-back": [172, 177, 57, 38], "lower-back": [172, 240, 53, 40],
};
const arms = {
  "upper-trapezius": [149, 146, 20, 15], shoulder: [115, 159, 23, 25], "upper-arm": [99, 184, 20, 23],
  elbow: [82, 207, 18, 19], forearm: [59, 232, 23, 24], wrist: [32, 261, 14, 16], hand: [20, 282, 22, 22],
};
const frontPairs = {
  ...arms, hip: [126, 278, 19, 25], "hip-flexor": [147, 291, 18, 19], groin: [157, 318, 19, 20],
  quadriceps: [134, 365, 25, 48], "outer-thigh": [117, 365, 11, 42], "inner-thigh": [151, 366, 11, 33],
  knee: [124, 431, 14, 18], "inner-knee": [137, 431, 11, 18], "outer-knee": [115, 432, 10, 18],
  "patellar-tendon": [121, 447, 12, 11], shin: [119, 485, 21, 40],
  ankle: [116, 551, 12, 16], "inner-ankle": [121, 549, 7, 15], "outer-ankle": [112, 549, 7, 15], foot: [114, 570, 19, 15],
};
const backPairs = {
  ...arms, hip: [124, 281, 18, 26], glute: [140, 306, 28, 30], hamstring: [135, 366, 25, 48],
  "outer-thigh": frontPairs["outer-thigh"], "inner-thigh": frontPairs["inner-thigh"],
  "back-of-knee": [122, 433, 20, 18], calf: [118, 486, 21, 46], achilles: [116, 535, 13, 18],
  ankle: frontPairs.ankle, heel: [115, 569, 19, 16],
};
const sideCore = {
  head: [153, 88, 37, 39], neck: [169, 124, 29, 21],
  chest: [132, 190, 22, 41], abdomen: [132, 240, 19, 33],
  "upper-back": [187, 174, 16, 29], "lower-back": [173, 237, 18, 38],
};
const sidePairs = {
  "upper-trapezius": [184, 145, 20, 14], shoulder: [169, 159, 20, 22], "upper-arm": [165, 188, 18, 24],
  elbow: [152, 215, 16, 16], forearm: [129, 246, 18, 22], wrist: [106, 265, 15, 14], hand: [93, 285, 20, 20],
  hip: [156, 289, 21, 28], "hip-flexor": [134, 295, 14, 20], glute: [161, 317, 21, 26],
  quadriceps: [133, 366, 18, 31], "outer-thigh": [146, 370, 18, 38], hamstring: [160, 365, 17, 38],
  knee: [144, 430, 15, 18], "outer-knee": [157, 434, 13, 17], "patellar-tendon": [151, 449, 13, 10],
  shin: [155, 490, 14, 36], calf: [174, 488, 17, 37], achilles: [169, 536, 11, 17],
  "outer-ankle": [161, 551, 12, 14], foot: [142, 573, 27, 13], heel: [169, 570, 12, 13],
};

function landmarks(view) {
  const front = view === "front";
  const side = view === "left" || view === "right";
  const center = side ? sideCore : front ? frontCore : backCore;
  const regions = side ? sidePairs : front ? frontPairs : backPairs;
  const sides = side ? [view] : ["right", "left"];
  const place = (id, dimensions, flip) => {
    const [x, y, hRadius, vRadius] = dimensions;
    return { id, x: flip ? width - x : x, y, hRadius, vRadius };
  };
  return [
    ...Object.entries(center).map(([name, dimensions]) => place(name, dimensions, view === "right")),
    ...sides.flatMap(sideName => Object.entries(regions).map(([name, dimensions]) => place(
      `${sideName}-${name}`, dimensions, side ? sideName === "right" : sideName === (front ? "left" : "right"),
    ))),
  ];
}

const map = Object.fromEntries(Object.keys(bodyViews).map(view => [view, landmarks(view)]));

export function bodyMapHit(view, normalizedX, normalizedY) {
  const x = normalizedX * width;
  const y = normalizedY * height;
  let hit;
  let distance = Infinity;
  for (const item of map[view] ?? []) {
    const scaled = Math.hypot((item.x - x) / item.hRadius, (item.y - y) / item.vRadius);
    if (scaled < 1 && scaled < distance) {
      distance = scaled;
      hit = item.id;
    }
  }
  return hit;
}

export function preferredBodyView(region) {
  return Object.keys(bodyViews).find(view => map[view].some(point => point.id === region));
}

export function bodyMarkerPoint(view, region) {
  const item = map[view]?.find(candidate => candidate.id === region);
  return item ? { x: item.x / width, y: item.y / height } : undefined;
}

export const legacyBodyRegionNames = Object.freeze(Object.keys(regionNames).filter(region => ![
  "achilles", "inner-ankle", "outer-ankle", "hip-flexor", "outer-thigh", "inner-thigh",
  "patellar-tendon", "inner-knee", "outer-knee", "upper-trapezius",
].some(stem => region === `left-${stem}` || region === `right-${stem}`)));
