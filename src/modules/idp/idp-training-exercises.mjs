import { gameModelTechnicalSkills } from "../game-model/technical-skills.mjs";
import { activeFocusStatuses } from "./domain/idp-focus-selection.mjs";
import { trainingStations } from "./idp-training-stations.mjs";
import { forSkill } from "./training/station.mjs";
import { individualExerciseId, isIndividualExercise } from "./training/library-content.mjs";
import { libraryDrill } from "./training/library-link.mjs";

const stationsBySkill = new Map();
for (const station of trainingStations) {
  for (const id of Object.keys(station.skills)) {
    if (!stationsBySkill.has(id)) stationsBySkill.set(id, []);
    stationsBySkill.get(id).push(station);
  }
}

const text = (value) => typeof value === "string" ? value.trim() : "";
const words = (value) => text(value).toLowerCase().replace(/['’]/g, "").replace(/&/g, " and ")
  .replace(/[^a-z0-9]+/g, " ").trim();

// Match a whole focus name, never a fragment of a note or a player's position.
// An alias shared by different techniques must be resolved by the coach.
const names = new Map();
for (const skill of gameModelTechnicalSkills) {
  for (const name of [skill.title, ...skill.aliases]) {
    const key = words(name);
    if (key) names.set(key, names.has(key) && names.get(key) !== skill.id ? "" : skill.id);
  }
}

function positionId(position, role) {
  const canonical = value => {
    const label = words(value);
    const midfield = /^(?:cmf )?(6|8|10)$/.exec(label);
    if (midfield) return "CMF-" + midfield[1];
    if (label === "goalkeeper") return "GK";
    if (label === "st") return "9";
    return /^(lb|rb|cb|lw|rw|9|gk)$/.test(label) ? label.toUpperCase() : "";
  };
  return canonical(position) || canonical(role) || (words(position) === "cmf" ? "CMF" : "");
}

// Whole coach titles can suggest one way to practise a stated technique.
// These suggestions are never written back as a player's skill links.
function namedFocus(title, position) {
  const key = words(title);
  if (position === "GK" && /^(?:eliminate preemptive movements )?balanced and set on contact$/.test(key)) return ["set-position"];
  if (key === "ball carrying" && position === "CB") return ["drive-release"];
  if (key === "receiving under pressure" && position === "CMF-8") return ["receiving-on-the-half-turn"];
  if (key === "first touch inside" && ["LW", "RW"].includes(position)) return ["directional-first-touch"];
  if (key === "first touch when under pressure") return ["directional-first-touch"];
  if (/^directional first touch uncomfortable shot away from defend(?:er)?$/.test(key)) return ["directional-first-touch"];
  if (/^orientation open body ?shape and first touch$/.test(key)) return ["open-body-receiving"];
  if (key === "driving with the ball") return ["close-control-carrying"];
  if (key === "finishing in and around the box") return ["shooting-on-the-move", "first-time-finish"];
  if (/^(?:dribble 1v1|1v1 to eliminate fb|1v1 drive diagonal 1v1 uncomfortable shots)$/.test(key)) return ["1v1-change-of-pace"];
  if (key === "delivery and crossing execution") return ["cutback-delivery", "cutfront-delivery", "early-cross"];
  return names.get(key) ? [names.get(key)] : [];
}

// Rank an approved pilot first only when it appears in the current team list.
const pilotSkills = new Map([
  ["build-up-cb-drive-forward-and-provoke-press", "drive-release"],
  ["build-up-8-receive-as-third", "receiving-on-the-half-turn"],
  ["build-with-gk-w-weak-side-duel", "directional-first-touch"],
]);

function selectedSkills(focus, action, position, skillId, actionId) {
  const saved = skillId || text(focus.technicalSkillId || focus.technical_skill_id || focus.metadata?.technical_skill_id);
  const technical = ["", "technical", "tactical"].includes(words(focus.category));
  if (!saved && !technical) return [];
  const named = saved ? [saved] : namedFocus(focus.title, position);
  if (!actionId) return named;
  // Only the caller knows the team's current action links. An empty, removed
  // or unavailable link must never be rebuilt from a catalog default.
  const linked = action.technicalSkillIds ?? action.technical_skill_ids;
  if (!Array.isArray(linked)) return saved ? [saved] : [];
  if (named.length) return named.filter((id) => linked.includes(id));
  const selected = new Set(linked.filter((id) => text(id)));
  const first = pilotSkills.get(actionId);
  return selected.delete(first) ? [first, ...selected] : [...selected];
}

function stationDiagram(diagram, position) {
  const mirror = ["RW", "RB"].includes(position);
  const point = ([x, y]) => [x, mirror ? 100 - y : y];
  const label = /^(LB|CB|RB|CMF(-6|-8|-10)?|LW|RW|9|GK)$/.test(position) ? position.replace("CMF-", "") : "P";
  return {
    players: diagram.players.map((item) => ({
      ...item, label: item.label || label, y: mirror ? 100 - item.y : item.y,
    })),
    cones: diagram.cones.map(point),
    goals: diagram.goals.map(point),
    paths: diagram.paths.map((path) => ({ ...path, points: path.points.map(point) })),
  };
}

function deliveryVariation(skillId, diagram) {
  const early = skillId === "early-cross";
  const start = [early ? 34 : 81, 16];
  const target = skillId === "cutback-delivery" ? [63, 54] : [83, 71];
  const paths = [
    { type: "carry", points: [[27, 16], start] },
    { type: "pass", points: [start, target] },
    { type: "run", points: [[49, 80], target] },
    { type: "pass", points: [target, [93, 61]] },
  ];
  return { ...diagram, paths };
}

function proposal(station, skillId, actionId, position, library) {
  let drill = forSkill(station, skillId);
  if (isIndividualExercise(station)) {
    const id = individualExerciseId(station);
    if (library !== undefined) drill = libraryDrill(station, skillId, drill, library.get(id));
    if (!drill) return [];
    drill.libraryExerciseId = id;
  }
  const {
    skills, roles, diagram, lighterSetup, lighterOutcome, lightMeasure, lighterDiagram,
    lighterPlayers, lighterEquipment, lighterCues, ...card
  } = drill;
  const context = {
    "middle-gate": ["CB", "Can she release into the free lane as the next defender steps?"],
    "receive-half-turn": ["CMF-8", "When the next line opens, can she receive facing forward?"],
    "first-touch-away": ["LW RW", "Can the first touch clear the direct opponent and open the next action?"],
    "back-to-goal": ["9", "Can she protect the first touch until the turn opens?"],
    "attack-the-fullback": ["LW RW", "Can she get her shoulder beyond the direct opponent and keep the next touch?"],
  }[card.id];
  if (context && !context[0].split(" ").includes(position)) card.transfer = context[1];
  const role = roles?.[skillId];
  if (role) card.players += " · Work as " + role;
  if (card.id === "middle-gate" && position !== "CB") card.outcome = "Count passes through the free gate.";
  let simple = lighterSetup;
  if (card.id === "wide-delivery") {
    const instruction = {
      "early-cross": "Cross from the first cone before the back line drops.",
      "cutfront-delivery": "Drive on and angle the ball forward towards the second post.",
      "cutback-delivery": "Reach the byline and pass back towards the arriving 9.",
    }[skillId];
    card.setup += " " + instruction;
    simple += " " + instruction;
    card.cues = [card.cues[0], card.cues[1], instruction];
  }
  if (card.id === "finish-across" && skillId === "first-time-finish") {
    card.easier = "Fix the starting angle. Roll the ball at the same speed for each first-time strike.";
  }
  const standard = {
    ...card, id: card.id + "-" + skillId, skillId, actionId, variant: "standard",
    cue: card.cues.join(" "), cues: [...card.cues], measure: skills[skillId],
    diagram: stationDiagram(card.id === "wide-delivery" ? deliveryVariation(skillId, diagram) : diagram, position),
  };
  const reduced = lighterPractice(standard, simple, lighterOutcome, lightMeasure);
  if (lighterDiagram) reduced.diagram = stationDiagram(lighterDiagram, position);
  if (lighterPlayers) reduced.players = lighterPlayers;
  if (lighterEquipment) reduced.equipment = lighterEquipment;
  if (lighterCues) {
    reduced.cues = [...lighterCues];
    reduced.cue = lighterCues.join(" ");
  }
  return standard.libraryExerciseId && reduced.minutes >= standard.minutes ? [standard] : [standard, reduced];
}

const simplerChecks = {
  "receiving-with-defender-behind": "Check the ball stays within reach and away from the marker’s side.",
  "ball-protection": "Count touches with the hip between the stationary marker and ball.",
  "first-touch-turn": "Count clean turns away from the marker on the first touch.",
  "turn-under-contact": "Check the turn stays within a stride. This version does not test contact.",
  "explosive-exit": "Check that the exit touch and next two steps follow the same line. Test speed later.",
  "controlled-1v1-approach": "Count approaches that finish balanced and side-on at walking pace.",
  "reacceleration": "Check the first step matches the runner. Test speed later.",
  "stepping-in": "Count steps that put the defender across the return lane without contact.",
  "early-cross": "Check the flight clears the near marker and drops ahead of the runner.",
};

function lighterPractice(card, setup, outcome, lightMeasure) {
  const minutes = card.minutes < 8 ? 3 : 4;
  const block = minutes === 3 ? "1" : "1½";
  return {
    ...card, id: card.id + "-lighter", title: card.title.slice(0, 164) + " · Less pressure", variant: "lighter", minutes,
    sourceType: card.sourceType === "proposal" ? "proposal" : "adaptation",
    setup, outcome, measure: lightMeasure || simplerChecks[card.skillId] || card.measure,
    timing: "Two " + block + " min blocks with 1 min between. Walk back and reset between reps.",
    easier: "Walk through one rep. Pause at the key contact.", harder: card.easier,
    cues: [...card.cues],
    diagram: structuredClone({ ...card.diagram, paths: card.diagram.paths.filter((path) => path.type !== "press") }),
  };
}

export function idpTrainingExercises({ focus = {}, position, role, skillId, actionId, library } = {}) {
  if (!focus || focus.deletedAt || focus.deleted_at || focus.archived || text(focus.id).startsWith("legacy-")) return [];
  if (focus.status && !activeFocusStatuses.some((status) => words(status) === words(focus.status))) return [];
  const action = focus.gameModelAction || focus.game_model_action || focus.metadata?.game_model_action || {};
  const savedAction = text(action.actionId || action.action_id);
  const selectedAction = text(actionId) || savedAction;
  const current = !savedAction || savedAction === selectedAction ? action : {};
  const positionKey = positionId(current.positionId || current.position_id || position, role);
  const choices = selectedSkills(focus, current, positionKey, text(skillId), selectedAction);
  const linked = current.technicalSkillIds ?? current.technical_skill_ids;
  const cards = [];
  for (const choice of choices) {
    for (const station of stationsBySkill.get(choice) || []) {
      const confirmed = Array.isArray(linked) && linked.includes(choice);
      cards.push(...proposal(station, choice, confirmed ? selectedAction : "", positionKey, library));
    }
  }
  return cards;
}
