import { practice, player, defender, pass, run, diagram } from "./station.mjs";

const newRestart = { sourceId: "", sourceType: "proposal", sourceTitle: "New IDP exercise" };
const goal = [[95, 50]];
const wall = [[48, 32], [48, 41], [48, 50]];
const kicks = "Two 3 min blocks with 1 min between. Walk back and reset the ball each time.";

function freeKick(...path) {
  return diagram([player(6, 26), defender(85, 54, "GK")], wall, goal, run([11, 29], [19, 38]), pass([20, 39], ...path));
}

function corner(target, ...path) {
  return diagram([player(90, 5), player(36, 64, "9"), defender(89, 74, "GK")],
    [[76, 45], [target[0] - 4, target[1] - 6], [target[0] + 4, target[1] - 6],
      [target[0] - 4, target[1] + 6], [target[0] + 4, target[1] + 6]], [[95, 74]],
    pass([91, 11], ...path, target), run([41, 64], target));
}

function throwIn(target) {
  return diagram([player(18, 5), player(42, 75, "R")], [[10, 2], [26, 2], [50, 43], [50, 67], [80, 43], [80, 67]], [],
    pass([22, 9], target), run([47, 73], target));
}

export const restartStations = [
  practice({
    id: "free-kick-window", title: "Find the Corner past the Wall",
    ...newRestart, sourceNote: "Use mannequins for the wall and a fresh ball for each strike.",
    minutes: 7, area: "25 × 18 m in front of goal", players: "1 taker + GK",
    equipment: "Big goal, 3 mannequins, 2 corner targets and balls",
    objective: "Control the Ball Flight from a still ball and hit the chosen corner.",
    setup: "Set a free kick 20 m out, just off centre. Put the wall 9.15 m from the ball across the near side. Mark the outer metre inside each post.",
    timing: kicks, lighterPlayers: "1 taker", lighterEquipment: "Big goal, 1 mannequin, 2 corner targets and balls",
    lighterSetup: "Set a still ball 20 m out, just off centre. Use one mannequin and an empty goal.",
    easier: "Bring the ball closer and widen the target.", harder: "Move the ball to the other side and reset the wall.",
    transfer: "Can the taker reproduce the flight from either side of the box against a set GK?",
    outcome: "Record saves and goals by corner.", lighterOutcome: "Check where the ball crosses the line.",
    diagram: freeKick([38, 24], [54, 22], [73, 28], [94, 44]),
  }, {
    "curled-free-kick": {
      title: "Bend the Free Kick round the Wall", task: "Start outside the end mannequin. Curl the ball back inside the near post.",
      cues: ["Angle the run.", "Wrap round the side.", "Finish across your body."],
      mistake: "Hitting through the centre leaves the ball wide. Brush further round the outside panel.",
      measure: "Count kicks clearing the outside edge of the wall and bending into the near target.",
      lightTask: "Shorten the approach and curl the ball around the single mannequin.",
      lightMeasure: "Count kicks bending back inside the post from outside the screen.",
    },
    "driven-free-kick": {
      title: "Drive through the Open Side", task: "Drive a fast, straight kick past the inside edge of the wall into the far target.",
      cues: ["Compact run-up.", "Lock the ankle.", "Laces through the middle."],
      mistake: "Leaning back floats it. Keep the chest over the strike.",
      measure: "Count driven kicks that pass the wall on the open side and hit the far target below waist height.",
      lightTask: "Drive the ball past the mannequin at half pace on a low line.",
      lightMeasure: "Count low, clean laces contacts through the open side.",
      diagram: diagram([player(6, 26), defender(85, 53, "GK")], [[48, 23], [48, 31], [48, 39]], goal,
        run([11, 29], [19, 38]), pass([20, 39], [94, 56])),
    },
    "direct-free-kick-finish": {
      title: "Pick the Corner and Score Direct", task: "Name the target before the run. Clear the wall or use its open side. Score direct.",
      cues: ["Set the approach.", "Plant on balance.", "Match the contact to the flight."],
      mistake: "A last-step reach changes the aim. Reset the starting mark and repeat the run.",
      measure: "Count kicks on the chosen line past the wall. Separate over-the-wall shots from shots round it.",
      lightTask: "Name one corner. Strike straight into the target without a second touch.",
      lighterCues: ["Set the angle.", "Hold the plant.", "Strike through the target."],
      lightMeasure: "Count first strikes inside the named target from the same spot.",
      diagram: freeKick([94, 44]),
    },
  }),

  practice({
    id: "corner-flight", title: "Corner into the Run",
    ...newRestart, sourceNote: "Train the taker’s ball flight before adding a team routine.",
    minutes: 7, area: "Corner to far post", players: "1 taker + 1 runner + GK",
    equipment: "Big goal, 1 mannequin, 4 flat cones and balls",
    objective: "Bring a corner past the first defender into a moving player’s reach.",
    setup: "Put a mannequin in the near-post lane and mark a 3 × 3 m target. Start from a still ball in the corner arc. The 9 runs from the edge of the box.",
    timing: "Two 3 min blocks with 1 min to switch corners. Keep one flight per block.",
    lighterPlayers: "1 taker + 1 target",
    lighterSetup: "Move 8 m in from the corner along the goal line. Use a still ball, a near-post mannequin and a fixed 3 × 3 m target.",
    easier: "Widen the target to 5 m.", harder: "Replace the mannequin with a CB and let the GK claim.",
    transfer: "On a corner, can she clear the first defender and meet the planned run?",
    outcome: "Record first contacts by the 9 separately from the quality of service.",
    lighterOutcome: "Check the first bounce in relation to the target.",
    diagram: corner([75, 72], [79, 22], [72, 38], [70, 54]),
  }, {
    "inswinging-delivery": {
      title: "Swing the Corner into the Six", task: "Use the right foot from the left or left from the right. Bend it towards goal into the target on the six-yard line.",
      cues: ["Angle in.", "Wrap under and round.", "Bend it back towards goal."],
      mistake: "Starting too close to the goal line sends it straight to the GK. Start wider and let it swing back.",
      measure: "Count corners that clear the near screen and swing towards goal inside the target.",
      lightTask: "Use the opposite foot to the side of service. Bend towards the six-yard line.",
      lightMeasure: "Count balls curling towards goal into the six-yard target.",
    },
    "outswinging-delivery": {
      title: "Swing the Corner out to the Spot", task: "Use the left foot from the left or right from the right. Curl away from the GK to meet the 9 near the penalty spot.",
      cues: ["Open the hip.", "Sweep across the outer panel.", "Bend it away."],
      mistake: "A straight swing keeps it near the GK. Move the contact round the panel.",
      measure: "Count outswingers that clear the near screen and move away from goal through the target.",
      lightTask: "Use the foot on the same side as the service. Curl out towards the spot.",
      lightMeasure: "Count deliveries bending away from goal and dropping around the spot.",
      diagram: corner([58, 73], [90, 29], [84, 46], [74, 60]),
    },
    "driven-delivery": {
      title: "Drive the Corner beyond the First Defender", task: "Drive over the first mannequin on a flat flight to a target beyond the near post.",
      cues: ["Plant level.", "Instep just below centre.", "Drive along the target line."],
      mistake: "A plant too far behind adds too much height. Step alongside and shorten the swing.",
      measure: "Count driven balls clearing the first defender and reaching the target before bouncing.",
      lightTask: "Strike firmly from the shorter distance. Keep the flight flat to the near-post target.",
      lightMeasure: "Count direct flights to the target without an early bounce.",
      diagram: corner([71, 62], [80, 36]),
    },
  }),

  practice({
    id: "spot-kick-corners", title: "Own the Last Step",
    ...newRestart, sourceNote: "Use the same run-up mark for both targets.",
    minutes: 7, area: "Penalty spot to goal", players: "1 taker + GK",
    equipment: "Big goal, 2 target bands, flat marker and balls",
    objective: "Repeat the last step and control the strike to either corner.",
    setup: "Mark the outside metre at each post. Set the ball on the spot. Mark the start of the run. Pick a corner before the approach.",
    timing: kicks, lighterPlayers: "1 taker", lighterSetup: "From the penalty spot, aim for the outer metre inside each post.",
    easier: "Use the same corner for a full block.", harder: "Call for one kick after a break. Keep the same routine.",
    transfer: "Can the taker repeat the approach and hit her chosen side with a live GK?",
    outcome: "Record saves and goals separately from placement.", lighterOutcome: "Check the spread of shots on each side.",
    diagram: diagram([player(8, 32), defender(89, 50, "GK")], [[12, 40]], goal,
      run([13, 35], [32, 50]), pass([34, 50], [94, 44]), pass([34, 50], [94, 56])),
  }, {
    "penalty-striking": {
      title: "Repeat the Penalty to Each Corner", task: "Strike through the target. Keep one corner per block and repeat the approach.",
      cues: ["Same starting mark.", "Plant beside it.", "Firm ankle through the target."],
      mistake: "A changing last stride scatters the shots. Move the starting mark and repeat.",
      measure: "Count clean strikes on the selected target line from the same run-up.",
      lightTask: "Take a short approach and place the ball inside the named band.",
      lightMeasure: "Count hits in the selected band per corner.",
    },
    "disguised-penalty-finish": {
      lighterProgression: "Use a full run-up. Keep the same approach for both corners.",
      title: "One Run-Up, Two Penalty Targets", task: "Vary the corner while keeping the approach and plant identical. Change the foot angle late in a continuous swing.",
      cues: ["Same stride pattern.", "Hold your shape.", "Change the foot angle late."],
      mistake: "Changing the approach reveals the side. Keep the last two steps the same.",
      measure: "Compare pairs to opposite sides. Count matching approaches with a late change of striking surface.",
      lightTask: "Repeat the same three steps. Pass to opposite corners without stopping the swing.",
      lightMeasure: "Count pairs hitting opposite bands off the same last step.",
    },
  }),

  practice({
    id: "throw-into-run", title: "Throw to the Receiving Side",
    ...newRestart, sourceNote: "Train the thrower’s release with one receiver before adding pressure.",
    minutes: 7, area: "25 × 12 m along the touchline", players: "1 thrower + 1 receiver",
    equipment: "6 flat cones and balls",
    objective: "Put a two-handed throw where the receiver can play immediately.",
    setup: "Mark a 2 m gate at 5 m and another at 15 m. Face the pitch. Throw with both hands from behind and over the head, keeping both feet on or behind the line through release.",
    timing: "Two 3 min blocks. Take 1 min to reverse the run.",
    lighterSetup: "Use a stationary receiver. Bring the ball behind and over the head with both hands. Keep both feet on or behind the line.",
    easier: "Move the receiver two steps closer.", harder: "Add a marker on one shoulder and change the run late.",
    transfer: "On a quick restart, can the receiver connect with the next player on the first touch?",
    outcome: "Log throws the receiver can play first time.", lighterOutcome: "Check if the receiver has to move to control it.",
    diagram: throwIn([50, 56]),
  }, {
    "short-throw-in": {
      title: "Short Throw through the Near Gate", task: "Let the receiver check towards the near gate. Release a short throw into her next step.",
      cues: ["Ball behind your head.", "Both feet down.", "Short release."],
      mistake: "A long wind-up floats the ball past her. Shorten the arm swing.",
      measure: "Count two-handed overhead throws to the moving receiver inside the near gate with both feet down.",
      lightTask: "Throw gently to the receiver at 5 m.",
      lightMeasure: "Count compact overhead releases reaching the near gate without a step over the line.",
    },
    "long-throw-in": {
      title: "Carry the Throw to the Far Gate", task: "Stagger the feet. Transfer weight forward and reach the runner at the far gate before the bounce.",
      cues: ["Start on the back foot.", "Bring the hips through.", "Both feet down at release."],
      mistake: "If the back foot lifts, shorten the stance and keep the back toes grounded.",
      measure: "Count throws reaching the 15 m gate on the full with both feet down. Note the distance.",
      lightTask: "Move the far gate to 10 m. Use a smooth weight transfer off a staggered stance.",
      lighterCues: ["Stagger your feet.", "Shift forward smoothly.", "Keep the back toes down."],
      lightMeasure: "Count throws reaching 10 m with a controlled weight shift and grounded feet.",
      diagram: throwIn([80, 55]),
    },
    "directed-throw-in": {
      title: "Pick the Free Side of the Receiver", task: "The receiver calls a side as she approaches the near gate. Aim a stride to that side.",
      cues: ["Face the target.", "Hands through together.", "Finish along the chosen line."],
      mistake: "One hand finishing early pulls the ball off line. Bring both hands through together.",
      measure: "Count throws reaching the called side within one stride, split left and right.",
      lightTask: "At 5 m, have the receiver signal a side. Aim just outside that foot.",
      lightMeasure: "Count throws to the signalled side without the receiver crossing her feet.",
      diagram: throwIn([50, 48]),
    },
    "throw-in-to-feet": {
      title: "Drop It to Feet for the Set", task: "The receiver arrives at the near gate. Drop the ball just in front of her free foot for a one-touch set back.",
      cues: ["Keep both hands even.", "Take pace off.", "Drop it by her free foot."],
      mistake: "A high arc gives an awkward bounce. Soften the release and shorten the flight.",
      measure: "Count throws arriving at the free foot for a first-time set per check to the gate.",
      lightTask: "From 5 m drop it just ahead of the receiver’s chosen boot.",
      lightMeasure: "Count throws landing within a boot length of the chosen foot.",
      diagram: diagram([player(18, 5), player(42, 75, "R")], [[10, 2], [26, 2], [50, 43], [50, 67], [80, 43], [80, 67]], [],
        pass([22, 9], [50, 56]), run([46, 70], [50, 56]), pass([46, 56], [17, 17])),
    },
  }),
];
