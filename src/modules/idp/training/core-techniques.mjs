import { carry, metricDiagram, pass, player, practice, run } from "./station.mjs";

// These practices share equipment. The skill sets the contact, coaching
// cue and test for each player, including the lower-pressure version.
function contact(title, task, cue, lightTask, lightMeasure) {
  return { title, task, cue, lightTask, lightMeasure };
}

const contacts = {
  "drive-release": contact("Receive, Drive & Release",
    "Push into the running line. Pass straight off the last carry touch.", "Plant in stride.",
    "Walk through the gate and release off the next step.", "Count pass releases with no extra touch at walking pace."),
  "close-control-carrying": contact("Keep Both Exits Open",
    "Use quick touches under your hips until the coach steps.", "Keep it inside your stride.",
    "Use one touch per step through the gate.", "Count runs with a touch on every step through the middle."),
  "receiving-on-the-half-turn": contact("Receive on the Half Turn",
    "Meet the pass on the back foot and turn towards the goal as it arrives.", "Back foot through the gate.",
    "Open one hip and turn through the gate on the rolling feed.", "Count slow feeds turned through the gate with one touch."),
  "cushion-touch": contact("Take the Pace off the Feed",
    "Give with the ball. Leave the next touch within one step.", "Soften the ankle on contact.",
    "Draw the foot back slightly as the ball arrives.", "Count rolls that settle within one step without bouncing."),
  "directional-first-touch": contact("First Touch Away from Pressure",
    "Angle the contact past the tackling foot and follow it.", "Touch across her front foot.",
    "Point the receiving surface towards the open side.", "Count first touches that clear the named cone."),
  "first-touch-into-a-drive": contact("Receive into the First Running Stride",
    "Push the ball into space and accelerate off the same foot.", "First touch into your run.",
    "Take a rolling pass into a jog without stopping the ball.", "Count first touches met in stride on the next step."),
  "passing-to-the-away-foot": contact("Play to the Away Foot",
    "A strikes through the middle of the ball towards B’s back foot.", "Plant towards the away foot.",
    "B holds one foot open. A passes to that foot.", "Count soft passes B can play without moving the supporting foot."),
  "line-breaking-pass": contact("Play Through Both Gates",
    "A drives the ball flat through both gates to B.", "Firm ankle through the ball.",
    "A uses a compact swing through the middle gate line.", "Count flat passes that clear both gates without clipping a cone."),
  "across-body-receiving": contact("Take the Ball across Your Body",
    "B lets the ball pass the front leg and guides it outside the far hip.", "Clear the front knee.",
    "B takes a slow pass across the standing leg.", "Count touches clearing the front leg without an extra step."),
  "open-body-receiving": contact("Open Up to Either Goal",
    "B sets the support foot side-on before contact and takes the pass forward.", "Open the hips early.",
    "B holds an open stance and takes the pass towards the called side.", "Count slow feeds received without resetting the feet."),
  "receiving-with-defender-behind": contact("Receive with a Defender Behind",
    "Meet the return side-on and cushion it away from the defender.", "Far foot at contact.",
    "Hold the defender on one shoulder as the return comes in.", "Count returns kept within reach on the open side."),
  "ball-protection": contact("Keep the Return under Pressure",
    "Bend the knees, stay side-on and keep the hip between the ball and the challenge.", "Put your hip across.",
    "Hold the return for two steps with the partner stationary.", "Count two-step holds with the ball hidden behind the hip."),
  "first-touch-turn": contact("Turn off the Rebound",
    "Roll the first touch around the defender’s front foot.", "Turn with the first contact.",
    "Guide the rebound past a fixed shoulder on the first touch.", "Count turns that beat the marker without a second touch."),
  "turn-under-contact": contact("Turn through Shoulder Pressure",
    "Set a wide base. Pivot on the standing foot as the coach leans in.", "Stay low through the turn.",
    "Rehearse the pivot with no contact.", "Check the ball stays within a stride through the unopposed pivot."),
  "protect-ball-with-far-foot": contact("Carry on the Far Foot",
    "Keep the ball on the foot away from the recovering coach.", "Keep the near hip between you.",
    "Match each walking step with a far-foot touch.", "Count consecutive far-foot contacts with the coach alongside."),
  "carrying-across-the-defender": contact("Carry across the Recovery Line",
    "Take a diagonal touch across the coach’s path, then step in front.", "Cross her line in stride.",
    "Walk the diagonal and take two straight touches.", "Count exits where both steps follow the diagonal touch."),
  "outside-turn": contact("Outside Foot Turn",
    "Turn the toe in and hook the ball back across the running line.", "Turn the toe in.",
    "Use one slow hook to change direction.", "Count hooks that change the angle without stopping the ball."),
  "outside-foot-carrying": contact("Carry on the Outside of the Boot",
    "Use the outside of the same boot for each touch along the diagonal.", "Little toe down.",
    "Use three light outside touches between the first two cones.", "Count diagonals completed with three outside touches."),
  "change-of-direction-with-ball": contact("Change Direction through Three Gates",
    "Push off the outside leg and cut the ball across the body.", "Plant wide of the ball.",
    "Plant and cut towards the same cone each time.", "Count clean changes of direction off one plant."),
  "explosive-exit": contact("Exit Past the Front Foot",
    "Push beyond the reach of the challenge and sprint onto that touch.", "Drive off the standing leg.",
    "Push the rolling feed through the open side with one touch.", "Count exits where two steps take you back to the ball."),
  "shooting-on-the-move": contact("Finish across Goal in Stride",
    "W shortens the last step and strikes through the rolling ball.", "Plant as it rolls past.",
    "W guides the rolling pass across goal without breaking the jog.", "Count strikes with no stutter step at jogging speed."),
  "first-time-finish": contact("Meet the Pass First Time",
    "W opens the foot and redirects the feed across goal first time.", "Show the inside early.",
    "W uses the pace of the feed and finishes first time.", "Count controlled first contacts towards the far corner."),
  "through-pass": contact("Split the Mannequins",
    "S steps towards the gap and drives the pass between the mannequins.", "Keep the pass flat.",
    "S plays through a fixed gap at half pace.", "Count passes through the gap without touching either mannequin."),
  "passing-into-the-runners-path": contact("Lead the Run Behind",
    "S plays one stride ahead of W so she can strike on the move.", "Lead her next step.",
    "S rolls the ball into the runner’s jogging stride.", "Count feeds W can meet without slowing down."),
  "one-touch-pass": contact("Play off the Return First Time",
    "Use the inside of the foot to redirect the return with one touch.", "Keep the ankle firm.",
    "Play the slow return to the agreed goal first time.", "Count first-time redirects inside the target."),
  "pass-weight-and-accuracy": contact("Match the Weight to the Target",
    "Keep the pass flat. Change the backswing to hit the centre of the goal at the agreed pace.", "Match the swing to the distance.",
    "Pass to the centre of one goal from the same return angle.", "Count passes that hit the centre at the agreed speed."),
  "controlled-1v1-approach": contact("Brake into the Duel",
    "D shortens the last three steps before A makes contact.", "Brake before the touch.",
    "D closes at walking pace and pauses in a balanced stance.", "Count balanced stops without an extra recovery step."),
  "side-on-body-position": contact("Open the Hips on the Rebound",
    "D staggers the feet as the ball goes wide. Keep the knees soft.", "One foot ahead.",
    "Hold a side-on stance as the ball reaches the board.", "Check the hips stay open on each slow return."),
  "reacceleration": contact("Go Again after the Pass",
    "D brakes, pushes off the outside foot and matches A’s next two steps.", "Push out of the brake.",
    "Start level with A. Match her first step towards the rebound.", "Count first steps in line with the return."),
  "stepping-in": contact("Step across the Rebound",
    "D plants the outside foot, steps across the runner and cushions the ball.", "Foot through the lane.",
    "D steps across the slow rebound before it reaches the runner.", "Count clean steps in front without contact."),
  "cutback-delivery": contact("Cutback into the 9’s Stride",
    "Reach the second cone and play back along the ground to the 9 near the spot.", "Turn the foot back towards the spot.",
    "Use the second cone. Roll the Cutback towards the penalty spot.", "Count low feeds met at the spot without a check."),
  "cutfront-delivery": contact("Cutfront towards the Second Post",
    "Reach the second cone. Open the ankle and angle the ball forward to the second post.", "Play forward across goal.",
    "From the second cone, angle the Cutfront into the far-post run.", "Count balls travelling forward into the far-post lane."),
  "early-cross": contact("Cross Early into the Run",
    "Cross from the first cone. Bend the ball beyond the near post and into the run.", "Wrap through the far side of the ball.",
    "Cross from the first cone to the 9 on a fixed run.", "Count balls that drop ahead of the jogging 9."),
  "curled-pass": contact("Curl the Pass into Zone 3",
    "Contact the side of the ball with the inside of the foot.", "Wrap around it.",
    "Use one step into the pass and hold the follow-through.", "Count bends through the wider gate on each foot."),
  "1v1-change-of-pace": contact("Draw the Defender and Drive Across",
    "Slow the last two touches. Push the ball past the front foot and sprint.", "Slow in, fast out.",
    "Walk in and jog out beyond the front foot.", "Count clear changes of speed with the ball still in reach."),
  "controlled-attacking-approach": contact("Arrive with Both Exits Open",
    "Use short touches between the feet as you approach the coach.", "Keep the ball under the hips.",
    "Approach slowly and stop the ball one step short of the coach before exiting.", "Count balanced stops with either foot free to play."),
  "set-position": contact("Set as the Ball Is Struck",
    "Match the last touch with a small step. Stop with knees soft as the ball leaves the foot.", "Feet still at contact.",
    "Hold the set position through the release of the pass.", "Count feeds with no hop before the first push."),
};

function delivery(skill, still) {
  const early = skill === "early-cross";
  const from = [early ? 8 : 24, 3];
  const target = skill === "cutback-delivery" ? [15,18] : early ? [21,20] : [25,21];
  const flight = early ? pass(from, [15,7], [20,13], target) : pass(from, target);
  return metricDiagram(26, 30, [player(still ? from[0] - .8 : 3,3),player(9,26,"9")],
    [[8,4],[24,4]], [[26,18]], ...(still ? [] : [carry([3.5,3],from)]),
    flight, run([9.5,25.5],target), pass(target,[26,16]));
}

const roleCues = {
  "finish-across": {
    W: ["Shorten the last step.", "Finish across goal."],
    S: ["Play through the gap.", "Match the pace of the run."],
  },
  "play-through": {
    A: ["Strike through the middle.", "Keep it flat."],
    B: ["Let it run across you.", "Take it out in one touch."],
  },
};

export function technicalPractice(base) {
  const variations = {};
  for (const [id, measure] of Object.entries(base.skills)) {
    const { cue, ...item } = contacts[id];
    const supporting = roleCues[base.id]?.[base.roles?.[id]] || base.cues;
    const cues = [cue, ...supporting.filter(c => c !== cue)].slice(0, 3);
    variations[id] = { ...item, measure, cues };
    if (base.id === "wide-delivery") {
      variations[id].diagram = delivery(id, false);
      variations[id].lighterDiagram = delivery(id, true);
    }
  }
  return practice(base, variations);
}
