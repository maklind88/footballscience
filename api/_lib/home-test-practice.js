// Synthetic only. These in-memory objects are never written into the squad calendar or planner.
function players(side, positions) {
  return positions.map(([number, x, y]) => ({
    id: side + number, type: side + "-player", x, y,
    playerNumber: String(number), color: side === "blue" ? "#116AEA" : "#E53643",
  }));
}

function frame(id, blue, red, [x, y], target, run) {
  const elements = [
    ...players("blue", blue), ...players("red", red),
    { id: "ball", type: "ball", color: "#101F36", x, y },
  ];
  if (target) elements.push({
    id: "pass-" + id, type: "pass", color: "#153354", lineWidth: 1.5,
    x, y, x2: target[0], y2: target[1],
  });
  if (run) elements.push({
    id: "run-" + id, type: "run", color: "#073C93", lineWidth: 1.5, lineStyle: "dashed",
    x: run[0], y: run[1], x2: run[2], y2: run[3],
  });
  return { id, elements };
}

function block(id, title, minutes, intensity, pitchSize, phase, subPhase, principles, tacticalFrames) {
  return { id, title, minutes, intensity, pitchSize, phase, subPhase, principles,
    tacticalPitchMode: "full-wide", tacticalFrames };
}

function createPractice(date) {
  const event = { id: "test-training-" + date, date, type: "training", title: "Test training", time: "15:00", test: true };
  const day = { date, physicalLoad: "Moderate", pitchSize: "SSG", matchPhases: ["In Possession"],
    subPhases: ["Build Up"], teamPrinciples: ["Progress quickly once pressure is broken"] };
  const blocks = [
    block("warm-up", "4v2 · Find the angle", 10, 2, "16m × 16m",
      "In Possession", "Build Up", "Create time and space with positioning", [
        frame("a", [[4,26,50],[6,50,13],[8,74,50],[10,50,87]],
          [[7,42,44],[9,55,61]], [29,46], [47,18], [73,46,66,25]),
        frame("b", [[4,27,40],[6,50,13],[8,66,25],[10,55,85]],
          [[7,43,26],[9,53,49]], [53,15], [63,23], [55,81,72,62]),
        frame("c", [[4,30,53],[6,51,15],[8,66,25],[10,72,62]],
          [[7,52,26],[9,60,47]], [68,29]),
      ]),
    block("block-1", "Play through the press", 15, 3, "36m × 28m",
      "In Possession", "Build Up", "Break pressure with control to progress play", [
        frame("a", [[1,7,50],[4,23,25],[5,23,75],[6,40,52],[8,63,29],[10,68,72]],
          [[7,34,32],[9,34,63],[11,54,36],[8,56,67]], [10,48], [20,29], [41,48,47,30]),
        frame("b", [[1,9,47],[4,23,25],[5,27,74],[6,47,30],[8,67,24],[10,71,65]],
          [[7,30,34],[9,39,54],[11,55,39],[8,60,64]], [26,24], [43,29], [70,61,76,43]),
        frame("c", [[1,9,48],[4,31,17],[5,29,70],[6,47,30],[8,72,17],[10,76,43]],
          [[7,32,32],[9,42,47],[11,56,37],[8,65,59]], [50,29]),
      ]),
    block("block-2", "Attack the far side", 15, 4, "42m × 32m",
      "Offensive Transition", "Offensive Transition", "Exploit numerical advantage and weak-side space", [
        frame("a", [[6,30,70],[8,49,50],[7,60,15],[9,74,58]],
          [[4,73,40],[5,65,66],[10,39,80]], [33,67], [46,53], [64,15,82,23]),
        frame("b", [[6,40,70],[8,49,50],[7,82,23],[9,75,62]],
          [[4,71,46],[5,68,69],[10,44,77]], [52,47], [79,25], [77,59,89,47]),
        frame("c", [[6,53,63],[8,67,38],[7,82,23],[9,89,47]],
          [[4,76,39],[5,81,65],[10,52,76]], [85,26]),
      ]),
    block("game", "6v6 · Finish the move", 20, 4, "52m × 40m",
      "In Possession", "Finishing Phase", "Attack the box with purpose and timing", [
        frame("a", [[1,6,50],[4,29,37],[6,41,67],[8,58,39],[7,68,82],[9,77,50]],
          [[1,95,49],[4,83,33],[5,82,63],[6,65,45],[8,51,75],[9,43,28]],
          [61,43], [68,78], [79,50,88,61]),
        frame("b", [[1,7,50],[4,34,40],[6,47,64],[8,72,43],[7,72,80],[9,88,61]],
          [[1,95,56],[4,84,41],[5,79,69],[6,68,52],[8,57,78],[9,46,30]],
          [75,78], [86,63], [74,40,86,29]),
        frame("c", [[1,7,50],[4,40,40],[6,58,61],[8,86,29],[7,83,82],[9,88,61]],
          [[1,96,55],[4,87,44],[5,83,65],[6,75,50],[8,64,75],[9,56,31]],
          [91,59], [99,46]),
      ]),
  ];
  const session = { id: event.id, date, title: event.title, blocks, shareWithPlayers: true, sharedActivityId: event.id };
  return { session, day, event };
}

module.exports = { createPractice };
