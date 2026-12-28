import { player, coach, individual, metricDiagram, pass, run, diagram, practice } from "./station.mjs";

const service = {
  sourceType: "proposal", sourceId: "", sourceTitle: "New IDP exercise · Heading",
  sourceNote: "Agree the heading allowance with staff first. Walk through the movement without contact between services.",
  area: "10 × 8 m", players: "1 player + coach", equipment: "4 flat markers and a ball",
  minutes: 6, timing: "1 min walk-through, 2 min each side, 1 min between. Reset between the agreed feeds.",
};

const angles = practice({
  ...service, id: "head-to-gates", title: "Head Through a Gate",
  objective: "Control the direction of the first contact.",
  setup: "Mark two 2 m gates 5 m ahead. The coach stands just outside the line to goal and tosses a soft ball at forehead height. Set the target gate before the feed.",
  lighterSetup: "Stay on the ground. Use one wide gate 3 m away and a gentle hand feed from the front.",
  lighterOutcome: "Check the ball travels towards the chosen gate.",
  easier: "Freeze the starting stance and rehearse the shoulder line without the ball.",
  harder: "Change the angle of the feed. Keep the target the same.",
  transfer: "Can she guide a dropping ball to a teammate and keep the next pass on?",
  outcome: "Record balls through the chosen gate.",
  diagram: diagram([player(18, 51), coach(52, 80)], [[83, 12], [83, 35], [83, 65], [83, 88]], [],
    pass([48, 75], [23, 52]), pass([23, 50], [86, 23])),
}, {
  "standing-header": {
    title: "Plant & Head Back", task: "Face the gate. Keep both feet down and meet the ball in front.",
    cues: ["One foot ahead.", "Eyes on the feed.", "Chest forward through contact."],
    mistake: "Lifting the heels too soon loses the base. Keep both feet down through contact.",
    measure: "Count firm forehead contacts made from a stable split stance.",
    lightTask: "Return the ball straight through the gate with both feet planted.", lightMeasure: "Check the feet stay planted through the return.",
  },
  "directional-header": {
    title: "Angle the Header", task: "Start square. Turn the shoulders to send the same feed through either gate.",
    cues: ["Adjust behind it.", "Point the shoulder at the gate.", "Guide it off the forehead."],
    mistake: "Facing the server sends the ball straight back. Change the shoulder line before contact.",
    measure: "Record headers on the chosen line per playable feed, left and right.",
    lightTask: "Set the angle before the toss. Point through the gate after contact.", lightMeasure: "Check the finish follows the shoulder line.",
  },
});

const lift = practice({
  ...service, id: "meet-the-toss", title: "Meet the Ball in the Air",
  objective: "Move under the flight and meet it near the top of the jump.",
  setup: "Mark a start and a clear take-off area 2 m ahead. The coach stands 4 m beyond it and tosses into that area. Head back towards the coach and land in balance.",
  lighterSetup: "The coach tosses to a fixed spot. Rehearse the approach and jump, then catch the ball with both hands at forehead height.",
  lighterOutcome: "Land in the marked area under control.",
  easier: "Walk the final steps to the take-off point without the ball.",
  harder: "Move the toss a step shorter or longer. Adjust the run, then jump.",
  transfer: "On a high delivery, can she meet the ball before it drops onto the defender?",
  outcome: "Check whether the coach receives without leaving the target area.",
  diagram: diagram([player(13, 50), coach(85, 50)], [[38, 36], [55, 36], [38, 64], [55, 64]], [],
    run([18, 50], [45, 50]), pass([79, 45], [47, 46]), pass([47, 53], [79, 55])),
}, {
  "jumping-header": {
    title: "Step In, Rise & Head", task: "Use a short approach. Drive up off the final step and head through the centre of the ball.",
    cues: ["Short last steps.", "Push up off the ground.", "Meet it in front."],
    mistake: "Jumping forwards carries her past the ball. Get closer before lifting off.",
    measure: "Count headers made above standing reach with a controlled landing.",
    lighterCues: ["Adjust with short steps.", "Push up.", "Catch high. Land in balance."],
    lightTask: "Drive up vertically to the catch.", lightMeasure: "Check take-off and landing stay inside the marks.",
  },
  "jump-contact-timing": {
    title: "Match the Jump to the Drop", task: "Alternate a higher and a flatter toss to the same spot. Adjust the last steps and meet each ball near the top of the jump.",
    cues: ["Match your steps to the drop.", "Wait for the flight.", "Meet it at the top."],
    mistake: "Already descending at contact. Delay the take-off on the higher toss.",
    measure: "Mark each contact as rising, at the top or descending. Separate the two flights.",
    lighterCues: ["Match the flight.", "Time the take-off.", "Catch at the top."],
    lightTask: "Catch at the top of the jump before coming down.", lightMeasure: "Compare the moment of the catch to the top of the jump.",
  },
});

const wideService = {
  ...service, ...individual("Agree the heading allowance with staff. Walk through between feeds."),
  area: "16 × 16 m", goalType: "big-goal", equipment: "Big goal, 2 flat markers and a ball",
};

const finish = practice({
  ...wideService, id: "near-post-flight", title: "Attack the Near Post",
  objective: "Arrive across the line of a cross and direct the header on goal.",
  setup: "Start 11 m from goal. Mark a finish point 6 m out, in line with the near post. The coach gives a soft feed from the side. Attack the finish point.",
  lighterSetup: "Start a step from the finish point. The coach tosses gently from 3 m to the side. Stay on the ground.",
  lighterOutcome: "Record whether the header reaches the named side.",
  easier: "Start at the finish point and rehearse the angle without a run.",
  harder: "Vary the height of the feed and the starting angle.",
  transfer: "Can the 9 cross the CB’s front shoulder and finish a wide delivery?",
  outcome: "Separate efforts on target from clean contacts.",
  diagram: metricDiagram(16, 16, [player(5, 8, "9"), coach(10, 1)],
    [[4.5, 8.5], [10, 4.34]], [[16, 8]], run([5.4, 7.7], [10, 4.34]), pass([10, 1.4], [10, 4.34]), pass([10, 4.34], [16, 11])),
  lighterDiagram: metricDiagram(16, 16, [player(9, 5, "9"), coach(10, 1.34)],
    [[8.5, 5.5], [10, 4.34]], [[16, 8]], run([9.3, 4.8], [10, 4.34]), pass([10, 1.7], [10, 4.34]), pass([10, 4.34], [16, 11])),
}, {
  "attacking-header": {
    title: "Arrive & Head on Goal", task: "Get in line with the feed. Make firm contact and head towards the open half of goal.",
    cues: ["Arrive as it drops.", "Body behind the ball.", "Head through the target."],
    mistake: "Waiting at the marker kills the run. Leave a step to attack the ball.",
    measure: "Count firm first contacts towards the chosen half per playable service.",
    lightTask: "Take one step to direct the ball at the far half.", lightMeasure: "Check the body is behind contact.",
  },
  "glancing-header": {
    title: "Glance Across Goal", task: "Run across the flight. Use the pace of the cross to glance the ball inside the far post.",
    cues: ["Run across it.", "Brush the side with the forehead.", "Let the pace take it on."],
    mistake: "Meeting it square sends it back to the server. Keep moving across the flight.",
    measure: "Count controlled changes of direction that carry the ball towards the far post.",
    lightTask: "Use the feed’s pace to guide it across goal.", lightMeasure: "Check the ball carries on after a light contact.",
  },
});

const defend = practice({
  ...wideService, id: "head-outside-box", title: "Head Out of the Middle",
  objective: "Meet the cross and send it away from the central shooting lane.",
  area: "22 × 22 m", equipment: "Big goal, 4 flat markers and a ball",
  setup: "Set two 4 m gates 18 m from goal, one on each side. Start 9 m from goal. The coach serves from wide. Step into the flight and head through the far gate.",
  lighterEquipment: "Big goal, 2 flat markers and a ball",
  lighterSetup: "Use one 4 m gate 5 m ahead. The coach tosses from 3 m to the side. Stay on the ground.",
  lighterOutcome: "Check which side of the box the ball leaves.",
  easier: "Bring the exit gate closer and fix the service point.",
  harder: "Switch delivery sides and change the target. Keep the landing space clear.",
  transfer: "When the cross comes in, can she head it wide for a teammate to win the second ball?",
  outcome: "Record headers that leave the central shooting lane.",
  diagram: metricDiagram(22, 22, [player(13, 11, "CB"), coach(11, 2)],
    [[4, 2], [4, 6], [4, 16], [4, 20]], [[22, 11]], pass([11, 2.5], [11, 10]), run([12.6, 10.8], [11, 10]), pass([11, 10], [4, 18])),
  lighterDiagram: metricDiagram(22, 22, [player(11, 11, "CB"), coach(11, 8)],
    [[6, 12], [6, 16]], [[22, 11]], pass([11, 8.5], [11, 10.6]), pass([10.6, 11.2], [6, 14])),
}, {
  "defensive-header": {
    title: "Head Clear to the Far Side", task: "Adjust behind the ball, turn the shoulders out and drive the header high and wide.",
    cues: ["Step towards the flight.", "Face the wide target.", "Drive through the lower half."],
    mistake: "Heading straight down keeps it in the box. Get under the flight and drive up and out.",
    measure: "Count headers that leave the box on the chosen side per playable cross.",
    lightTask: "Direct the header up and away from goal.", lightMeasure: "Check the shoulder line and first direction.",
  },
  "heading-under-contact": {
    title: "Hold the Line & Head Clear", players: "1 player + coach",
    equipment: "Big goal, 2 flat markers and a ball",
    setup: "Set one 4 m gate 5 m ahead and wide. Coach steps alongside before the toss. Self-toss straight up with both feet planted. The coach holds light, steady contact.",
    harder: "Move the gate to the other side. Keep the contact light.",
    task: "Stay on the ground. Hold the base through light, steady contact and head towards the far gate. No jump or challenge.",
    cues: ["Set a strong base.", "Arms clear of the coach.", "Forehead through the target."],
    mistake: "Leaning on the coach loses the line. Stay over your own feet.",
    measure: "Count headers directed wide while holding balance through shoulder contact.",
    lightTask: "Hold a split stance and guide the ball through the gate.", lightMeasure: "Check balance without a marker. Assess contact separately.",
    diagram: metricDiagram(22, 22, [player(11, 11, "CB"), coach(11, 9)],
      [[6, 12], [6, 16]], [[22, 11]], pass([10.6, 11.2], [6, 14])),
    lighterCues: ["Set a split stance.", "Keep your balance.", "Head towards the gate."],
  },
});

export const headingStations = [angles, lift, finish, defend];
