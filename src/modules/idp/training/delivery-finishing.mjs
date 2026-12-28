import { practice, player, coach, individual, metricDiagram, pass, carry, run, press, diagram } from "./station.mjs";

const bigGoal = [[95, 50]];
const twoSides = "Two 3 min blocks. Take 1 min between blocks to change sides.";
function laneShot(light) {
  const x = light ? 6 : 4;
  const half = light ? 1.5 : 1;
  return metricDiagram(24, 18, [player(x - 2, 8), coach(x - 1, 16)], [[9, 9 - half], [9, 9 + half]], [[24, 9]],
    pass([x - 1, 15.4], [x - 1, 9]), run([x - 1.7, 8.3], [x - 1, 9]), carry([x - 1, 9], [x, 9]), pass([x, 9], [24, 11]));
}

function angleShot(...flight) {
  return metricDiagram(16, 18, [player(2, 9), coach(2, 16)], [[6, 6], [6, 12], [6, 9]], [[16, 9]],
    pass([2, 15.5], [2, 9.4]), carry([2.2, 8.8], [3.2, 7.6]), pass([3.2, 7.6], ...flight));
}

function arrivingFinish(target, contact = [11, 10]) {
  return metricDiagram(24, 24, [player(2, 4), coach(12, 22)], [[7.5, 6], [7.5, 12], [7.5, 18]],
    [[24, 12]], run([2.5, 4.3], contact), pass([12, 21.4], contact), pass(contact, target));
}

export const finishingStations = [
  practice({
    id: "edge-of-box-lane", title: "Shoot through the Lane",
    ...individual("Check the line from the strike through the gate to the target."), goalType: "big-goal",
    minutes: 7, area: "24 × 18 m in front of goal", players: "1 player + coach",
    equipment: "Big goal, 2 cones and balls",
    objective: "Hit the target before the lane closes.",
    setup: "Set a 2 m gate 15 m from goal. Roll the ball across the edge of the box from the side.",
    timing: twoSides, lighterPlayers: "1 player + coach", lighterSetup: "Mark a 3 m gate 15 m from the empty goal.",
    easier: "Set the ball still in line with the gap.", harder: "Give the shooter a slightly heavier feed from either side.",
    transfer: "When the Cutback reaches the 10 outside the box, can she shoot through the first gap?",
    outcome: "Count shots through the gate that find the net.", lighterOutcome: "Check where the ball crosses the goal line.",
    diagram: laneShot(false), lighterDiagram: laneShot(true),
  }, {
    "striking-from-distance": {
      title: "Strike through the Gap from Distance", task: "Set it one stride ahead and strike through the gate from 18–20 m.",
      cues: ["Set it out of your feet.", "Plant beside it.", "Drive through the gap."],
      mistake: "A long reach lifts the strike. Move the standing foot closer.",
      measure: "Count clean strikes through the gate per playable feed. Record the distance.",
      lightTask: "Use a slow roll at 18 m. Strike through the open gate at half pace.",
      lighterCues: ["Set it one step ahead.", "Plant level.", "Half pace through the gate."],
      lightMeasure: "Count shots through the wider gate without a second set touch.",
    },
  }),

  practice({
    id: "angle-and-strike", title: "Two Touches to Finish",
    ...individual("Repeat the feed to both feet before changing the angle."), goalType: "big-goal",
    minutes: 7, area: "16 × 18 m in front of goal", players: "1 player + coach",
    equipment: "Big goal, 3 flat cones and balls",
    objective: "Prepare and finish in two touches while the shooting angle is open.",
    setup: "Start 14 m out. Mark two 3 m lanes with three cones 10 m from goal. Play into the striker from the side.",
    timing: twoSides, lighterPlayers: "1 player + coach",
    lighterSetup: "Keep the three cones 10 m from goal. From the side roll to the same foot 14 m out. Use one open lane.",
    easier: "Rehearse the last two steps slowly.", harder: "Change the pass weight and call the lane as the ball travels.",
    transfer: "Can she set and finish before the nearest defender gets across?",
    outcome: "Log shots on target from each lane.", lighterOutcome: "Check whether the strike goes to the planned side.",
    diagram: angleShot([16, 6.2]),
  }, {
    "preparation-touch": {
      title: "Set to Shoot in One Step", task: "Set the first touch in line with either gate. Shoot on the next step.",
      cues: ["Guide it past the marker.", "Leave room to swing.", "Plant on the next step."],
      mistake: "If she shuffles before shooting, move the touch further outside the standing foot.",
      measure: "Count feeds set for a strike on the next step without a shuffle.",
      lightTask: "Set the ball outside the standing foot and pass into the open corner.",
      lightMeasure: "Count first touches that leave one clear step to strike.",
    },
    "laces-shooting": {
      title: "Drive the Second Touch", task: "Push the ball clear and drive the laces through the middle towards the open corner.",
      cues: ["Plant level.", "Point the toes down.", "Drive your knee through."],
      mistake: "A loose ankle takes pace off the ball. Hold the toe down through contact.",
      measure: "Count firm laces strikes below waist height per shot. Split by foot.",
      lightTask: "Use a short swing. Drive the ball low through the open lane.",
      lightMeasure: "Count clean laces contacts with a firm ankle.",
    },
    "finesse-finish": {
      title: "Bend It Back Inside the Far Post", task: "Set towards the outside lane. Curl through the gap into the far corner.",
      cues: ["Open your hip.", "Wrap the instep.", "Finish across your body."],
      mistake: "A flat inside-foot strike stays straight. Brush round the side of the ball.",
      measure: "Count shots that bend past the centre cone and finish inside the far post.",
      lightTask: "Start from a fixed angle and bend the ball round the centre cone into the far corner.",
      lightMeasure: "Count shots with a clear bend past the centre cone.",
      diagram: angleShot([6, 7.3], [10, 8], [13, 10], [16, 12]),
    },
  }),

  practice({
    id: "close-range-release", title: "Finish before the Block",
    ...individual("Keep the feed close for Uncomfortable Shots."), goalType: "big-goal",
    minutes: 7, area: "12 × 12 m in the box", players: "1 player + coach",
    equipment: "Big goal, 2 cones and balls",
    objective: "Release the shot while the ball is close to the feet.",
    setup: "Mark a 2 m gate 8 m from goal. Play from beside the gate into the striker’s stride. Close from the side and stop at the cone.",
    timing: twoSides, lighterPlayers: "1 player + coach",
    lighterSetup: "Mark a 2 m gate 8 m from goal. Roll a slow ball in from the side with no close-down.",
    easier: "Strike a stationary ball from a short step.", harder: "Bring the feed closer to the feet. Keep the gate clear.",
    transfer: "When a loose ball drops inside the box, can she shoot before the block arrives?",
    outcome: "Track shots released through the gate before the coach gets there.", lighterOutcome: "Check which corner the ball reaches.",
    diagram: metricDiagram(12, 12, [player(1, 6), coach(4, 1.5)], [[4, 5], [4, 7]], [[12, 6]],
      pass([3.7, 2], [2.6, 6]), press([4.3, 2], [4, 4.8]), run([1.4, 6], [2.6, 6]), pass([2.6, 6], [12, 9])),
  }, {
    "outside-foot-finish": {
      title: "Outside Laces through the Gate", task: "Keep the hips facing goal. Finish with the outside laces to the corner on the striking side.",
      cues: ["Keep the hips square.", "Toe slightly in.", "Push with the outside laces."],
      mistake: "Swinging across the ball adds too much curl. Shorten the swing.",
      measure: "Count outside-foot shots through the gate with no extra touch to open the hips.",
      lightTask: "Roll towards the striking side and guide it through with the outside laces.",
      lightMeasure: "Count contacts off the outside laces that stay inside the gate.",
    },
    "toe-poke-finish": {
      title: "Poke It past the Block", task: "Meet the ball under the hips. Poke it through the gate before the coach reaches the cone.",
      cues: ["Keep the foot firm.", "Toe through the middle.", "No backswing."],
      mistake: "A long final stride jams the foot. Shorten the step and punch straight through.",
      measure: "Count toe pokes through the gate on the first contact, with no backswing.",
      lightTask: "Let the ball run close. Poke through the centre with one short step.",
      lightMeasure: "Count firm toe contacts without drawing the leg back.",
    },
    "shot-disguise": {
      title: "Same Approach, Two Corners", task: "Alternate targets. Keep the approach identical. Change the striking surface late and finish through the gate.",
      cues: ["Show the same run.", "Hold the hips.", "Change the foot angle late."],
      mistake: "Turning the plant foot early gives the side away. Repeat both shots off the same last step.",
      measure: "Film pairs to opposite corners. Count pairs with the same approach and a late change of foot angle.",
      lightTask: "Walk in on the same line twice. Pass to opposite corners off the same plant.",
      lighterCues: ["Same walk-in.", "Same plant.", "Turn the foot late."],
      lightMeasure: "Check whether the coach can tell the target before the plant on each pair.",
    },
  }),

  practice({
    id: "lift-over-screen", title: "Lift over the Keeper",
    sourceId: "", sourceType: "proposal", sourceTitle: "New IDP exercise", sourceNote: "A low screen marks the advancing GK.",
    minutes: 7, area: "18 × 12 m in front of goal", players: "1 player + coach",
    equipment: "Big goal, low portable net, 4 flat cones and balls",
    objective: "Lift the ball over the advancing GK with enough touch to bring it down inside the goal.",
    setup: "Place a low net 6 m from goal and a 3 m landing box behind it. Play a through pass for the striker to chase.",
    timing: twoSides, lighterEquipment: "Big goal, 6 flat cones and balls",
    lighterSetup: "Place a line of cones 6 m from goal and mark a 3 m landing box just beyond it.",
    easier: "Start from a stationary ball 3 m before the line.", harder: "Change the weight of the through pass.",
    transfer: "When the GK leaves her line, can she lift the finish over her and keep it under the bar?",
    outcome: "Count goals separately from clean lifts.", lighterOutcome: "Check the ball still carries towards goal after landing.",
    diagram: diagram([coach(7, 78), player(19, 33)], [[59, 34], [59, 65], [71, 38], [71, 61], [86, 38], [86, 61]], bigGoal,
      pass([12, 75], [41, 49]), run([24, 35], [41, 49]), pass([42, 49], [79, 49]), pass([80, 49], [94, 49])),
  }, {
    "chip-finish": {
      title: "Chip into the Landing Box", task: "From 3–4 m before the net, lift the moving ball over it to bounce in the box and roll in.",
      cues: ["Short last stride.", "Slide under it.", "Stop the swing early."],
      mistake: "A full swing carries the ball over the bar. Soften the lift.",
      measure: "Count chips clearing the net and landing in the box per playable through pass.",
      lightTask: "Use a slow roll. Lift over the cone line and land inside the box.",
      lighterCues: ["Short step.", "Lift over the line.", "Land it softly."],
      lightMeasure: "Count first bounces inside the landing box from the same distance.",
    },
  }),

  practice({
    id: "falling-ball-finish", title: "Finish the Dropping Ball",
    sourceId: "", sourceType: "proposal", sourceTitle: "New IDP exercise", sourceNote: "A side toss gives a repeatable drop.",
    minutes: 7, area: "14 × 14 m in front of goal", players: "1 player + coach",
    equipment: "Big goal, 4 flat cones and balls",
    objective: "Adjust to the drop and keep a short, clean strike below the bar.",
    setup: "Mark a 2 m square 10 m out. Toss underarm into the square from 5 m to one side. Keep the shooting lane clear.",
    timing: twoSides, lighterSetup: "Start in a 2 m square 8 m from goal. Toss gently from one side to the same spot each time.",
    easier: "Self-drop from waist height.", harder: "Move the drop one stride either side. Keep the service low.",
    transfer: "When the second ball falls in the box, can she finish without settling it?",
    outcome: "Record shots on target separately.", lighterOutcome: "Check the ball travels forward into the goal.",
    diagram: diagram([coach(35, 11), player(10, 58)], [[25, 39], [25, 61], [43, 39], [43, 61]], bigGoal,
      pass([35, 18], [34, 50]), run([15, 56], [33, 50]), pass([35, 50], [94, 44])),
  }, {
    volley: {
      title: "Meet the Drop before the Bounce", task: "Step in from outside the square. Meet the dropping ball in front below knee height, before it lands.",
      cues: ["Small steps to the drop.", "Ankle firm.", "Short swing through it."],
      mistake: "Reaching up sends it high. Let the ball drop in front of the plant foot.",
      measure: "Count clean strikes before the bounce per playable toss.",
      lightTask: "Meet the ball just above the grass and guide it towards goal.",
      lightMeasure: "Count low contacts before the ball touches the ground.",
    },
    "half-volley": {
      title: "Strike on the First Rise", task: "Move into the square as the ball drops. Strike just after its first bounce.",
      cues: ["Plant beside the bounce.", "Knee over the ball.", "Catch it on the rise."],
      mistake: "Waiting until the top of the bounce lifts the shot. Plant as the ball lands.",
      measure: "Count shots struck on the first rise below shin height per playable bounce.",
      lightTask: "Let it bounce once and guide the first rise straight ahead.",
      lightMeasure: "Count first-rise contacts with no extra step after the bounce.",
    },
  }),

  practice({
    id: "run-and-place", title: "Finish off a Diagonal Run",
    ...individual("Use the same run to finish to both corners."), goalType: "big-goal",
    minutes: 7, area: "24 × 24 m", players: "1 player + coach",
    equipment: "Big goal, 3 cones and balls",
    objective: "Control the angle of the shot while running diagonally into the box.",
    setup: "Place three cones 6 m apart on the edge of the box. Start wide. Run through the first gap onto the coach’s pass from the other side.",
    timing: twoSides, lighterPlayers: "1 player + coach",
    lighterSetup: "Start wide. Jog through a 6 m gap at the box onto a slow feed from the opposite side.",
    easier: "Walk the diagonal and plant beside a still ball.", harder: "Delay the feed or play it a stride further ahead.",
    transfer: "Can she arrive in the Shooting Zone and finish in stride?",
    outcome: "Track goals by target corner.", lighterOutcome: "Track shots inside the chosen post.",
    diagram: arrivingFinish([24, 15]),
  }, {
    "inside-foot-finish": {
      title: "Pass the Finish inside the Post", task: "Meet the feed with the broad inside of the foot. Pass the ball low to the far corner.",
      cues: ["Turn the hip out.", "Show a flat foot.", "Push through the corner."],
      mistake: "A soft ankle lets the ball skid across the foot. Hold the inside surface firm.",
      measure: "Count low inside-foot strikes on the first touch per feed in stride.",
      lightTask: "Show the broad inside surface early and pass the ball into the far corner.",
      lightMeasure: "Count contacts through the flat inside surface without a bobble.",
    },
    "shooting-across-the-body": {
      title: "Strike across the Body", task: "Use the foot nearest the touchline you started from. Bring the strike across the body towards the far post.",
      cues: ["Shorten the last stride.", "Plant alongside.", "Swing across to the far post."],
      mistake: "A plant behind the ball opens the shot too far. Step level with it.",
      measure: "Count strikes crossing the body and reaching the far third of goal per pass in stride.",
      lightTask: "Keep the diagonal run and swing across the body towards the far post.",
      lightMeasure: "Count balanced strikes across the body without a settling touch.",
    },
    "shooting-against-the-body-movement": {
      title: "Run across, Finish Back", task: "Carry the run towards the far post. Guide the ball back towards the near post without slowing the run.",
      cues: ["Keep travelling.", "Angle the foot late.", "Guide it back."],
      mistake: "Stopping to turn gives away the shot. Keep moving as the foot redirects it.",
      measure: "Count shots sent back towards the near third while the body keeps moving across.",
      lightTask: "Take two steps across the ball and steer it back towards the near post.",
      lighterCues: ["Two steps across.", "Stay balanced.", "Steer it back."],
      lightMeasure: "Count redirects back across the run with no pause.",
      diagram: arrivingFinish([24, 9], [11, 13]),
    },
  }),

  practice({
    id: "turn-and-hit", title: "Turn to Finish",
    ...individual("Check through the gate before the feed."),
    minutes: 7, area: "15 × 12 m", players: "1 player + coach",
    equipment: "2 small goals, 2 cones and balls",
    objective: "Turn the first touch into a clear line to goal.",
    setup: "Set a 3 m gate 9 m from the goals. Check through it with your back to goal. The coach passes to feet and calls the turning side.",
    timing: twoSides, lighterPlayers: "1 player + coach",
    lighterSetup: "Check through a 3 m gate with back to two small goals. Play straight into the feet.",
    easier: "Name the turning side before the pass.", harder: "Call the turning side just before the first touch.",
    transfer: "When the CB comes round one shoulder, can the 9 turn clear and shoot before cover arrives?",
    outcome: "Count goals separately from quick releases.", lighterOutcome: "Track the target hit after each turn.",
    diagram: metricDiagram(15, 12, [coach(1, 6), player(7, 6)], [[6, 4.5], [6, 7.5]], [[15, 3], [15, 9]],
      pass([1.5, 6], [5, 6]), run([6.6, 6], [5, 6]), carry([5, 6], [6.5, 7]), pass([6.5, 7], [15, 9])),
  }, {
    "finish-after-turning": {
      title: "Turn and Strike on the Next Touch", task: "Turn to the called side and shoot at that goal on your next touch.",
      cues: ["Turn towards the target.", "Plant as the hips come round.", "Short backswing."],
      mistake: "A straight first touch needs another adjustment. Turn the ball diagonally into the strike.",
      measure: "Count turns followed immediately by a strike per feed with room to turn.",
      lightTask: "Turn through the free side and strike on the second touch. Alternate shoulders.",
      lightMeasure: "Count two-touch turn-and-shoot sequences without an extra step.",
    },
  }),
];
