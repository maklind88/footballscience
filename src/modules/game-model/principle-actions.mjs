// The MG slots, names and order belong to the periodisation catalogue.
// Define each action and its coaching links together. Use the same four
// pressing actions in both sub-phases, with independent, stable team IDs.
const backline = ["LB", "CB", "RB"];
const midfield = ["CMF-6", "CMF-8", "CMF-10"];
const wide = ["LB", "RB", "LW", "RW"];
const wingers = ["LW", "RW"];
const outfield = [...backline, ...midfield, ...wingers, "9"];

const buildUp = [
  {
    slot: 11,
    definition: "We divide the pitch into five vertical corridors. Keep the Build Up players within 2.5 corridors to keep passing distances short and create numerical superiority around the ball.",
    actions: [{
      key: "stay-within-2-5-corridors", title: "Stay within 2.5 corridors", positionIds: [...backline, ...midfield],
      when: "You are part of the Build Up and the ball moves across the pitch.",
      detail: "Shift with the ball. Adjust your width and height to keep short passing lines and an extra player around the ball.",
      cue: "Move together. Stay within 2.5 corridors.",
    }],
  },
  {
    slot: 15,
    definition: "Attract pressure on one side. Switch quickly with a long, driven diagonal pass to the opposite winger to create a 1v1 on the weak side.",
    actions: [
      {
        key: "draw-pressure-for-the-missile", title: "Draw pressure to one side", positionIds: outfield,
        when: "The opposite winger has space and the press can still shift across.",
        detail: "Combine on the ball side to bring their nearest players towards you. Keep a passing line open to the player who can hit the Missile.",
        cue: "Draw them in. Free the switch.",
        conditional: ["inside-foot-pass", "one-touch-pass", "receiving-on-the-move"],
      },
      {
        key: "hit-the-missile", title: "Hit the Missile", positionIds: [...backline, ...midfield, ...wingers],
        when: "We have drawn the press to one side and the opposite winger can attack 1v1.",
        detail: "Drive the diagonal into the opposite winger’s path. Get it there before the covering defender can get across.",
        cue: "Hit the Missile. Give her the 1v1.",
        direct: ["driven-switch", "driven-long-pass", "passing-into-the-runners-path"],
        conditional: ["directional-first-touch", "first-time-long-pass"],
      },
      {
        key: "receive-the-missile", title: "Receive the Missile and attack the 1v1", positionIds: wingers,
        when: "The long diagonal is on its way to you on the weak side.",
        detail: "Meet the ball facing forward. Take your first touch beyond the defender’s reach and attack before cover arrives.",
        cue: "First touch forward. Go at her.",
        direct: ["directional-first-touch", "first-touch-into-a-drive"],
        conditional: ["aerial-first-touch", "receiving-on-the-move", "1v1-change-of-pace", "explosive-exit"],
      },
    ],
  },
];

const creating = [
  {
    slot: 4,
    definition: "In a Double, the winger and fullback are at nearly the same width and different heights. Either player can run inside to Split. The gap between them is now greater across the pitch than up it.",
    actions: [
      {
        key: "create-a-double", title: "Create a Double", positionIds: wide,
        when: "The winger and fullback connect on the same side.",
        detail: "Line up at nearly the same width as your partner. Give her an option ahead or behind.",
        cue: "Same width. Different heights.",
      },
      {
        key: "split-from-a-double", title: "Split from a Double", positionIds: wide,
        when: "You and your partner start in a Double and the inside lane opens.",
        detail: "The winger or the fullback runs inside. The other player holds the width and adjusts her height so the pair are further apart across the pitch than up it.",
        cue: "One inside. One holds the width.",
      },
    ],
  },
  {
    slot: 8,
    definition: "When the gate is closed on the ground, pass over the backline into the path of a player running in behind.",
    actions: [
      {
        key: "play-through-the-air-gate", title: "Play through the Air Gate", positionIds: outfield,
        when: "The ground pass is blocked and a teammate starts a run in behind.",
        detail: "Lift the pass just over the line. Drop it into her stride beyond the defender and out of the GK’s reach.",
        cue: "Gate closed on the ground? Find the Air Gate.",
        direct: ["passing-into-the-runners-path"],
        conditional: ["chipped-pass", "clipped-pass", "lofted-pass", "long-pass-over-the-backline"],
      },
      {
        key: "attack-the-air-gate", title: "Attack the Air Gate", positionIds: ["LB", "RB", "CMF-8", "CMF-10", ...wingers, "9"],
        when: "The passer can play over the line and the defender has closed the gate on the ground.",
        detail: "Time the run to stay onside at release. Meet the dropping ball in stride and take it towards goal or finish first time.",
        cue: "Stay onside. Meet it in stride.",
        conditional: ["aerial-first-touch", "receiving-on-the-move", "directional-first-touch", "first-touch-into-a-drive", "first-time-finish"],
      },
    ],
  },
  {
    slot: 10,
    definition: "Switch play through several players with quick diagonal passes on the grass. Take one or two touches to exploit the weak side before the opponent can shift across.",
    actions: [
      {
        key: "connect-the-switch-with-rytm", title: "Connect the switch with Rytm", positionIds: outfield,
        when: "We can reach the weak side through teammates between the ball and the far side.",
        detail: "Give the passer a diagonal angle. Open up to the next player. Play first time or take one touch across your body and pass with the second.",
        cue: "Diagonals. On the grass. One or two touches.",
        direct: ["inside-foot-pass", "passing-to-the-away-foot"],
        conditional: ["one-touch-pass", "driven-ground-pass", "passing-on-the-move", "back-foot-receiving", "open-body-receiving", "directional-first-touch"],
      },
      {
        key: "exploit-the-weak-side", title: "Exploit the weak side after the switch", positionIds: [...wide, "CMF-8", "CMF-10"],
        when: "The last diagonal pass reaches you ahead of the recovering defenders.",
        detail: "Receive on the move. Take the space ahead or release the next runner before they can get across.",
        cue: "Go forward before they recover.",
        direct: ["receiving-on-the-move"],
        conditional: ["directional-first-touch", "first-touch-into-a-drive", "passing-into-the-runners-path", "one-touch-pass"],
      },
    ],
  },
];

const pressing = [
  {
    slot: 4,
    definition: "Arrive in the 1v1 as the opponent takes her first touch. Win the ball before her second touch.",
    actions: [{
      key: "win-before-the-second-touch", title: "Win the duel before the second touch", positionIds: outfield,
      when: "The pass is travelling to your direct opponent and you cannot intercept it.",
      detail: "Close as the ball travels. Shorten your last steps to arrive under control on her first touch. Attack the ball before she touches it again.",
      cue: "Arrive on the first touch. Win it before the second.",
      direct: ["controlled-1v1-approach", "deceleration", "defensive-feet-position"],
      conditional: ["standing-tackle", "poke-tackle", "block-tackle", "reacceleration", "shoulder-to-shoulder-contact", "using-body-to-separate-opponent-from-ball", "tackle-under-contact", "tackle-retain-possession"],
    }],
  },
  {
    slot: 7,
    definition: "In our backline, Zero the direct opponents so the free player (+1) can cover in behind, support the 1v1 duels and collect the ball uncontested to start our attack.",
    actions: [
      {
        key: "zero-the-direct-opponent", title: "Zero the direct opponent", positionIds: backline,
        when: "The ball comes towards your direct opponent and we have a +1 in the backline.",
        detail: "Get between her and the ball. Keep her from reaching or protecting it so the +1 can collect. You can win your duel without touching the ball.",
        cue: "Keep her out of the play. Leave the ball for the +1.",
        direct: ["establishing-position-before-contact", "using-body-to-separate-opponent-from-ball"],
        conditional: ["shoulder-to-shoulder-contact", "maintaining-balance-through-contact", "winning-position-in-aerial-duels", "heading-under-contact", "standing-tackle", "block-tackle"],
      },
      {
        key: "cover-and-collect-as-plus-one", title: "Cover and collect as the +1", positionIds: backline,
        when: "You are the free player in our backline as a teammate engages her direct opponent.",
        detail: "Cover the space in behind. Adjust your depth to help if the opponent escapes. Collect the free ball and play the first pass of our attack.",
        cue: "Cover in behind. Collect and play.",
        conditional: ["recovery-steps", "stepping-in", "clean-interception", "interception-into-forward-action", "directional-first-touch", "aerial-first-touch", "inside-foot-pass", "driven-ground-pass", "defensive-header", "directed-clearance"],
      },
    ],
  },
  {
    slot: 8,
    definition: "Step in front of your direct opponent as the ball travels. Intercept before she receives and direct the ball to a teammate to start our attack.",
    actions: [{
      key: "break-pass", title: "Break pass", positionIds: outfield,
      when: "A pass is travelling to your direct opponent and you can get there first.",
      detail: "Step across her line before she receives. Angle your foot to redirect the pass to a teammate in one touch. If the pass is closed, secure the ball first.",
      cue: "Beat her to the ball. Make the interception a pass.",
      direct: ["stepping-in", "interception-pass", "one-touch-pass"],
      conditional: ["inside-foot-interception", "outside-foot-interception", "extended-leg-interception", "clean-interception", "interception-into-forward-action", "inside-foot-pass", "outside-foot-pass", "reacceleration"],
    }],
  },
];

const box = [{
  slot: 5,
  definition: "If you are outside the first duel, anticipate where the second ball will drop. Get there before the opponent can shoot.",
  actions: [{
    key: "win-the-second-ball", title: "Win the second ball", positionIds: outfield,
    when: "A teammate contests the first ball in or around our box.",
    detail: "Adjust before first contact to cover the likely drop. Attack the second ball before the opponent. Secure it or clear the danger. If she gets there first, block the shot.",
    cue: "Read the drop. Be there first.",
    conditional: ["defensive-feet-position", "lateral-shuffle", "crossover-steps", "defensive-change-of-direction", "reacceleration", "standing-tackle", "poke-tackle", "block-tackle", "first-time-clearance", "directed-clearance", "aerial-clearance", "cushion-touch", "directional-first-touch", "ball-protection", "tackle-retain-possession", "shot-block", "standing-block", "sliding-block"],
  }],
}];

const groups = {
  "build-up": buildUp,
  "creating-phase": creating,
  "high-press-vs-gk": pressing,
  "high-press": pressing,
  "box-defending": box,
};

export const principleDetails = {};
export const principleActions = [];
export const principleActionSkills = {};
for (const [subPhaseId, group] of Object.entries(groups)) {
  for (const { slot, definition, actions } of group) {
    const relatedPrincipleId = `mini-game-principle-${subPhaseId}-${slot}`;
    principleDetails[relatedPrincipleId] = definition;
    for (const { key, title, when, detail, positionIds, cue, direct = [], conditional = [] } of actions) {
      const id = `${subPhaseId}-${key}`;
      principleActions.push({ id, subPhaseId, title, when, detail, positionIds, relatedPrincipleId });
      // The editable primary link above is authoritative. Do not also suggest
      // the same MG if the team later changes or clears that link.
      principleActionSkills[id] = { direct, conditional, principleIds: [], note: cue };
    }
  }
}
Object.freeze(principleDetails);
Object.freeze(principleActions);
Object.freeze(principleActionSkills);
