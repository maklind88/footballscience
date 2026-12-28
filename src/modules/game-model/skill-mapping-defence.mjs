// Use the persistent catalogue IDs. A run or a screen can succeed without a ball contact.
export const defendingSkills = {
  // High Press vs GK
  "high-press-vs-gk-cb-prepare-duel-and-cover": {
    direct: [],
    conditional: ["defensive-header", "jumping-header", "heading-under-contact", "establishing-position-before-contact", "winning-position-in-aerial-duels", "maintaining-balance-through-contact"],
    principleIds: ["mini-game-principle-high-press-vs-gk-6", "mini-game-principle-high-press-vs-gk-7"],
    note: "One attacks the ball. One covers. Grade the first contact only for the player contesting it.",
  },
  "high-press-vs-gk-fb-close-the-receiver-as-the-ball-travels": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position"],
    conditional: ["side-on-body-position", "lateral-shuffle", "standing-tackle"],
    principleIds: ["mini-game-principle-high-press-vs-gk-1", "mini-game-principle-high-press-vs-gk-3", "mini-game-principle-high-press-vs-gk-2", "mini-game-principle-high-press-vs-gk-4"],
    note: "Arrive balanced. If the receiver has their back to you, keep them facing away.",
  },
  "high-press-vs-gk-6-protect-the-central-pass-behind-them": {
    direct: [],
    conditional: ["stepping-in", "clean-interception", "cushion-touch", "aerial-first-touch"],
    principleIds: ["mini-game-principle-high-press-vs-gk-6", "mini-game-principle-high-press-vs-gk-5"],
    note: "Protect the centre. Step into a low pass or cushion the dropping ball.",
  },
  "high-press-vs-gk-8-press-on-the-trigger": {
    direct: ["controlled-1v1-approach", "curved-approach", "deceleration", "defensive-feet-position"],
    conditional: ["defensive-change-of-direction", "reacceleration", "pass-block"],
    principleIds: ["mini-game-principle-high-press-vs-gk-2", "mini-game-principle-high-press-vs-gk-3"],
    note: "Close the central pass on the way in. Brake and go again if they bounce it.",
  },
  "high-press-vs-gk-10-deny-the-central-connection": {
    direct: [],
    conditional: ["lateral-shuffle", "stepping-in", "inside-foot-interception", "pass-block"],
    principleIds: ["mini-game-principle-high-press-vs-gk-1"],
    note: "Deny the pass to the pivot. The lane can stay closed without a touch.",
  },
  "high-press-vs-gk-w-press-as-the-ball-travels": {
    direct: ["controlled-1v1-approach", "curved-approach", "deceleration", "defensive-feet-position"],
    conditional: ["defensive-change-of-direction", "reacceleration", "cross-block"],
    principleIds: ["mini-game-principle-high-press-vs-gk-2", "mini-game-principle-high-press-vs-gk-1", "mini-game-principle-high-press-vs-gk-3"],
    note: "Go as the pass travels. Adjust the last steps if the receiver plays first time.",
  },
  "high-press-vs-gk-9-start-the-press-on-the-agreed-trigger": {
    direct: ["curved-approach", "controlled-1v1-approach", "deceleration", "defensive-feet-position"],
    conditional: ["defensive-change-of-direction", "reacceleration", "pass-block"],
    principleIds: ["mini-game-principle-high-press-vs-gk-2", "mini-game-principle-high-press-vs-gk-3"],
    note: "Curve the run to take one exit away. Stay balanced if the GK changes direction.",
  },

  // High Press
  "high-press-cb-move-the-backline-forward-together": {
    direct: [],
    conditional: [],
    principleIds: ["mini-game-principle-high-press-5"],
    note: "Judge the line stepping together while protecting depth. No individual ball contact is required.",
  },
  "high-press-fb-close-down-under-control": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position", "side-on-body-position"],
    conditional: ["lateral-shuffle", "hip-turn", "recovery-steps", "side-tackle"],
    principleIds: ["mini-game-principle-high-press-3", "mini-game-principle-high-press-1"],
    note: "Brake before contact. Open the hips and run if the next touch goes behind.",
  },
  "high-press-6-cover-the-space-they-leave": {
    direct: [],
    conditional: ["lateral-shuffle", "stepping-in", "clean-interception", "aerial-first-touch"],
    principleIds: ["mini-game-principle-high-press-6", "mini-game-principle-high-press-5"],
    note: "Cover the gap first. Meet the pass or dropping ball only if it comes.",
  },
  "high-press-8-attack-the-loose-ball": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position", "poke-tackle"],
    conditional: ["standing-tackle", "block-tackle", "tackle-retain-possession"],
    principleIds: ["mini-game-principle-high-press-2", "mini-game-principle-high-press-3"],
    note: "Poke the exposed ball. Use a block tackle if both players reach it together.",
  },
  "high-press-10-close-the-receiver-or-intercept": {
    direct: ["controlled-1v1-approach", "stepping-in", "clean-interception"],
    conditional: ["deceleration", "defensive-feet-position", "inside-foot-interception", "outside-foot-interception", "interception-into-forward-action", "interception-pass"],
    principleIds: ["mini-game-principle-high-press-3", "mini-game-principle-high-press-1", "mini-game-principle-high-press-8"],
    note: "Can you step in front and find a teammate first time? If the pass gets through, close the receiver.",
  },
  "high-press-w-shift-and-press-on-the-trigger": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position"],
    conditional: ["lateral-shuffle", "defensive-change-of-direction", "reacceleration"],
    principleIds: ["mini-game-principle-high-press-5", "mini-game-principle-high-press-2", "mini-game-principle-high-press-1"],
    note: "Check the approach on the pressing side. Judge the far winger on the shift.",
  },
  "high-press-9-move-the-press-forward": {
    direct: ["curved-approach", "controlled-1v1-approach", "deceleration"],
    conditional: ["defensive-feet-position", "defensive-change-of-direction", "reacceleration"],
    principleIds: ["mini-game-principle-high-press-2", "mini-game-principle-high-press-3"],
    note: "Go on the back-pass. Curve across the switch and adjust if the ball comes back.",
  },

  // Block Defending
  "block-defending-cb-keep-the-backline-connected": {
    direct: [],
    conditional: ["lateral-shuffle", "crossover-steps", "backpedalling", "hip-turn", "recovery-steps"],
    principleIds: ["mini-game-principle-block-defending-8", "mini-game-principle-block-defending-2"],
    note: "Move as a line. Use short steps to adjust or turn and run when depth is threatened.",
  },
  "block-defending-fb-protect-the-inside-and-show-outside": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position", "side-on-body-position", "lateral-shuffle"],
    conditional: ["hip-turn", "recovery-steps", "side-tackle", "cross-block"],
    principleIds: ["mini-game-principle-block-defending-1", "mini-game-principle-block-defending-9"],
    note: "Protect inside. Turn with the runner or block the cross when it is delivered.",
  },
  "block-defending-6-protect-the-nearest-central-passing-lane": {
    direct: [],
    conditional: ["lateral-shuffle", "stepping-in", "inside-foot-interception", "clean-interception"],
    principleIds: ["mini-game-principle-block-defending-3", "mini-game-principle-block-defending-2"],
    note: "Match the ball across the line. A pass forced backwards can be a successful screen.",
  },
  "block-defending-8-press-with-cover-behind-you": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position", "side-on-body-position", "lateral-shuffle", "crossover-steps"],
    conditional: ["curved-approach", "poke-tackle", "block-tackle"],
    principleIds: ["mini-game-principle-block-defending-4", "mini-game-principle-block-defending-5"],
    note: "Close across the passing line. Challenge only when the next touch exposes the ball.",
  },
  "block-defending-10-screen-the-central-connection": {
    direct: [],
    conditional: ["lateral-shuffle", "crossover-steps", "stepping-in", "pass-block"],
    principleIds: ["mini-game-principle-block-defending-2", "mini-game-principle-block-defending-8"],
    note: "Stay connected to the 9. Check the central gap before grading any interception.",
  },
  "block-defending-w-connect-with-your-full-back-and-nearest-cmf": {
    direct: ["controlled-1v1-approach", "deceleration"],
    conditional: ["lateral-shuffle", "crossover-steps", "hip-turn", "recovery-steps"],
    principleIds: ["mini-game-principle-block-defending-9", "mini-game-principle-block-defending-8", "mini-game-principle-block-defending-6"],
    note: "One presses and one tracks. Coach the turn and recovery for the player taking the runner.",
  },
  "block-defending-9-screen-the-pass-into-midfield": {
    direct: [],
    conditional: [],
    principleIds: ["mini-game-principle-block-defending-2", "mini-game-principle-block-defending-1"],
    note: "Check whether the opponent can find midfield. The screen can succeed without contact.",
  },

  // Box Defending
  "box-defending-cb-attack-the-ball": {
    direct: ["first-time-clearance", "directed-clearance", "jumping-header", "defensive-header"],
    conditional: ["block-tackle", "laces-clearance", "inside-foot-clearance", "volley-clearance", "aerial-clearance", "clearance-under-contact", "clearance-on-the-move", "jump-contact-timing"],
    principleIds: ["mini-game-principle-box-defending-4", "mini-game-principle-box-defending-2"],
    note: "Attack the delivery early. Head a high ball, clear a low one or block tackle a contested ball on the ground.",
  },
  "box-defending-fb-protect-the-far-post-threat": {
    direct: ["side-on-body-position"],
    conditional: ["hip-turn", "jumping-header", "defensive-header", "establishing-position-before-contact", "winning-position-in-aerial-duels", "maintaining-balance-through-contact"],
    principleIds: ["mini-game-principle-box-defending-3", "mini-game-principle-box-defending-1"],
    note: "See the runner and the delivery. Challenge only when the ball reaches the far post.",
  },
  "box-defending-6-protect-the-central-cutback-space": {
    direct: [],
    conditional: ["stepping-in", "inside-foot-interception", "extended-leg-interception", "clean-interception", "shot-block", "standing-block"],
    principleIds: ["mini-game-principle-box-defending-1", "mini-game-principle-box-defending-2"],
    note: "Protect the Cutback space. Cut out the pass or block the shot if it gets through.",
  },
  "box-defending-8-recover-with-the-runner": {
    direct: ["hip-turn", "recovery-steps"],
    conditional: ["shoulder-to-shoulder-contact", "maintaining-balance-through-contact", "shot-block", "sliding-block", "recovery-tackle", "sliding-tackle"],
    principleIds: ["mini-game-principle-box-defending-1", "mini-game-principle-box-defending-3"],
    note: "Recover with the runner. Only slide from the side if the ball is exposed and within reach.",
  },
  "box-defending-10-close-the-receiver-of-the-second-ball": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position"],
    conditional: ["shot-block", "cross-block", "standing-block", "turning-block"],
    principleIds: ["mini-game-principle-box-defending-5"],
    note: "Close before the next strike. Block the shot or renewed delivery with the surface available.",
  },
  "box-defending-w-pressure-the-delivery": {
    direct: ["controlled-1v1-approach", "deceleration", "cross-block"],
    conditional: ["reacceleration", "recovery-steps", "sliding-block"],
    principleIds: [],
    note: "Get close enough to block the cross. Recover to the next threat if it gets past.",
  },
  "box-defending-9-stay-available-as-the-agreed-outlet": {
    direct: [],
    conditional: ["ball-protection", "protect-ball-with-far-foot", "maintaining-balance-through-contact", "chest-control", "thigh-control", "first-time-set-pass"],
    principleIds: [],
    note: "Give the team a way out. Secure the clearance and connect only if the ball reaches you.",
  },

  // Defensive Transition
  "defensive-transition-cb-protect-the-route-to-goal": {
    direct: [],
    conditional: ["backpedalling", "hip-turn", "recovery-steps", "lateral-shuffle", "recovery-tackle"],
    principleIds: ["mini-game-principle-defensive-transition-3", "mini-game-principle-defensive-transition-2"],
    note: "Protect the route to goal. Drop to delay or turn to run with the deepest threat.",
  },
  "defensive-transition-fb-close-the-inside-route": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position", "lateral-shuffle"],
    conditional: ["poke-tackle", "side-tackle", "recovery-tackle", "recovery-steps"],
    principleIds: ["mini-game-principle-defensive-transition-2", "mini-game-principle-defensive-transition-1", "mini-game-principle-defensive-transition-3"],
    note: "Press with support. If isolated, keep the inside closed and delay.",
  },
  "defensive-transition-6-protect-central-immediately": {
    direct: [],
    conditional: ["lateral-shuffle", "stepping-in", "extended-leg-interception", "pass-block"],
    principleIds: ["mini-game-principle-defensive-transition-3", "mini-game-principle-defensive-transition-4"],
    note: "Cover the nearest presser. Denying the forward lane counts even when they play wide.",
  },
  "defensive-transition-8-apply-immediate-pressure-with-support": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position"],
    conditional: ["poke-tackle", "block-tackle", "tackle-under-contact", "tackle-retain-possession", "recovery-steps"],
    principleIds: ["mini-game-principle-defensive-transition-1", "mini-game-principle-defensive-transition-5"],
    note: "Close with support. Challenge the loose touch or recover inside if the ball escapes.",
  },
  "defensive-transition-10-close-the-nearest-central-escape": {
    direct: [],
    conditional: ["stepping-in", "inside-foot-interception", "pass-block"],
    principleIds: ["mini-game-principle-defensive-transition-4", "mini-game-principle-defensive-transition-3"],
    note: "Close the first pass inside. Only grade contact when they try to play it.",
  },
  "defensive-transition-w-press-to-limit-the-escape": {
    direct: ["controlled-1v1-approach", "curved-approach", "deceleration"],
    conditional: ["lateral-shuffle", "defensive-change-of-direction", "reacceleration"],
    principleIds: ["mini-game-principle-defensive-transition-1", "mini-game-principle-defensive-transition-4", "mini-game-principle-defensive-transition-3"],
    note: "On the near side, angle the press. On the far side, judge the narrowed position.",
  },
  "defensive-transition-9-pressure-the-first-action": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position"],
    conditional: ["poke-tackle", "pass-block"],
    principleIds: ["mini-game-principle-defensive-transition-5", "mini-game-principle-defensive-transition-1"],
    note: "Pressure the first touch if reachable. Otherwise screen the supporting pass.",
  },
};
