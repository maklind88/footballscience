import { attackingSkills } from "./skill-mapping-attack.mjs";
import { defendingSkills } from "./skill-mapping-defence.mjs";
import { restartSkills } from "./skill-mapping-restarts.mjs";

// These are coaching suggestions. Saved team links and the session-only GK titles stay independent.
export const actionSkillMap = {
  ...attackingSkills,
  ...defendingSkills,
  ...restartSkills,

  // Goalkeepers
  "gk-action-set-before-shot": {
    direct: ["set-position", "goalkeeper-footwork"],
    conditional: ["low-catch", "mid-height-catch", "scoop", "collapse-dive", "extension-dive"],
    principleIds: ["mini-game-principle-box-defending-1"],
    note: "Set before the strike. Match the save to the shot’s height and reach.",
  },
  "gk-action-close-angle": {
    direct: ["goalkeeper-footwork", "set-position"],
    conditional: ["1v1-spread-save", "low-block-save", "foot-save", "low-catch"],
    principleIds: ["mini-game-principle-box-defending-1"],
    note: "Close while the ball is loose. Get set and react to the finish if the forward gets there.",
  },
  "gk-action-sweep": {
    direct: ["first-time-clearance", "directed-clearance", "clearance-on-the-move"],
    conditional: ["laces-pass", "laces-clearance", "pass-weight-and-accuracy", "close-control-carrying", "drive-release"],
    principleIds: ["mini-game-principle-defensive-transition-3"],
    note: "Reach the ball first. Clear wide under pressure or take a short carry and release if time allows.",
  },
  "gk-action-claim-cross": {
    direct: ["cross-claiming", "high-catch", "goalkeeper-footwork"],
    conditional: [],
    principleIds: ["mini-game-principle-box-defending-2"],
    note: "Meet the delivery high with two hands. Bring the ball in and land balanced.",
  },
  "gk-action-parry-wide": {
    direct: ["parrying"],
    conditional: ["collapse-dive", "extension-dive", "tipping", "recovery-save"],
    principleIds: ["mini-game-principle-box-defending-1"],
    note: "Direct the rebound away from the middle. Tip over if the high shot leaves no safe angle wide.",
  },
  "gk-action-recover": {
    direct: ["goalkeeper-footwork", "set-position", "recovery-save"],
    conditional: ["collapse-dive", "foot-save"],
    principleIds: ["mini-game-principle-box-defending-1"],
    note: "Bring the feet underneath you. Get set to push off for the next shot.",
  },
  "gk-action-call-keeper": {
    direct: [],
    conditional: ["cross-claiming", "high-catch"],
    principleIds: ["mini-game-principle-defensive-set-pieces-1"],
    note: "Judge the early call first. Assess the catch separately if the delivery reaches the GK.",
  },
  "gk-action-call-runner": {
    direct: [],
    conditional: [],
    principleIds: ["mini-game-principle-box-defending-3"],
    note: "Name the runner and the side early. Check the defender responds to the call.",
  },
  "gk-action-push-line": {
    direct: [],
    conditional: [],
    principleIds: ["mini-game-principle-block-defending-7"],
    note: "Call the step as play goes back. Check the line moves together.",
  },
  "gk-action-scan": {
    direct: [],
    conditional: ["directional-first-touch", "across-body-receiving", "open-body-receiving", "receiving-on-the-half-turn"],
    principleIds: ["mini-game-principle-build-with-gk-6"],
    note: "Check both sides before the pass. Only grade the reception if the ball arrives.",
  },
  "gk-action-pass-through": {
    direct: ["line-breaking-pass", "driven-ground-pass", "passing-to-the-away-foot"],
    conditional: ["directional-first-touch", "inside-foot-pass", "clipped-pass", "pass-weight-and-accuracy"],
    principleIds: ["mini-game-principle-build-with-gk-6"],
    note: "Play through to the foot that lets the pivot turn. Clip only if the ground lane closes.",
  },
  "gk-action-switch": {
    direct: ["driven-switch", "driven-long-pass"],
    conditional: ["directional-first-touch", "across-body-receiving", "lofted-pass", "first-time-long-pass", "passing-into-the-runners-path"],
    principleIds: ["mini-game-principle-build-with-gk-8"],
    note: "Open up to the far side. Match pace and height to the full-back’s next touch.",
  },
};

// Only add context that the current action links cannot supply. Leave unclear terms open.
export const principleSkillMap = {
  "mini-game-principle-build-with-gk-1": {
    skillIds: ["first-touch-into-a-drive", "high-speed-carrying", "1v1-change-of-pace", "drive-release"],
    note: "Take the first touch beyond the presser. Change pace into the lane and release when the next player steps.",
  },
  "mini-game-principle-build-with-gk-9": {
    skillIds: ["passing-on-the-move", "receiving-on-the-move"],
    note: "Train the pass on the move and the moving return. Check the new angle after release separately.",
  },
  "mini-game-principle-build-up-6": {
    skillIds: ["driven-switch", "driven-long-pass", "lofted-pass", "first-time-long-pass"],
    note: "For the passer, vary the flight across the pitch. Play first time if the far side is open.",
  },
  "mini-game-principle-build-up-10": {
    skillIds: ["outside-turn", "sole-turn", "drag-back-turn", "roll-turn"],
    note: "If pressure cuts off the next pass, turn away on the side the marker leaves free.",
  },
  "mini-game-principle-build-up-11": {
    skillIds: [],
    note: "Staff clip needed. Identify the BU Player and the corridor boundaries before choosing a technique.",
  },
  "mini-game-principle-build-up-15": {
    skillIds: [],
    note: "Staff clip needed. Show who starts SOP with Missile and which contact matters.",
  },
  "mini-game-principle-creating-phase-4": {
    skillIds: [],
    note: "Staff clip needed. Compare a Split and a Double. Identify the first movement and the next contact.",
  },
  "mini-game-principle-creating-phase-8": {
    skillIds: [],
    note: "Staff clip needed. Show the trigger, target and ball flight for Air Gate.",
  },
  "mini-game-principle-creating-phase-10": {
    skillIds: [],
    note: "Staff clip needed. Show who changes the rhythm and what the first player does in SOP with Rytm.",
  },
  "mini-game-principle-finishing-phase-1": {
    skillIds: ["controlled-attacking-approach", "body-feint", "1v1-change-of-pace", "explosive-exit", "stop-accelerate", "nutmeg"],
    note: "Draw the defender and exit towards goal. Only use the gap between the feet if there is room to collect beyond.",
  },
  "mini-game-principle-finishing-phase-2": {
    skillIds: ["one-touch-pass", "passing-on-the-move", "receiving-on-the-move", "passing-into-the-runners-path"],
    note: "Play into the next player and meet the return on the move.",
  },
  "mini-game-principle-finishing-phase-6": {
    skillIds: ["first-time-set-pass", "one-touch-pass", "passing-to-the-away-foot", "reverse-pass", "backheel-pass"],
    note: "Set to the free foot or redirect into the runner’s path from a tight angle.",
  },
  "mini-game-principle-finishing-phase-7": {
    skillIds: ["first-time-finish", "outside-foot-finish", "toe-poke-finish", "volley"],
    note: "For an uncomfortable ball, choose the first-time contact that fits the bounce and space. Judge one finish at a time.",
  },
  "mini-game-principle-finishing-phase-13": {
    skillIds: [],
    note: "Check the agreed team response and timing on video. Keep the collective timing separate from individual technique.",
  },
  "mini-game-principle-high-press-vs-gk-4": {
    skillIds: [],
    note: "Staff clip needed. Which first touch after the GK pass starts the duel, and which contact counts as 1 touch smash?",
  },
  "mini-game-principle-high-press-vs-gk-7": {
    skillIds: [],
    note: "Staff clip needed. Identify the Zero player and the +1 before and after a long GK pass.",
  },
  "mini-game-principle-high-press-vs-gk-8": {
    skillIds: [],
    note: "Staff clip needed. Show which player acts on Break pass and when the action starts on the GK release.",
  },
  "mini-game-principle-high-press-4": {
    skillIds: [],
    note: "Staff clip needed. In open play, show the touch that triggers 1 touch smash and the contact that completes it.",
  },
  "mini-game-principle-high-press-7": {
    skillIds: [],
    note: "Staff clip needed. Identify the Zero player and the +1 as a teammate jumps to press in open play.",
  },
  "mini-game-principle-high-press-8": {
    skillIds: [],
    note: "Staff clip needed. Show the start and end of Break pass in open play before assigning a technique.",
  },
  "mini-game-principle-block-defending-7": {
    skillIds: [],
    note: "Check when the whole line steps. A call or a collective movement alone needs no technical grade.",
  },
  "mini-game-principle-box-defending-2": {
    skillIds: ["punching"],
    note: "For the GK only, punch a contested delivery clear if a clean catch is unavailable.",
  },
  "mini-game-principle-box-defending-5": {
    skillIds: [],
    note: "Staff clip needed. Freeze before the cross and after first contact. Identify both references in 2-ball orientation.",
  },
  "mini-game-principle-offensive-transition-1": {
    skillIds: ["underarm-roll", "overarm-throw", "sidearm-throw", "side-volley", "drop-kick"],
    note: "After a GK regain, roll or throw to a free player. Kick from the hands if the advantage is beyond throwing range.",
  },
  "mini-game-principle-goalkicks-off-3": {
    skillIds: ["driven-goal-kick"],
    note: "For the GK, drive the restart into the agreed area within reach of the players supporting the first duel.",
  },
  "mini-game-principle-offensive-set-pieces-3": {
    skillIds: ["establishing-body-position", "maintaining-balance-through-contact"],
    note: "Check the assigned opponent and starting relationship first. Judge balance only if contact follows.",
  },
  "mini-game-principle-offensive-set-pieces-4": {
    skillIds: [],
    note: "Check the agreed movement and the route the runner gains. Assign no contact technique from the label alone.",
  },
};
