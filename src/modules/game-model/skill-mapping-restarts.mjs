// Use the persistent catalogue IDs. A run or a screen can succeed without a ball contact.
export const restartSkills = {
  // Goalkicks (Off)
  "goalkicks-off-cb-take-your-receiving-position-early": {
    direct: [],
    conditional: ["directional-first-touch", "back-foot-receiving", "inside-foot-pass", "passing-to-the-away-foot", "pass-weight-and-accuracy"],
    principleIds: ["mini-game-principle-goalkicks-off-1", "mini-game-principle-goalkicks-off-2"],
    note: "Offer early. If the GK plays short, take the touch away from pressure and find the next foot.",
  },
  "goalkicks-off-fb-take-the-width-and-height-for-the-chosen-structure": {
    direct: [],
    conditional: ["receiving-on-the-move", "across-body-receiving", "directional-first-touch"],
    principleIds: ["mini-game-principle-goalkicks-off-1", "mini-game-principle-goalkicks-off-2"],
    note: "Be ready before the restart. Check the reception only if the ball comes wide.",
  },
  "goalkicks-off-6-create-a-central-connection": {
    direct: [],
    conditional: ["receiving-on-the-half-turn", "open-body-receiving", "first-time-set-pass", "passing-to-the-away-foot"],
    principleIds: ["mini-game-principle-goalkicks-off-2"],
    note: "Get out of the shadow. Turn if free or set the pass away from pressure.",
  },
  "goalkicks-off-8-support-the-first-duel": {
    direct: [],
    conditional: ["cushion-touch", "aerial-first-touch", "thigh-control", "maintaining-balance-through-contact", "shoulder-to-shoulder-contact"],
    principleIds: ["mini-game-principle-goalkicks-off-3"],
    note: "Get underneath the duel. Control the drop or stay balanced through contact.",
  },
  "goalkicks-off-10-offer-the-next-forward-connection": {
    direct: [],
    conditional: ["one-touch-pass", "first-time-set-pass", "cushion-touch", "aerial-first-touch"],
    principleIds: ["mini-game-principle-goalkicks-off-3"],
    note: "Read the lay-off. Redirect a clean ball or cushion the loose one.",
  },
  "goalkicks-off-w-provide-the-planned-target-or-run-beyond-it": {
    direct: [],
    conditional: ["standing-header", "directional-header", "glancing-header", "receiving-on-the-move"],
    principleIds: ["mini-game-principle-goalkicks-off-3"],
    note: "A target can head to support. A runner beyond the duel receives on the move.",
  },
  "goalkicks-off-9-contest-or-secure-the-first-ball": {
    direct: ["directional-header", "ball-protection", "protect-ball-with-far-foot"],
    conditional: ["jumping-header", "heading-under-contact", "maintaining-balance-through-contact", "chest-control", "thigh-control", "first-time-set-pass"],
    principleIds: ["mini-game-principle-goalkicks-off-3"],
    note: "Direct the header to support or protect the ball at feet. Match the contact to the service.",
  },

  // Goalkicks (Def)
  "goalkicks-def-cb-identify-the-target-and-organise-duel-and-cover": {
    direct: [],
    conditional: ["defensive-header", "jumping-header", "heading-under-contact", "establishing-position-before-contact", "winning-position-in-aerial-duels", "maintaining-balance-through-contact"],
    principleIds: [],
    note: "One attacks the first ball. One protects depth. Grade contact for the challenger only.",
  },
  "goalkicks-def-fb-check-the-wide-receiver-and-the-space-behind": {
    direct: [],
    conditional: ["controlled-1v1-approach", "deceleration", "hip-turn", "recovery-steps"],
    principleIds: [],
    note: "Check the receiver and depth. Close a short pass or turn with the deep run.",
  },
  "goalkicks-def-6-protect-the-central-second-ball-area": {
    direct: [],
    conditional: ["cushion-touch", "aerial-first-touch", "stepping-in", "clean-interception"],
    principleIds: [],
    note: "Protect the central landing area before judging the second contact.",
  },
  "goalkicks-def-8-move-on-the-pass": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position"],
    conditional: ["defensive-change-of-direction", "reacceleration", "pass-block"],
    principleIds: [],
    note: "Move as the short pass travels. Stay balanced on the return.",
  },
  "goalkicks-def-10-deny-the-central-connection": {
    direct: [],
    conditional: ["lateral-shuffle", "stepping-in", "clean-interception"],
    principleIds: [],
    note: "Deny the pivot first. On a long kick, adjust towards the next duel.",
  },
  "goalkicks-def-w-press-on-the-agreed-trigger": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position"],
    conditional: ["hip-turn", "recovery-steps"],
    principleIds: [],
    note: "Press the short pass. On a long restart, judge the shift towards the landing point.",
  },
  "goalkicks-def-9-take-the-starting-position-for-our-pressing-plan": {
    direct: [],
    conditional: ["curved-approach", "controlled-1v1-approach", "deceleration"],
    principleIds: [],
    note: "Check the starting position. Grade the approach only after the agreed trigger.",
  },

  // Offensive Set Pieces
  "offensive-set-pieces-cb-attack-your-designated-zone-with-timing": {
    direct: [],
    conditional: ["attacking-header", "jumping-header", "jump-contact-timing", "glancing-header", "first-time-finish"],
    principleIds: ["mini-game-principle-offensive-set-pieces-2"],
    note: "Separate and arrive with the ball. Grade the contact only on a playable delivery.",
  },
  "offensive-set-pieces-fb-control-the-opponent-s-outlet": {
    direct: [],
    conditional: ["stepping-in", "clean-interception", "hip-turn", "recovery-steps", "side-tackle"],
    principleIds: [],
    note: "Hold their outlet. Intercept the clearance or turn to protect depth if they escape.",
  },
  "offensive-set-pieces-6-protect-the-central-counter-attacking-route": {
    direct: [],
    conditional: ["stepping-in", "clean-interception", "pass-block"],
    principleIds: [],
    note: "Protect the centre behind the attack. Step in if they try to play out through you.",
  },
  "offensive-set-pieces-8-position-for-the-second-ball": {
    direct: [],
    conditional: ["cushion-touch", "aerial-first-touch", "preparation-touch", "volley", "half-volley"],
    principleIds: ["mini-game-principle-offensive-set-pieces-5"],
    note: "Keep your opponent behind you. Cushion the drop or strike the bouncing ball when the lane opens.",
  },
  "offensive-set-pieces-10-create-a-clear-passing-angle": {
    direct: [],
    conditional: ["first-time-set-pass", "one-touch-pass", "curled-pass", "curled-cross"],
    principleIds: ["mini-game-principle-offensive-set-pieces-1"],
    note: "Create the short angle. Set the return or bend the next delivery around the first defender.",
  },
  "offensive-set-pieces-w-deliver-to-the-agreed-target": {
    direct: ["inswinging-delivery", "outswinging-delivery", "driven-delivery"],
    conditional: ["curled-free-kick", "driven-free-kick", "curled-cross", "lofted-cross"],
    principleIds: ["mini-game-principle-offensive-set-pieces-1"],
    note: "Match the flight to the agreed run. Use the free-kick technique only on that restart.",
  },
  "offensive-set-pieces-9-attack-your-designated-zone": {
    direct: [],
    conditional: ["attacking-header", "jumping-header", "glancing-header", "first-time-finish", "outside-foot-finish", "volley"],
    principleIds: ["mini-game-principle-offensive-set-pieces-2"],
    note: "Lose the marker. Attack the service with the surface its height allows.",
  },

  // Defensive Set Pieces
  "defensive-set-pieces-cb-attack-the-ball-from-a-strong-starting-position": {
    direct: ["defensive-header", "jumping-header", "first-time-clearance", "directed-clearance"],
    conditional: ["aerial-clearance", "clearance-under-contact", "heading-under-contact", "jump-contact-timing", "winning-position-in-aerial-duels"],
    principleIds: ["mini-game-principle-defensive-set-pieces-1", "mini-game-principle-defensive-set-pieces-2", "mini-game-principle-defensive-set-pieces-4"],
    note: "Win the first contact. Use the head on a high ball or clear first time on the ground.",
  },
  "defensive-set-pieces-fb-defend-both-the-runner-and-the-ball": {
    direct: [],
    conditional: ["establishing-position-before-contact", "winning-position-in-aerial-duels", "maintaining-balance-through-contact", "defensive-header", "heading-under-contact"],
    principleIds: ["mini-game-principle-defensive-set-pieces-1", "mini-game-principle-defensive-set-pieces-2"],
    note: "Keep the runner in view. Judge the duel only when the delivery reaches you.",
  },
  "defensive-set-pieces-6-protect-your-zone-through-the-first-contact": {
    direct: [],
    conditional: ["first-time-clearance", "directed-clearance", "defensive-header", "clearance-under-contact", "tackle-retain-possession"],
    principleIds: ["mini-game-principle-defensive-set-pieces-1", "mini-game-principle-defensive-set-pieces-2"],
    note: "Hold the zone through first contact. Attack the loose ball before leaving it.",
  },
  "defensive-set-pieces-8-read-the-first-duel-and-move-towards-the-next-ball": {
    direct: [],
    conditional: ["stepping-in", "clean-interception", "shot-block", "standing-block", "block-tackle"],
    principleIds: ["mini-game-principle-defensive-set-pieces-3"],
    note: "Move with the first contact. Take the loose ball or close the follow-up shot.",
  },
  "defensive-set-pieces-10-react-to-the-short-pass": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position"],
    conditional: ["cross-block", "defensive-change-of-direction", "reacceleration"],
    principleIds: ["mini-game-principle-defensive-set-pieces-1"],
    note: "Close the short receiver. Adjust again if they bounce it back to the taker.",
  },
  "defensive-set-pieces-w-find-the-available-weak-side-space": {
    direct: [],
    conditional: ["receiving-on-the-move", "directional-first-touch", "driven-switch", "driven-long-pass", "passing-on-the-move"],
    principleIds: ["mini-game-principle-defensive-set-pieces-5"],
    note: "Show on the weak side. Switch only if the next corridor opens.",
  },
  "defensive-set-pieces-9-stay-connected-to-your-opponent-s-run": {
    direct: ["establishing-position-before-contact", "winning-position-in-aerial-duels", "defensive-header"],
    conditional: ["jumping-header", "heading-under-contact", "maintaining-balance-through-contact", "recovery-steps"],
    principleIds: ["mini-game-principle-defensive-set-pieces-1", "mini-game-principle-defensive-set-pieces-2"],
    note: "Stay with the runner, challenge the delivery and recover for the next ball.",
  },

  // Throw Ins (Off)
  "throw-ins-off-cb-provide-a-safe-route-backwards-and-across": {
    direct: [],
    conditional: ["inside-foot-pass", "pass-weight-and-accuracy", "driven-switch", "driven-long-pass"],
    principleIds: ["mini-game-principle-throw-ins-off-5", "mini-game-principle-throw-ins-off-4"],
    note: "Stay available behind the throw. Use the safe pass or switch when the far side opens.",
  },
  "throw-ins-off-fb-check-for-a-quick-free-option": {
    direct: ["directed-throw-in"],
    conditional: ["short-throw-in", "long-throw-in", "throw-in-to-feet"],
    principleIds: ["mini-game-principle-throw-ins-off-1", "mini-game-principle-throw-ins-off-3"],
    note: "Take the free option early. Match the distance and landing point to the receiver.",
  },
  "throw-ins-off-6-offer-the-route-to-change-corridor": {
    direct: [],
    conditional: ["receiving-on-the-half-turn", "across-body-receiving", "driven-switch", "driven-long-pass"],
    principleIds: ["mini-game-principle-throw-ins-off-4", "mini-game-principle-throw-ins-off-5"],
    note: "Offer behind the first receiver. On receipt, open up and find the far side.",
  },
  "throw-ins-off-8-become-the-third-player-option": {
    direct: [],
    conditional: ["receiving-on-the-move", "directional-first-touch", "passing-on-the-move"],
    principleIds: ["mini-game-principle-throw-ins-off-3"],
    note: "Arrive at a playable angle. Keep moving through the pass if it comes.",
  },
  "throw-ins-off-10-find-the-space-that-movement-opens": {
    direct: [],
    conditional: ["receiving-on-the-half-turn", "back-foot-receiving", "first-touch-turn"],
    principleIds: ["mini-game-principle-throw-ins-off-2", "mini-game-principle-throw-ins-off-3"],
    note: "Use the space the marker leaves. Face forward with the first touch if found.",
  },
  "throw-ins-off-w-create-separation-before-showing-for-the-ball": {
    direct: ["ball-protection", "protect-ball-with-far-foot"],
    conditional: ["receiving-with-defender-behind", "maintaining-balance-through-contact", "chest-control", "thigh-control", "one-touch-pass", "first-time-set-pass", "passing-to-the-away-foot"],
    principleIds: ["mini-game-principle-throw-ins-off-2", "mini-game-principle-throw-ins-off-3"],
    note: "Lose the marker. Protect a high throw or set a low one to the third player’s away foot.",
  },
  "throw-ins-off-9-offer-a-forward-target": {
    direct: ["ball-protection", "protect-ball-with-far-foot", "receiving-with-defender-behind"],
    conditional: ["maintaining-balance-through-contact", "chest-control", "thigh-control", "first-time-set-pass", "turn-under-contact"],
    principleIds: ["mini-game-principle-throw-ins-off-2"],
    note: "Protect the first ball. Connect with support or turn through contact when the marker overcommits.",
  },

  // Throw Ins (Def)
  "throw-ins-def-cb-cover-the-forward-target-and-the-space-behind": {
    direct: [],
    conditional: ["side-on-body-position", "hip-turn", "recovery-steps", "establishing-position-before-contact"],
    principleIds: ["mini-game-principle-throw-ins-def-3", "mini-game-principle-throw-ins-def-1"],
    note: "Agree who challenges and who covers. Turn to track the run behind if needed.",
  },
  "throw-ins-def-fb-close-the-receiver-as-the-ball-arrives": {
    direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position", "side-on-body-position"],
    conditional: ["standing-tackle", "poke-tackle", "shoulder-to-shoulder-contact", "using-body-to-separate-opponent-from-ball"],
    principleIds: ["mini-game-principle-throw-ins-def-2", "mini-game-principle-throw-ins-def-1"],
    note: "Arrive with the ball and deny the inside turn. Take a loose touch if it opens up.",
  },
  "throw-ins-def-6-protect-the-central-exit": {
    direct: [],
    conditional: ["lateral-shuffle", "stepping-in", "inside-foot-interception", "pass-block"],
    principleIds: ["mini-game-principle-throw-ins-def-4", "mini-game-principle-throw-ins-def-1"],
    note: "Stay connected inside. Grade the interception only on a pass through your lane.",
  },
  "throw-ins-def-8-deny-a-comfortable-first-action": {
    direct: ["side-on-body-position", "defensive-feet-position", "deceleration"],
    conditional: ["poke-tackle", "defensive-change-of-direction", "reacceleration", "tackle-under-contact"],
    principleIds: ["mini-game-principle-throw-ins-def-2", "mini-game-principle-throw-ins-def-3"],
    note: "Deny the turn. Challenge a loose contact or turn and go with the combination.",
  },
  "throw-ins-def-10-screen-the-next-inside-receiver": {
    direct: [],
    conditional: ["lateral-shuffle", "stepping-in", "pass-block"],
    principleIds: ["mini-game-principle-throw-ins-def-1", "mini-game-principle-throw-ins-def-4"],
    note: "Shift with the first receiver. Score the inside pass denied even without contact.",
  },
  "throw-ins-def-w-control-your-option-and-react-to-the-return-pass": {
    direct: ["defensive-change-of-direction", "reacceleration"],
    conditional: ["controlled-1v1-approach", "deceleration", "cross-block"],
    principleIds: ["mini-game-principle-throw-ins-def-1", "mini-game-principle-throw-ins-def-2"],
    note: "Go again on the return to the thrower. Block a delivery if it comes.",
  },
  "throw-ins-def-9-screen-the-nearest-backward-connection": {
    direct: [],
    conditional: [],
    principleIds: ["mini-game-principle-throw-ins-def-4", "mini-game-principle-throw-ins-def-1"],
    note: "Slide together and keep play on the ball side. A blocked passing lane can be enough.",
  },
};
