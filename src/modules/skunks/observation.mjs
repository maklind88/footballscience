// Each rule describes one trial, not a target percentage or an invented time limit.
// Match the selected principle first: a mixed drill can have many unrelated cues.
const observations = [
  // These checks follow the action definitions in Game Model's principle-actions.mjs.
  [/sop with missile/,
    "each attempted long switch", "did the diagonal give the opposite winger a 1v1?",
    "we draw pressure to one side and the driven diagonal reaches the opposite winger before cover arrives"],
  [/sop with ryt[h]?m/,
    "each attempted ground switch", "did we reach the weak side before the defence shifted across?",
    "the switch goes through multiple players using diagonal ground passes, with at most two touches per player, before cover arrives"],
  [/air gate/,
    "each lofted pass behind the line", "did the runner meet the lifted pass in stride?",
    "the runner is onside at release and meets the ball beyond the defender before the goalkeeper can reach it"],
  [/split.*double/,
    "each winger and fullback pairing at the same width", "did the pair split when the inside lane opened?",
    "one runs inside and the other holds width, so the pair finish further apart across the pitch than up it"],
  [/2[.,]5 corridors/,
    "each lateral ball movement", "did the build-up unit stay within 2.5 corridors?",
    "the widest two build-up players are at most half a pitch width apart when the next player receives"],
  [/1v1 duels.*1 touch/,
    "each opponent reception under pressure", "did we win the ball before the second touch?",
    "the defender arrives on the first touch and wins possession before the receiver touches the ball again"],
  [/zero player/,
    "each pass towards our back line", "did the spare defender remain free to cover?",
    "each direct opponent is marked and the extra defender is free behind the duel when the pass arrives"],
  [/break pass/,
    "each attempted interception", "did we step in front and start an attack?",
    "the defender intercepts before the opponent receives and directs the ball to a teammate"],
  [/2 ball orientation/,
    "each loose ball after a duel in our box", "did a covering defender get there before the shot?",
    "a defender outside the first duel reaches the second ball before the opponent can shoot"],
  [/max sprint/,
    "each regain", "did a supporting runner sprint forward immediately?",
    "a teammate visibly accelerates into a forward sprint before the ball carrier releases the first pass"],
  [/open body positioning/,
    "each delivery into our box", "could the defender see both the ball and the runner?",
    "the defender checks the runner and stays side-on to both threats until the delivery arrives"],
  [/\bopen body (shape|position)|half.turn|body orientation/,
    "each reception", "did the receiver open up before the first touch?",
    "the receiver can see the incoming pass and a forward option without turning after the first touch"],
  [/\bscan|shoulder check|check.*shoulder/,
    "each reception", "did the receiver check over a shoulder before receiving?",
    "the receiver visibly looks away from the ball to check the space before the pass arrives"],
  [/away foot|back foot|far foot/,
    "each pass to a marked player", "did the pass reach the foot away from pressure?",
    "the first touch is on the side furthest from the defender, with the receiver between defender and ball"],
  [/first touch|directional touch/,
    "each reception", "did the first touch take the ball into free space?",
    "the first touch moves the ball away from pressure and the receiver can play the next action without a recovery touch"],
  [/\blrt\b|left.*right.*through/,
    "each controlled reception", "did the receiver have options left, right and through?",
    "at the first touch there is a clear passing lane on each side and one through the line of pressure"],
  [/pass (?:n|and|&) move|pass move|play n go|give and go/,
    "each completed pass", "did the passer move into a new passing lane?",
    "the passer moves after releasing the ball and is available for a return pass before the receiver plays on"],
  [/third (?:player|man)|find the third|\bft3\b/,
    "each pass into a link player", "did a third player receive the next pass?",
    "the link player finds a different teammate beyond pressure and that teammate controls the ball"],
  [/free player|find the spare|unmarked player/,
    "each possession", "did we find a free player beyond pressure?",
    "a teammate beyond the nearest defender receives and controls the ball before an opponent can challenge"],
  [/change corridor|switch (?:the )?play/,
    "each attempted switch", "did we move the ball into a different corridor under control?",
    "a teammate controls the ball in the new corridor before an opponent touches it"],
  [/short structure|build .*with gk|first line|break.*press|play (?:out|through)|escape.*press|space created by.*press/,
    "each build-up", "did we break the first line of pressure under control?",
    "a teammate receives beyond the first pressing line and keeps possession on the next action"],
  [/duels? 1v1|1v1 duels?|defend.*1v1/,
    "each defensive duel", "did the defender stop the attacker getting past?",
    "the defender wins the ball, forces play back or sends the ball out before the attacker gets beyond them"],
  [/drive past|1v1|1 v 1|take.on/,
    "each attacking duel", "did the ball carrier get past the defender?",
    "the carrier and ball both pass the defender and the carrier keeps control for the next touch"],
  [/play forward|progress forward|progress quickly/,
    "each controlled reception", "did the next action move play forward?",
    "the next pass reaches a teammate closer to goal or the receiver carries beyond the nearest defender under control"],
  [/defend.*overlap|defend.*underlap/,
    "each overlapping or underlapping run", "did we prevent a free reception behind us?",
    "a defender tracks the runner or hands them over before a pass can reach them unmarked"],
  [/overlap|underlap|run past ball/,
    "each wide reception", "did a supporting runner get beyond the ball carrier?",
    "the supporting player moves past the carrier on the inside or outside and offers a clear passing lane before release"],
  [/counter ?movement|blindside run|blinside run/,
    "each run to receive", "did the runner lose the marker with a change of direction?",
    "the runner first moves away, then separates from the marker to receive in space"],
  [/cutback|cut back/,
    "each cutback attempt", "did the cutback find a teammate arriving in the box?",
    "the ball travels backwards from the wide area and a teammate makes first contact in the central scoring area"],
  [/cutfront|cut front/,
    "each low delivery across goal", "did the ball reach a runner at the far post?",
    "a runner meets the forward pass at the far post before the defender"],
  [/time.*run|backline|offside/,
    "each run behind the back line", "was the runner onside when the pass was played?",
    "the runner is level with or behind the offside line at release and gets beyond the line to meet the pass"],
  [/create number.*box|attack.*same gate|find a gate/,
    "each delivery into the box", "did two attackers arrive together in the target area?",
    "at least two attackers reach the same target area as the ball arrives, not after the first contact"],
  [/attack.*box|attack.*zone|sweet spot|finishing|scoring threat/,
    "each delivery into the box", "did an attacker arrive in the target space with the ball?",
    "an attacker runs into the target space as the ball arrives and makes first contact"],
  [/highest point|link player/,
    "each forward pass into the highest player", "did support arrive for the next action?",
    "the receiver has a clear layoff to a supporting teammate on the first touch"],
  [/disorganise|open space|create.*space|lock.*defender|create.*advantage|provoke press|ask question|^direct opponent/,
    "each attempt to draw a defender", "did we use the space the defender left?",
    "the defender moves towards the ball and a teammate receives in the vacated space on the next pass"],
  [/delay|stop progression/,
    "each loss of possession", "did the nearest defender delay the counter?",
    "the opponent has to stop, turn or play sideways before a covering defender recovers"],
  [/regain control|counter ?press|win it|win ball|wttbq/,
    "each loss of possession", "did our first pressure stop forward play?",
    "we win the ball back or force the opponent to play backwards on their first action"],
  [/compact|shift|defend together|cover line|connector|squeeze|defend in|^ballside|control the opponent around/,
    "each opponent pass across the pitch", "did our nearest unit shift together?",
    "the nearest defender moves to the receiver and the next defender closes the inside passing lane before the next pass"],
  [/show outside|predictable area|direction of play|protect.*cent|central line|in front of lines/,
    "each press on the ball", "did we force play away from the centre?",
    "the defender closes the inside lane and the next opponent action goes wide or backwards"],
  [/trigger|press.radius|high press|press and smash|press within/,
    "each pressing trigger", "did the nearest defender engage before the next pass?",
    "the defender starts closing on the trigger and reaches the receiver before the ball is released"],
  [/second ball|2nd ball/,
    "each contested first contact", "did we secure the second ball?",
    "our team controls the loose ball before the opponent can play it"],
  [/clearance|clear with control/,
    "each clearance", "did the clearance reach the planned area?",
    "the ball leaves the central danger area and reaches the designated outlet zone"],
  [/regaining|direct transition|transition to goal/,
    "each regain", "did our first action take us towards goal?",
    "the first pass or carry after the regain moves the ball closer to goal and we retain control"],
  [/rest defen|behind attack/,
    "each entry into the final third", "did we keep a spare defender behind the attack?",
    "at the moment of entry, we have more covering players behind the ball than opponents waiting to counter"],
  [/protect.*goal|high value spaces|cover prioritised|defend the ball/,
    "each opponent entry into the box", "did we protect the route to goal?",
    "a defender is between ball and goal and prevents an uncontested shot on the next action"],
  [/numerical advantage|create overload|create numbers/,
    "each local overload", "did we use our extra player?",
    "a defender commits to the ball carrier and the spare player then receives in space"],
  [/follow pressure|close relations|^support/,
    "each reception under pressure", "did a teammate give the receiver an immediate exit?",
    "a nearby teammate moves out of the defender’s cover shadow and offers a clear passing lane at the first touch"],
  [/3 passing lines|three passing lines/,
    "each build-up", "did the player on the ball have three passing options?",
    "three different teammates are available through unobstructed passing lanes at the first touch"],
  [/width|corridors|weak side space/,
    "each controlled build-up", "did we provide an option away from the ball?",
    "an unmarked teammate holds a different wide channel and can receive before the defence shifts across"],
  [/diagonal from|counter attack on weak side/,
    "each regain", "did we escape the regain area diagonally?",
    "the first forward pass or carry leaves the channel where we won the ball and we keep possession"],
  [/distance shooting|shot from/,
    "each shot from outside the box", "did the shot test the goalkeeper?",
    "the shot scores or forces a save, excluding blocked and off-target shots"],
  [/early cross/,
    "each wide attack", "did we cross before the defence recovered?",
    "the delivery reaches the box while a recovering defender is still running towards goal"],
  [/delivery quality|curled balls|long structure/,
    "each delivery", "did the ball reach the planned target zone?",
    "the ball enters the target zone before an opponent intervenes and a teammate can contest the first contact"],
  [/first contact|betwe+n ball|zonal|infront.*behind targets/,
    "each opponent delivery", "did we prevent a free first contact?",
    "the assigned defender gets between the runner and the ball and wins or contests the first contact"],
  [/screens|blocks on/,
    "each planned screen", "did the screen free the target runner?",
    "the target separates from the marker and has an uncontested path to the delivery"],
  [/quick restart|restart quickly|clean first action/,
    "each restart", "did the first receiver retain the ball?",
    "the restart reaches a teammate who completes a pass or carries into space before losing possession"],
];

function normalized(text) {
  return text.toLowerCase().replace(/['\u2019-]/g, " ").replace(/\s+/g, " ").trim();
}

function cueFor(coaching, principle, pattern) {
  const action = normalized(principle);
  const cues = coaching.split(/[\n;!?\u2022]+|(?<!\bNo)\.(?:\s+|$)|,\s+(?![^()]*\))/i)
    .map(s => s.trim().replace(/^[-*]\s*/, "")).filter(s => s.length >= 5 && s.length <= 130);
  const direct = cues.find(s => normalized(s).includes(action)) || cues.find(s => pattern?.test(normalized(s)));
  if (direct) return direct;
  // A shared word like "pass" must not attach a delivery cue to an off-ball run.
  if (/pass.*move|play n go/.test(action)) {
    return cues.find(s => /mov(e|ing).*after.*(pass|releas)|after.*(pass|releas).*mov/i.test(s)) ||
      cues.find(s => /stay playable|offer.*return/i.test(s)) || "";
  }
  if (/open body shape/.test(action)) return cues.find(s => /hips open|open.*hips|side.on|see.*options/i.test(s)) || "";
  if (/\blrt\b/.test(action)) return cues.find(s => /multiple options|three (passing )?lanes/i.test(s)) || "";
  if (pattern) return "";
  const keywords = (action.match(/[a-z]{4,}/g) || [])
    .filter(word => !["with", "from", "into", "when", "before", "after", "ball", "player", "play", "pass"].includes(word));
  return cues.find(s => keywords.some(key => normalized(s).split(/\s+/).includes(key))) ||
    (cues.length === 1 ? cues[0] : "");
}

function fallback(principle, context, cue) {
  let trial = "each repetition";
  if (/passing|receiv|rondo|possession/.test(context)) trial = "each controlled reception";
  else if (/press|defend/.test(context)) trial = "each opponent possession";
  else if (/finish|attack/.test(context)) trial = "each attack";
  const question = principle.endsWith("?") ? principle :
    `did we show “${principle}” before the next action?`;
  const target = cue || principle;
  return [null, trial, question, `the player completes this action before the next play: “${target}”`];
}

export function suggestObservation({ exercise = "", principle = "", block } = {}) {
  const action = principle.trim().replace(/\.$/, "");
  if (!action) return { question: "", criterion: "" };
  const context = normalized([exercise, block?.focus, block?.objective].filter(Boolean).join(" "));
  const defensive = /defend|defensive|out of possession|high press/.test(context);
  let key = normalized(action);
  if (defensive && /^1 ?v ?1$/i.test(action)) key = "defend 1v1";
  if (/defend in/.test(key)) key = "compact";
  const rule = observations.find(([pattern]) => pattern.test(key));
  const cue = cueFor(block?.coaching || "", action, rule?.[0]);
  const [, trial, prompt, success] = rule || fallback(action, context, cue);
  const prefix = exercise && exercise.length + prompt.length <= 234 ? `In ${exercise}, ` : "";
  const question = prefix && !action.endsWith("?") ? prefix + prompt : prompt[0].toUpperCase() + prompt.slice(1);
  const specified = cue.match(/^(?:count (?:a )?)?yes (?:if|when) (.+)$/i);
  const base = `Count ${trial} once. Yes if ${specified?.[1] || success}.`;
  if (specified) return { question, criterion: base };
  const detail = rule && cue && normalized(cue) !== normalized(action) ? ` Cue: “${cue}”.` : "";
  return { question, criterion: base.length + detail.length <= 300 ? base + detail : base };
}
