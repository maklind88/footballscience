import { practice, player, coach, individual, metricDiagram, pass, carry, run, diagram } from "./station.mjs";
import { finishingStations } from "./delivery-finishing.mjs";
import { restartStations } from "./delivery-restarts.mjs";

const changeSides = "Two 3 min blocks with 1 min to change sides. Keep the service the same within each block.";

function wingToNine(target, light = false) {
  const start = light ? 10.5 : 4;
  return metricDiagram(22, 36, [player(start, 2), player(...(light ? target : [9, 29]), "9")],
    [[12, 3], [16.5, 14.84]], [[22, 24]], carry([start + 0.5, 2], [12, 2]),
    pass([12, 2], target), ...(light ? [] : [run([9.5, 28.8], target)]));
}

function earlyBall(skill, light = false) {
  const x = light ? 17 : 12;
  const flight = {
    curl: [[x + 1, 6], [x + 1.5, 11], [19, 17], [21, 23]],
    in: [[x, 6], [x + 0.5, 13], [20, 20], [24.5, 25]],
    out: [[x + 4, 6], [22, 11], [22, 18], [19, 24]],
  }[skill];
  const target = flight.at(-1);
  const first = light ? x - 1.5 : 3;
  return metricDiagram(30, 36, [player(first, 2), player(...(light ? target : [9, 29]), "9")],
    [[x, 3], [x + 3, 10]], [[30, 24]], carry([first + 0.5, 2], [x, 2]), pass([x, 2], ...flight),
    ...(light ? [] : [run([9.5, 28.8], target)]));
}

function channelCross(moving) {
  const first = [moving ? 10 : 16, 3];
  return metricDiagram(24, 30, [coach(4, 13), player(3, 3)],
    [[10, 1.5], [10, 4.5], [16, 1.5], [16, 4.5], [17, 19.5], [20, 19.5]], [[24, 21]],
    pass([4.5, 12.5], first), run([3.5, 3], first), ...(moving ? [carry(first, [16, 3])] : []),
    pass([16, 3], [19, 23]));
}

// Keep the delivery and the taker’s movement. The target player waits at
// the end of her run and the live defender steps out of the lighter rep.
function unopposed(station) {
  const variations = Object.entries(station.variations).map(([id, variation]) => {
    if (variation.lighterDiagram || station.lighterDiagram) return [id, variation];
    const d = variation.diagram || station.diagram;
    const target = d.players.find(p => p.label === "9" || p.label === "R");
    const arrival = target && d.paths.find(({ type, points }) => type === "run"
      && Math.hypot(points[0][0] - target.x, points[0][1] - target.y) < 10);
    const players = d.players.filter(p => p.role !== "opponent").map(p =>
      p === target && arrival ? player(...arrival.points.at(-1), p.label) : p);
    const paths = d.paths.filter(path => path !== arrival && path.type !== "press");
    const cones = station.id === "free-kick-window" ? d.cones.slice(1, 2) : d.cones;
    return [id, { ...variation, lighterDiagram: diagram(players, cones, d.goals, ...paths) }];
  });
  return { ...station, variations: Object.fromEntries(variations) };
}

export const deliveryStations = [
  ...finishingStations,
  practice({
    id: "beat-first-cb", title: "Serve across the Six",
    ...individual("Match the pace of the delivery to the run."), goalType: "big-goal",
    minutes: 7, area: "22 × 36 m across the box", players: "1 player + 1 receiver",
    equipment: "Big goal, 2 cones and balls",
    objective: "Deliver at the height and pace the receiver needs.",
    setup: "Mark the near corner of the six with a cone. Carry to the wide cone 10 m from the byline. The 9 starts near the spot and moves to meet the delivery.",
    timing: changeSides, lighterPlayers: "2 players",
    lighterSetup: "Mark the near corner of the six with a cone. Take one slow touch into the cross from 10 m off the byline.",
    easier: "Hold the 9 in the target area for the first deliveries.", harder: "Let the 9 vary the start and speed of the run.",
    transfer: "Can she hit the 9 in stride with the first cross?",
    outcome: "Count crosses the 9 can meet without slowing down.", lighterOutcome: "Check whether the 9 can meet it without stretching.",
    diagram: wingToNine([19, 27]),
  }, {
    "driven-cross": {
      lighterDiagram: wingToNine([19, 27], true),
      title: "Drive It across the Face of Goal", task: "Drive past the cone at shin height. Send it through the far-post run.",
      cues: ["Plant level.", "Punch through the centre.", "Short follow-through."],
      mistake: "Leaning back lifts the cross above the runner. Bring the chest over the ball.",
      measure: "Count firm balls past the near cone at shin height that reach the 9 in stride.",
      lightTask: "Drive a short, firm cross across the six for the 9 waiting at the far post.",
      lightMeasure: "Count driven balls past the near cone that stay below the knee.",
    },
    "low-cross": {
      title: "Roll It across the Near-Post Run", task: "The 9 cuts towards the near post. Drive the ball along the grass ahead of her leading foot.",
      cues: ["Knee over the ball.", "Strike through the middle.", "Follow the line of the pass."],
      mistake: "A toe under the ball makes it hop. Keep the ankle firm and strike level.",
      measure: "Count crosses staying on the grass to the 9’s front foot per near-post run.",
      lightTask: "Roll it to the front foot of the 9 at the near post.",
      lightMeasure: "Count balls arriving at the front foot without a bounce.",
      diagram: wingToNine([16, 20.5]), lighterDiagram: wingToNine([16, 20.5], true),
    },
    "lofted-cross": {
      title: "Drop It beyond the Near Cone", task: "Lift over the cone and drop the ball into the 9’s far-post run.",
      cues: ["Plant just behind.", "Strike underneath.", "Let the foot rise."],
      mistake: "A hard swing sends it out beyond the 9. Take speed off and keep the lift.",
      measure: "Count crosses clearing the cone and dropping within a stride of the far-post runner.",
      lightTask: "Lift over the cone. Land the ball beside the 9 waiting beyond it.",
      lightMeasure: "Count first bounces within two strides of the far-post target.",
      diagram: wingToNine([17.5, 27]), lighterDiagram: wingToNine([17.5, 27], true),
    },
  }),

  practice({
    id: "wide-release", title: "Cross off the Wide Pass",
    ...individual("Start each rep with a pass from inside."), goalType: "big-goal",
    minutes: 7, area: "24 × 30 m from wing to goal", players: "1 player + coach",
    equipment: "Big goal, 6 cones and balls",
    objective: "Deliver from a moving ball without breaking stride.",
    setup: "Mark a 6 × 3 m channel out wide and a 3 m gate across the six-yard line. Sprint into the channel as the coach plays diagonally from inside.",
    timing: changeSides, lighterSetup: "Use the same 6 × 3 m channel and 3 m gate. Jog onto a slow pass from the coach.",
    easier: "Walk the last three strides.", harder: "Vary the pass speed and the starting distance to the channel.",
    transfer: "After an Overlap, can she serve the ball into the runner’s path?",
    outcome: "Count crosses through the gate.", lighterOutcome: "Check whether the ball reaches the target on a clean strike.",
    diagram: channelCross(false),
  }, {
    "first-time-cross": {
      title: "Cross on the First Touch", task: "Meet the pass near the end of the channel. Cross first time through the gate.",
      cues: ["Adjust while it travels.", "Set your standing foot.", "Swing through the moving ball."],
      mistake: "Planting too soon leaves a stretch. Keep the feet alive for one more step.",
      measure: "Count first-time crosses through the gate per playable pass.",
      lightTask: "Meet it first time with the inside foot and guide the cross through the gate.",
      lighterCues: ["Adjust to the feed.", "Show the inside.", "Guide it through the gate."],
      lightMeasure: "Count clean first contacts that change the line of the pass towards the target.",
    },
    "crossing-on-the-move": {
      title: "Carry through the Channel and Cross", task: "Meet the pass at the first cones. Push ahead and cross by the far cones without breaking stride.",
      cues: ["Push into the next stride.", "Short plant step.", "Whip through on the run."],
      mistake: "A touch under the hips stops the run. Put the last touch further ahead.",
      measure: "Count deliveries in stride without a stutter step or extra touch in the channel.",
      lightTask: "Jog onto the feed. Set the ball one step ahead and cross at jogging pace.",
      lighterCues: ["Keep the jog.", "Set it one step ahead.", "Cross in stride."],
      lightMeasure: "Count carries into crosses at the same running rhythm.",
      diagram: channelCross(true),
    },
  }),

  practice({
    id: "bend-around-line", title: "Bend the Early Cross",
    ...individual("Call the target before the first touch."), goalType: "big-goal",
    minutes: 7, area: "30 × 36 m across the box", players: "1 player + 1 receiver",
    equipment: "Big goal, 2 cones and balls",
    objective: "Shape the cross around the cone and into the runner’s next stride.",
    setup: "Mark the service point wide of the box, 18 m from the byline. Set a second cone 3 m ahead and 7 m inside the first. Carry to the cone and cross for the 9.",
    timing: changeSides, lighterPlayers: "2 players",
    lighterSetup: "Move both cones 5 m closer to goal. Take a short touch into the cross 13 m off the byline. The 9 waits beyond the second cone.",
    easier: "Repeat the same starting angle and foot.", harder: "Vary the runner’s depth and the pace of the first touch.",
    transfer: "When the backline drops, can the cross go round the first defender and still meet the run?",
    outcome: "Count deliveries met in stride.", lighterOutcome: "Check the 9 can meet it within one step.",
    diagram: earlyBall("curl"),
  }, {
    "curled-cross": {
      lighterDiagram: earlyBall("curl", true),
      title: "Wrap the Cross round the Screen", task: "Start the ball outside the cone. Curve it back into the space ahead of the 9.",
      cues: ["Approach at an angle.", "Wrap the outer panel.", "Swing across the ball."],
      mistake: "A straight flight clips the cone. Strike further round the side.",
      measure: "Count crosses starting clear of the screen and bending back within one stride of the 9.",
      lightTask: "Take one touch and curl the ball round the screen to the waiting 9.",
      lightMeasure: "Count deliveries showing bend around the screen on the way to the target.",
    },
    "inswinging-cross": {
      title: "Swing It towards the Six", task: "Use the right foot from the left or left from the right. Bend the moving ball in towards the six as the 9 runs behind.",
      cues: ["Open the approach.", "Wrap with the instep.", "Bend it towards goal."],
      mistake: "A ball starting too close to goal runs out of play. Give it more room to bend.",
      measure: "Count inswingers that bend towards goal and reach the run beyond the cone.",
      lightTask: "Use the opposite foot to the flank. Curl the rolling ball in to the 9 near the six.",
      lightMeasure: "Count crosses curving towards the goal line in the final part of flight.",
      diagram: earlyBall("in"), lighterDiagram: earlyBall("in", true),
    },
    "outswinging-cross": {
      title: "Bend It out to the Spot", task: "Use the left foot from the left or right from the right. Start towards the six and bend it out towards the arriving 9.",
      cues: ["Open your hip.", "Sweep the outside panel.", "Shape it away from goal."],
      mistake: "Driving straight through takes away the bend. Sweep across the ball at contact.",
      measure: "Count crosses bending away from goal into the 9’s path near the spot.",
      lightTask: "Use the foot on the same side as the flank. Bend a slow feed out to the 9 near the spot.",
      lightMeasure: "Count crosses curving away from the goal line before they reach the 9.",
      diagram: earlyBall("out"), lighterDiagram: earlyBall("out", true),
    },
  }),
  ...restartStations,
].map(unopposed);
