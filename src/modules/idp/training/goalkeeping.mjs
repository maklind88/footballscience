import { player, coach, pass, run, diagram, practice, individual, metricDiagram } from "./station.mjs";

const gk = (x, y) => player(x, y, "GK");
const handling = {
  sourceId: "", sourceType: "proposal", sourceTitle: "New IDP exercise · Goalkeeping",
  sourceNote: "Work with the GK coach. Agree the service and reset after each rep.",
  players: "GK + coach", minutes: 6, timing: "Two 2½ min blocks. Rest 1 min between blocks.",
};

const feet = practice({
  ...handling, id: "gk-match-the-angle", title: "Across the Goal",
  area: "10 × 8 m", equipment: "5 cones and balls",
  objective: "Cover a short or long gap and arrive ready to save.",
  setup: "Mark three spots across a 6 m goal and two service points 8 m away. Start central. The coach moves the ball to a new angle.",
  lighterSetup: "The coach walks between the two service points. Move between the three spots without a shot.",
  lighterOutcome: "Freeze on the coach’s cue. Can she move either way?",
  easier: "Start a stride from the target spot. Walk it first.",
  harder: "Mix a short shift with a switch across goal. Vary when the shot comes.",
  transfer: "Can she cover the ground on a square pass and still push back across goal?",
  outcome: "Count shots held or steered wide after the move.",
  diagram: diagram([gk(82, 50), coach(18, 26)], [[82, 15], [82, 50], [82, 85], [18, 14], [18, 85]], [],
    run([18, 34], [18, 75]), run([82, 58], [82, 73]), pass([24, 75], [78, 69])),
}, {
  "goalkeeper-footwork": {
    title: "Shift, Cross Over & Set", task: "Shuffle to the near spot or cross over to cover the longer gap. Set for a low shot.",
    cues: ["Push off the far foot.", "Cross over for distance.", "Shorten the last two steps."],
    mistake: "Feet cross at the strike. Finish with a short side step.",
    measure: "Count shifts that finish square and balanced at contact. Split short and long moves.",
    lightTask: "Finish square to the ball at each stop.", lightMeasure: "Count stops with no extra step.",
  },
});

const hands = practice({
  ...handling, id: "gk-hands-to-line", title: "Take the Ball Cleanly",
  area: "8 × 5 m", equipment: "2 cones and balls",
  objective: "Secure the feed at the first attempt. Finish ready to distribute.",
  setup: "Mark a 3 m gate. Start in the middle. From 7 m the coach serves a stride either side. Return the ball and reset.",
  lighterSetup: "Start square to the coach 4 m away. Take a gentle central feed, hold it, then return it.",
  lighterOutcome: "Check the ball is secure before the return.",
  easier: "Stay central. Fix the height for a full set.",
  harder: "Vary the side and pace while keeping the height consistent.",
  transfer: "Can she hold the first shot and start the attack before the press arrives?",
  outcome: "Count clean holds and loose balls separately.",
  diagram: diagram([gk(80, 50), coach(17, 50)], [[88, 22], [88, 78]], [],
    pass([23, 49], [76, 34]), run([80, 42], [79, 34]), pass([75, 38], [23, 55])),
}, {
  "low-catch": {
    title: "Catch Below the Waist", task: "Serve just above the shin. Step across and gather it in front of the knees.",
    cues: ["Get behind it.", "Lower the hips.", "Little fingers close. Bring it in."],
    mistake: "Reaching down with straight legs leaves a gap. Drop the hips first.",
    measure: "Count low feeds gathered before the ball touches the legs.",
    lightTask: "Serve knee high.", lightMeasure: "Check both hands meet the ball in front of the knees.",
  },
  "mid-height-catch": {
    title: "Soft Hands at Chest Height", task: "Serve between waist and shoulders. Meet the ball out in front and draw it in.",
    cues: ["Line up the chest.", "Hands behind the ball.", "Soften the elbows."],
    mistake: "Rigid arms spill the ball. Let the hands travel back with it.",
    measure: "Count chest-high feeds secured without a second grab.",
    lightTask: "Serve chest high with both hands.", lightMeasure: "Check the elbows give as the ball arrives.",
  },
  "high-catch": {
    title: "Catch Above the Head", task: "Serve above the head within standing reach. Move under the line, reach in front and bring it in.",
    cues: ["Step under the flight.", "Hands high and in front.", "Bring it straight to the chest."],
    mistake: "The ball drops behind the head. Adjust the last step and catch earlier.",
    measure: "Count high feeds held above the forehead on first contact.",
    lightTask: "Toss just above eye level. Reach up in front.", lightMeasure: "Check both hands stay behind the ball.",
  },
  scoop: {
    title: "Scoop the Rolling Ball", task: "Roll the ball along the ground. Step into line, sweep it off the turf and secure it.",
    cues: ["Feet behind the line.", "Hands along the grass.", "Chest over the ball."],
    mistake: "Hands arrive late and the ball hits the feet. Get low as the ball travels.",
    measure: "Count rolls gathered off the turf without a bobble or foot contact.",
    lightTask: "Roll straight to the feet.", lightMeasure: "Check both hands get to the grass before the ball arrives.",
  },
});

const reach = practice({
  ...handling, id: "gk-reach-wide", title: "Reach the Corners",
  area: "12 × 10 m", equipment: "Goal, 4 flat markers and balls",
  objective: "Push into the ball’s line and deal with the shot away from the centre.",
  setup: "Start central. Mark a channel outside each post. From 10 m the coach serves to an agreed side. Keep the landing space clear. Reset between feeds.",
  lighterSetup: "Work from a set base on a clear surface. The coach gives a soft feed to one side within easy reach. Reset after each action.",
  lighterOutcome: "Check the finish before adding distance.",
  easier: "Bring the feed closer to the body and fix the side.",
  harder: "Keep the service height. Remove the early call of left or right.",
  transfer: "On a shot across goal, can she keep the second ball away from the 9?",
  outcome: "Record holds, wide rebounds and central rebounds separately.",
  diagram: diagram([gk(81, 50), coach(14, 50)], [[76, 12], [94, 12], [76, 88], [94, 88]], [[94, 50]],
    pass([20, 49], [83, 31]), run([81, 42], [82, 32])),
}, {
  "collapse-dive": {
    title: "Drop & Hold", task: "Roll the ball just outside the foot. Take a short step, lower the near hip and hold it on the ground.",
    cues: ["Short step to the ball.", "Lower hand behind it.", "Top hand secures it."],
    mistake: "The ball runs under the arm. Put the lower hand in its path early.",
    measure: "Count low balls held on the first drop on each side.",
    lightTask: "Roll beside the knee from a low start. Gather on the side.", lightMeasure: "Check the lower hand stops the roll.",
  },
  "extension-dive": {
    title: "Push Beyond Standing Reach", task: "Serve beyond standing reach at waist height. Drive off the near leg and extend both hands towards the ball.",
    cues: ["Load the near leg.", "Push out to the ball.", "Hands lead. Land on the side."],
    mistake: "Jumping straight up loses reach. Push across the goal towards the feed.",
    measure: "Count services reached with the hands ahead of the shoulder. Split by side.",
    lighterCues: ["Weight on the near leg.", "Push across the goal.", "Hands to the ball."],
    lightTask: "Use a short lateral push to catch at waist height without diving.", lightMeasure: "Check the push travels across goal.",
  },
  parrying: {
    title: "Parry Beyond the Post", task: "Serve a firm ball wide of the shoulder. Turn it into the outside channel with the palm.",
    cues: ["Meet it in front.", "Firm palm.", "Push wide of the post."],
    mistake: "A square palm puts it back in front of goal. Turn the wrist out through contact.",
    measure: "Count deliberate parries into the wide channel per reachable shot.",
    lightTask: "Guide a tossed ball into the same channel with one hand.", lightMeasure: "Check where the ball lands after palm contact.",
    diagram: diagram([gk(81, 50), coach(14, 50)], [[76, 12], [94, 12], [76, 88], [94, 88]], [[94, 50]],
      pass([20, 50], [81, 32], [89, 9]), run([81, 42], [81, 33])),
  },
  tipping: {
    title: "Fingertips Round the Post", task: "Toss towards the high corner. Extend the wrist at full reach to take the ball outside the post.",
    cues: ["Push up and across.", "Reach through the wrist.", "Fingertips take it wide."],
    mistake: "A bent wrist cuts the reach. Finish the hand beyond the ball.",
    measure: "Count last touches that take a high feed outside the frame.",
    lightTask: "Tip a high toss beyond a cone while staying on the feet.", lightMeasure: "Check the fingers finish towards the outside target.",
    diagram: diagram([gk(81, 50), coach(14, 50)], [[76, 12], [94, 12], [76, 88], [94, 88]], [[94, 50]],
      pass([20, 49], [85, 30], [97, 15]), run([82, 42], [85, 31])),
  },
});

function serveCross(punch, light) {
  const target = [9, 11];
  const serverY = light ? 6 : 1;
  return metricDiagram(16, 22, [gk(16, 11), coach(9, serverY)],
    [[7.5, 9.5], [10.5, 9.5], [7.5, 12.5], [10.5, 12.5]], [[16, 11]],
    pass([9, serverY + 0.5], target, ...(punch ? [[3, 19]] : [])), run([15.5, 11], target));
}

const cross = practice({
  id: "gk-own-the-cross", title: "Meet the Cross",
  ...individual("Leave the landing area clear. Switch sides between sets."), goalType: "big-goal",
  area: "16 × 22 m", players: "GK + coach", equipment: "Big goal, 4 flat markers and balls",
  minutes: 8, timing: "Two 3 min blocks, 2 min between. Switch the side of service.",
  objective: "Meet the delivery before it drops into the central finishing lane.",
  setup: "Mark a 3 m square centred 7 m from goal. Start on the goal line. The coach clips a ball into the square from 10 m to one side. Move to meet it.",
  lighterSetup: "Walk from the line into the same box. The coach tosses from 5 m to the centre. Work without traffic.",
  lighterOutcome: "Finish in balance and face the next ball.",
  easier: "Use a hand feed to one fixed spot. Walk the path first.",
  harder: "Alternate a flatter delivery with a higher one. Vary the depth.",
  transfer: "Can she meet the cross at the Highest Point?",
  outcome: "Count deliveries that leave no immediate finish.",
  diagram: serveCross(false, false), lighterDiagram: serveCross(false, true),
}, {
  punching: {
    title: "Punch Past the Central Lane", task: "Serve a ball to punch. Drive both fists through the lower half towards the far side.",
    cues: ["Move through the flight.", "Fists together in front.", "Finish high and wide."],
    mistake: "Bent elbows at contact leave it central. Extend through the ball.",
    measure: "Count clean punches beyond the far edge of the service box.",
    lightTask: "Punch from a standing base towards the far side.", lightMeasure: "Check both fists meet the lower half together.",
    diagram: serveCross(true, false), lighterDiagram: serveCross(true, true),
  },
  "cross-claiming": {
    title: "Come & Claim", task: "Adjust the last steps, take off towards the cross and catch it above the head. Secure it as you land.",
    cues: ["Last steps to the flight.", "Catch high in front.", "Bring it in on landing."],
    mistake: "Drifting under it forces a catch behind the head. Take off from a step deeper.",
    measure: "Count crosses held at the first attempt through landing.",
    lightTask: "Reach into the flight and hold the catch on the feet.", lightMeasure: "Check the catch is in front of the forehead.",
  },
});

const closeRange = practice({
  ...handling, id: "gk-close-range", title: "Set for the Close Finish",
  area: "10 × 8 m", equipment: "4 cones and balls",
  objective: "Close the space and make the save from a balanced base.",
  setup: "Mark a 4 m goal and a line 2 m in front. Move out to the line as the coach takes a touch. The coach passes low from 6 m away and stays outside the line.",
  lighterSetup: "Start on the line. The coach rolls a ball from a fixed spot to the agreed side. Hold the finish, then reset.",
  lighterOutcome: "Check the ball stays out of the cone goal.",
  easier: "Show the side early and slow down the service.",
  harder: "Change the angle of approach. Keep the final touch away from the GK.",
  transfer: "When the 9 breaks through, can she brake and cover the low finish?",
  outcome: "Count saves and where the rebound goes.",
  diagram: diagram([gk(86, 50), coach(18, 40)], [[91, 23], [91, 77], [63, 21], [63, 79]], [],
    run([81, 50], [63, 50]), pass([24, 41], [63, 56])),
}, {
  "1v1-spread-save": {
    title: "Brake & Spread", task: "On a finish just outside the frame of the body, spread into the ball’s line. Reset to the feet.",
    cues: ["Brake on the touch.", "Extend the near leg. Fold the other.", "Hands wide beside the hips."],
    mistake: "Spreading on the first touch commits too early. Stay up until the strike.",
    measure: "Count strikes met with a balanced spread and both hands open.",
    lightTask: "Walk through the spread towards a stationary ball before the roll.", lightMeasure: "Check the hands stay open through the shape.",
  },
  "low-block-save": {
    title: "Close the Gap at Ground Level", task: "Serve through the middle. Drop one knee behind the opposite heel and block the finish between the feet.",
    cues: ["Sink as she strikes.", "Knee behind the heel.", "Hands low beside the legs."],
    mistake: "A wide knee leaves daylight. Narrow the gap before the ball arrives.",
    measure: "Count low blocks with no gap between heel and knee.",
    lighterSetup: "Start on the line. The coach rolls from a fixed spot. Reset after each block.",
    lightTask: "Roll centrally. Make a compact barrier before contact.", lightMeasure: "Check the ball cannot pass under the hips.",
  },
  "foot-save": {
    title: "Fast Foot to the Corner", task: "Pass just outside the GK’s base. Push the nearest foot across the ball’s path and guide it out.",
    cues: ["Weight forward.", "Nearest foot across.", "Ankle firm. Turn it wide."],
    mistake: "Sitting back slows the foot. Keep the chest over the knees.",
    measure: "Count contacts with a firm foot that send the ball outside the goal.",
    lightTask: "Meet the roll with the inside of the near foot and steer it wide.", lightMeasure: "Check the ankle holds through contact.",
  },
});

const secondSave = practice({
  ...handling, id: "gk-next-save", title: "Back Up for the Second Shot",
  area: "10 × 8 m", equipment: "2 cones and two balls per pair of saves",
  objective: "Get back into a balanced set facing the second shot.",
  setup: "Mark a 5 m goal. From 8 m roll the first ball wide. The GK gathers low, puts it clear and gets up. Feed the second ball to the other side once the GK faces you.",
  lighterSetup: "Start on one hip without the first ball. Get up facing the coach. Wait for a clear set before a soft roll.",
  lighterOutcome: "Check balance before returning the ball.",
  easier: "Pause after the recovery and check the set.",
  harder: "Vary the second angle once the first ball is clear.",
  transfer: "After the first save, can she get back across for the rebound?",
  outcome: "Record second saves per pair of playable feeds.",
  diagram: diagram([gk(83, 50), coach(14, 50)], [[93, 19], [93, 81]], [],
    pass([20, 48], [78, 27]), run([79, 31], [74, 53]), pass([20, 53], [81, 68])),
}, {
  "recovery-save": {
    title: "Back Up for the Second Shot", task: "Bring the lower knee under the body and push up facing the next ball.",
    cues: ["Knee under the hips.", "Push up facing the ball.", "Feet down for the next shot."],
    mistake: "Turning away to stand costs the second save. Keep the chest towards the server.",
    measure: "Count recoveries set before the second strike.",
    lightTask: "Finish on both feet before the roll.", lightMeasure: "Count balanced recoveries without a turn away.",
  },
});

export const goalkeeperSaveStations = [feet, hands, reach, cross, closeRange, secondSave];
