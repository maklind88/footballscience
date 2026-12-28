import { practice, player, coach, defender, pass, carry, run, diagram } from "./station.mjs";
import { finishingStations } from "./delivery-finishing.mjs";
import { restartStations } from "./delivery-restarts.mjs";

const goal = [[95, 54]];
const changeSides = "Two 3 min blocks with 1 min to change sides. Keep the service the same within each block.";
const farSide = [79, 66];

function wingToNine(target) {
  return diagram([player(17, 12), player(42, 83, "9"), defender(87, 54, "GK")],
    [[60, 22], [73, 37]], goal, carry([22, 12], [61, 12]), pass([61, 12], target), run([47, 80], target));
}

function earlyBall(...flight) {
  return diagram([player(8, 11), player(39, 85, "9"), defender(88, 54, "GK")],
    [[26, 19], [48, 35]], goal, carry([13, 11], [28, 11]), pass([28, 11], ...flight), run([44, 82], flight.at(-1)));
}

const widePlayers = [coach(13, 47), player(20, 11), player(39, 84, "9")];
const channel = [[43, 6], [43, 21], [68, 6], [68, 21]];
const movingCross = pass([63, 13], [76, 53]);
const attackBall = run([44, 81], [76, 53]);

// Keep the delivery and the taker’s movement. The target player waits at
// the end of her run and the live defender steps out of the lighter rep.
function unopposed(station) {
  const variations = Object.entries(station.variations).map(([id, variation]) => {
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
    sourceId: "fs-0121-01", sourceTitle: "Position Specific – #9 v 2 CBs (Attack the Box)", sourceType: "adaptation",
    sourceNote: "Keep the winger and 9 at one end. Replace the first CB with a mannequin.",
    minutes: 7, area: "22 × 36 m across the box", players: "2 players + GK",
    equipment: "Big goal, 1 cone, 1 mannequin and balls",
    objective: "Get the cross past the first CB at the height and pace the 9 needs.",
    setup: "Place a mannequin at the near corner of the six. Carry to the wide cone 10 m from the byline. The 9 moves off the far shoulder to meet the ball.",
    timing: changeSides, lighterPlayers: "2 players",
    lighterSetup: "Place a mannequin at the near corner of the six. Take one slow touch into the cross from 10 m off the byline.",
    easier: "Hold the 9 in the target area for the first deliveries.", harder: "Replace the mannequin with a live CB and let the 9 vary the run.",
    transfer: "When the 9 gets clear, can the winger deliver beyond the first defender before the GK gets there?",
    outcome: "Log first contacts by the 9 separately from shots on target.", lighterOutcome: "Check whether the 9 can meet it without stretching.",
    diagram: wingToNine(farSide),
  }, {
    "driven-cross": {
      title: "Drive It across the Face of Goal", task: "Drive between the mannequin and GK at shin height. Send it through the far-post run.",
      cues: ["Plant level.", "Punch through the centre.", "Short follow-through."],
      mistake: "Leaning back lifts the cross above the runner. Bring the chest over the ball.",
      measure: "Count firm balls past the near CB at shin height that reach the 9 in stride.",
      lightTask: "Drive a short, firm cross across the six for the 9 waiting at the far post.",
      lightMeasure: "Count driven balls past the screen that stay below the knee.",
    },
    "low-cross": {
      title: "Roll It across the Near-Post Run", task: "The 9 cuts across the first CB. Drive the ball along the grass ahead of her leading foot.",
      cues: ["Knee over the ball.", "Strike through the middle.", "Follow the line of the pass."],
      mistake: "A toe under the ball makes it hop. Keep the ankle firm and strike level.",
      measure: "Count crosses staying on the grass to the 9’s front foot per near-post run.",
      lightTask: "Pass along the grass to the 9 stepping in front of the mannequin.",
      lightMeasure: "Count balls arriving at the front foot without a bounce.",
      diagram: wingToNine([78, 42]),
    },
    "lofted-cross": {
      title: "Drop It beyond the First CB", task: "Lift over the mannequin and drop the ball into the 9’s far-post run.",
      cues: ["Plant just behind.", "Strike underneath.", "Let the foot rise."],
      mistake: "A hard swing sends it out beyond the 9. Take speed off and keep the lift.",
      measure: "Count crosses clearing the mannequin and dropping within a stride of the far-post runner.",
      lightTask: "Lift over the mannequin. Land the ball beside the 9 waiting beyond it.",
      lightMeasure: "Count first bounces within two strides of the far-post target.",
      diagram: wingToNine([84, 68]),
    },
  }),

  practice({
    id: "wide-release", title: "Cross off the Wide Pass",
    sourceId: "exercise-1778033108966-05thc", sourceTitle: "Twisted Possession", sourceType: "adaptation",
    sourceNote: "Use the pass out of the central area and the wide player’s next action.",
    minutes: 7, area: "24 × 30 m from wing to goal", players: "2 players + coach",
    equipment: "Big goal, 4 cones and balls",
    objective: "Keep the speed of the attack as the ball goes wide.",
    setup: "Mark a 6 × 3 m crossing channel out wide. The coach plays diagonally from inside. The winger runs into the channel as the 9 attacks the six.",
    timing: changeSides, lighterSetup: "Mark a 6 × 3 m channel on the wing. The coach feeds from inside. The 9 waits on the six.",
    easier: "Walk the last three strides together.", harder: "Vary the pass speed and the starting distance to the channel.",
    transfer: "After an Overlap, can she serve while the 9 still has a step on the CB?",
    outcome: "Count deliveries the 9 can finish in stride.", lighterOutcome: "Check the 9 can play the next touch towards goal.",
    diagram: diagram(widePlayers, channel, goal, pass([17, 44], [63, 13]), run([25, 11], [62, 11]), movingCross, attackBall),
  }, {
    "first-time-cross": {
      title: "Serve the 9 on the First Touch", task: "Meet the pass near the end of the channel. Cross first time into the 9’s path.",
      cues: ["Adjust while it travels.", "Set your standing foot.", "Swing through the moving ball."],
      mistake: "Planting too soon leaves a stretch. Keep the feet alive for one more step.",
      measure: "Count first-time crosses landing or rolling into the 9’s path per playable feed.",
      lightTask: "Meet it first time with the inside foot and guide the cross to the 9.",
      lighterCues: ["Adjust to the feed.", "Show the inside.", "Guide it to the 9."],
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
      diagram: diagram(widePlayers, channel, goal, pass([17, 44], [43, 13]), run([25, 11], [42, 11]),
        carry([43, 13], [63, 13]), movingCross, attackBall),
    },
  }),

  practice({
    id: "bend-around-line", title: "Bend the Early Cross",
    sourceId: "exercise-1782842441728-whzx2", sourceTitle: "Finishing Phase (10vC)", sourceType: "adaptation",
    sourceNote: "Take the Early Cross pattern only. Add a screen and a target run.",
    minutes: 7, area: "30 × 36 m across the box", players: "2 players + GK",
    equipment: "Big goal, 1 cone, 1 mannequin and balls",
    objective: "Shape the cross around the backline and into the runner’s next stride.",
    setup: "Mark the service point wide of the box, 18 m from the byline. Place a mannequin on the near edge of the box. Carry to the cone and cross for the 9.",
    timing: changeSides, lighterPlayers: "2 players",
    lighterSetup: "Screen the near edge of the box with a mannequin. Roll the ball forward from wide, 13 m off the byline. The 9 waits beyond the screen.",
    easier: "Repeat the same starting angle and foot.", harder: "Let the GK come to claim and vary the depth of the run.",
    transfer: "When the backline drops, can the cross go round the first defender and still meet the run?",
    outcome: "Record who reaches the ball first.", lighterOutcome: "Check the 9 can meet it within one step.",
    diagram: earlyBall([40, 16], [51, 25], [60, 37], [66, 53], [67, 62]),
  }, {
    "curled-cross": {
      title: "Wrap the Cross round the Screen", task: "Start the ball outside the mannequin. Curve it back into the space ahead of the 9.",
      cues: ["Approach at an angle.", "Wrap the outer panel.", "Swing across the ball."],
      mistake: "A straight flight hits the first defender. Strike further round the side.",
      measure: "Count crosses starting clear of the screen and bending back within one stride of the 9.",
      lightTask: "Take one touch and curl the ball round the screen to the waiting 9.",
      lightMeasure: "Count deliveries showing bend around the screen on the way to the target.",
    },
    "inswinging-cross": {
      title: "Swing It towards the Six", task: "Use the right foot from the left or left from the right. Bend the moving ball in towards the six as the 9 runs behind.",
      cues: ["Open the approach.", "Wrap with the instep.", "Bend it towards goal."],
      mistake: "A ball starting too close to goal runs through to the GK. Give it more room to bend.",
      measure: "Count inswingers that bend towards goal and reach the run beyond the CB.",
      lightTask: "Use the opposite foot to the flank. Curl the rolling ball in to the 9 near the six.",
      lightMeasure: "Count crosses curving towards the goal line in the final part of flight.",
      diagram: earlyBall([37, 28], [47, 42], [60, 52], [78, 57]),
    },
    "outswinging-cross": {
      title: "Bend It away from the Keeper", task: "Use the left foot from the left or right from the right. Start towards the six and bend it out towards the arriving 9.",
      cues: ["Open your hip.", "Sweep the outside panel.", "Shape it away from goal."],
      mistake: "Driving straight through takes away the bend. Sweep across the ball at contact.",
      measure: "Count crosses bending away from the GK into the 9’s path near the spot.",
      lightTask: "Use the foot on the same side as the flank. Bend a slow feed out to the 9 near the spot.",
      lightMeasure: "Count crosses curving away from the goal line before they reach the 9.",
      diagram: earlyBall([49, 18], [64, 28], [70, 42], [68, 52], [63, 60]),
    },
  }),
  ...restartStations,
].map(unopposed);
