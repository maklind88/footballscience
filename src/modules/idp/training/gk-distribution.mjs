import { practice, diagram, individual, metricDiagram, player, coach, run, pass } from "./station.mjs";

const service = {
  sourceId: "", sourceType: "proposal", sourceTitle: "New IDP exercise · GK distribution",
  sourceNote: "Start with the ball in the GK’s hands. Train each side separately.",
  area: "30 × 24 m", players: "GK + coach as receiver", equipment: "6 cones and balls",
  minutes: 6, timing: "Two 2½ min blocks with 1 min between. Switch sides.",
};

const roll = practice({
  ...service, ...individual("Start with the ball in hand. Roll into the coach’s first step."),
  id: "gk-roll-to-cb", title: "Roll to the Away Foot",
  area: "15 × 12 m", equipment: "4 cones and balls",
  objective: "Give the receiver a first touch away from pressure.",
  setup: "Mark a 2 m gate on each side, 10 m from the GK. The coach checks to one gate as the GK secures the ball.",
  lighterSetup: "Move the gates to 6 m. The coach offers one foot from a fixed spot.",
  lighterOutcome: "Check the coach can play without moving her feet.",
  easier: "Roll from a stationary split stance to a wider gate.",
  harder: "The coach checks one way, then leaves through the other gate. Match her stride.",
  transfer: "After a catch, can the GK roll into the CB’s first step before the 9 closes?",
  outcome: "Count rolls that let the coach play forward with the next touch.",
  diagram: metricDiagram(15, 12, [player(2, 6, "GK"), coach(13, 6)],
    [[11.6, 2.2], [11.6, 4.2], [11.6, 7.8], [11.6, 9.8]], [],
    run([12.9, 5.6], [11.8, 3.2]), pass([2.5, 5.85], [11.8, 2.9])),
  lighterDiagram: metricDiagram(15, 12, [player(2, 6, "GK"), coach(7.5, 2.4)],
    [[6.8, 1.4], [6.8, 3.4], [6.8, 8.6], [6.8, 10.6]], [], pass([2.4, 5.7], [7.3, 2])),
}, {
  "underarm-roll": {
    title: "Roll to the Away Foot", task: "Roll through the gate to the foot furthest from the centre.",
    cues: ["Step at her foot.", "Release by the grass.", "Follow the ball through."],
    mistake: "A high release makes it bounce. Lower the hand as the front knee bends.",
    measure: "Count rolls that stay on the grass and meet the outside foot.",
    lightTask: "Roll through the gate directly to that foot.", lightMeasure: "Count rolls with no bounce before the gate.",
  },
});

const throws = practice({
  ...service, id: "gk-release-runner", title: "Release the Wide Runner",
  objective: "Find the moving receiver without slowing her down.",
  setup: "Mark a 5 m receiving gate in each wide lane, 18 m from the GK. Mark the runner’s starts 6 m short of the gates. The coach sets off up one side as the GK gathers.",
  lighterSetup: "Use one lane. Bring the gate to 10 m. The coach walks into it on a fixed call.",
  lighterOutcome: "Check the coach keeps walking through the catch or touch.",
  easier: "Fix the release point and throw to a stationary receiver.",
  harder: "Change the speed of the run. Keep the first touch going forward.",
  transfer: "Can the GK release the winger early enough to attack the weak side?",
  outcome: "Count receptions in stride. Separate late releases from poor flight.",
  diagram: diagram([player(13, 50, "GK"), coach(49, 19)],
    [[48, 10], [48, 90], [79, 10], [79, 30], [79, 70], [79, 90]], [],
    run([54, 19], [80, 19]), pass([18, 49], [80, 21])),
}, {
  "overarm-throw": {
    title: "Throw Over the First Line", task: "Use an overarm throw. Drop it beyond the first cone and into the runner’s path.",
    cues: ["Opposite foot forward.", "Arm over the shoulder.", "Finish towards her run."],
    mistake: "A flat early release hits the first line. Reach up through the throw.",
    measure: "Count throws clearing the start cone and dropping into stride before the gate.",
    lightTask: "Use the same high release to drop the ball in front.", lightMeasure: "Check the first bounce lands ahead of the receiver.",
  },
  "sidearm-throw": {
    title: "Fast Sidearm into Stride", task: "Throw from beside the hip on a low flight. Lead the coach through the gate.",
    cues: ["Step into the lane.", "Sweep past the hip.", "Finish low towards her feet."],
    mistake: "The arm lifts and the ball hangs. Keep the hand on the same line through release.",
    measure: "Count low throws that reach the runner below knee height without breaking stride.",
    lightTask: "Keep the arm low and hit the leading foot.", lightMeasure: "Count low releases that reach the named foot.",
  },
});

const fromHands = practice({
  ...service, id: "gk-kick-from-hands", title: "Hit the Wide Landing Zone",
  area: "45 × 30 m", players: "GK + coach", equipment: "5 cones and balls",
  minutes: 8, timing: "Two 3 min blocks with 2 min between. Reset each ball and change target side.",
  objective: "Reach the wide player with the chosen flight from the hands.",
  setup: "Mark the release spot and an 8 × 8 m target 30 m away in the wide lane. The coach stands outside the target and calls the landing spot.",
  lighterSetup: "Shorten the distance to 15 m. Rehearse the drop, reset, then kick at half pace towards the same box.",
  lighterOutcome: "Track the first bounce after the strike.",
  easier: "Hold the start position. Rehearse the release and catch the ball again.",
  harder: "Move the target to the other side. Take two steps after a catch before kicking.",
  transfer: "After a regain, can the GK find the winger beyond the first line?",
  outcome: "Record first landings inside the target and balls that run out.",
  diagram: diagram([player(12, 57, "GK"), coach(90, 55)],
    [[17, 67], [70, 9], [92, 9], [70, 36], [92, 36]], [],
    run([17, 55], [23, 51]), pass([23, 51], [80, 23])),
}, {
  "side-volley": {
    title: "Side Volley to the Winger", task: "Release across the body and strike before the bounce. Keep the flight low and fast.",
    cues: ["Drop across the body.", "Lean away from the kicking leg.", "Drive the instep through."],
    mistake: "Dropping too close jams the swing. Give the kicking leg room to travel across.",
    measure: "Count clean strikes before the bounce with a flat flight into the wide lane.",
    lightTask: "Make one short step and volley before the bounce.", lightMeasure: "Check contact is clean and clear of the standing leg.",
  },
  "drop-kick": {
    title: "Drop Kick to the Wide Target", task: "Drop ahead of the striking foot. Drive through the ball just as it comes off the grass.",
    cues: ["Drop in front.", "Plant by the bounce.", "Catch the first rise."],
    mistake: "A late swing gets under the ball. Start the leg as the ball drops.",
    measure: "Count first-rise contacts that hold their line towards the target.",
    lightTask: "Let it bounce once and meet it on the rise.", lightMeasure: "Check the plant foot lands beside the bounce.",
  },
});

const restart = practice({
  ...service, id: "gk-drive-wide", title: "Drive the Restart Wide",
  ...individual("Mark the ball position and repeat the same approach from both sides."),
  area: "38 × 36 m", equipment: "8 cones and balls", minutes: 8,
  timing: "Two 3 min blocks with 2 min between. Switch the target side.",
  objective: "Drive a stationary ball beyond the first line into the opposite wide lane.",
  setup: "Set the ball 5 m from the start line. Mark two 8 m squares with centres 30 m from the ball, one on each side. The coach shows in one square.",
  lighterSetup: "Use one 8 m square with its centre 18 m from the ball. Set the ball still and keep the same angle each time.",
  lighterEquipment: "4 cones and balls",
  lighterOutcome: "Check first contact in the square.",
  easier: "Mark the plant spot. Strike off two steps towards the centre of the square.",
  harder: "Show the receiving side later. Keep the run-up consistent to both sides.",
  transfer: "When pressure comes to one side in Build Up with GK, can she reach the free player opposite?",
  outcome: "Count deliveries the receiver controls inside the square.",
  diagram: metricDiagram(38, 36, [player(1, 20, "GK"), coach(34.8, 9.6)],
    [[29.8, 5.6], [37.8, 5.6], [29.8, 13.6], [37.8, 13.6], [29.8, 22.4], [37.8, 22.4], [29.8, 30.4], [37.8, 30.4]], [],
    run([1.5, 19.75], [5, 18]), pass([5, 18], [33.8, 9.6])),
  lighterDiagram: metricDiagram(38, 36, [player(2, 19.5, "GK"), coach(20.4, 7.2)],
    [[15.4, 3.2], [23.4, 3.2], [15.4, 11.2], [23.4, 11.2]], [],
    run([2.5, 19.25], [5, 18]), pass([5, 18], [19.4, 7.2])),
}, {
  "driven-goal-kick": {
    title: "Drive the Restart Wide", task: "Take an angled run-up and drive through the lower half towards the coach.",
    cues: ["Same angle into the ball.", "Plant alongside.", "Firm ankle. Drive through."],
    mistake: "The plant foot lands too far behind and the ball climbs. Finish the last step beside it.",
    measure: "Count clean instep strikes that hold a driven flight on the target line.",
    lightTask: "Use a short approach and drive at half pace.", lightMeasure: "Check the plant and strike repeat from the same spot.",
  },
});

export const goalkeeperDistributionStations = [roll, throws, fromHands, restart];
