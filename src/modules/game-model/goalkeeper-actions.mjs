// GK publications are session-only seeds. Keep IDs stable and use a new ID
// for a different action so an existing publication keeps its meaning.
export const goalkeeperPosition = Object.freeze({ id: "GK", label: "GK" });

function action(id, title, when) {
  return Object.freeze({ id: `gk-action-${id}`, revision: 0, title, when });
}

export const goalkeeperActionGroups = [
  { label: "Positioning", actions: [
    action("set-before-shot", "Set before the shot", "When the attacker draws back their foot to shoot."),
    action("close-angle", "Close the angle", "When a forward takes a heavy touch towards goal."),
    action("sweep", "Sweep behind the line", "When you can reach a through ball before the striker."),
  ] },
  { label: "Handling", actions: [
    action("claim-cross", "Claim the cross", "When you can meet the ball above the attackers."),
    action("parry-wide", "Parry wide", "When you cannot hold a shot and a rebound would fall centrally."),
    action("recover", "Get back on your feet", "When the ball stays in play after your save."),
  ] },
  { label: "Communication", actions: [
    action("call-keeper", "Call ‘Keeper’ early", "When you commit to collecting the ball in traffic."),
    action("call-runner", "Call out the runner", "When a runner arrives unmarked at the far post."),
    action("push-line", "Push the line up", "When a clearance forces the opposition to play backwards."),
  ] },
  { label: "Distribution", actions: [
    action("scan", "Scan before receiving", "When a teammate shapes to play back to you."),
    action("pass-through", "Find the free pivot", "When the first line of pressure splits and the pivot can turn."),
    action("switch", "Switch the play", "When the press commits to one side and the far full-back is free."),
  ] },
];

export const goalkeeperActions = goalkeeperActionGroups.flatMap(({ actions }) => actions);

export function goalkeeperActionForFocus(reference) {
  return goalkeeperActions.find(({ id, revision }) => id === reference.id && revision === reference.revision);
}

// Only read previously shared snapshots. These topics cannot be selected or saved again.
const previousTopics = new Set([
  "gk-defending-the-goal", "gk-defending-the-area", "gk-defending-the-space",
  "gk-shot-stopping", "gk-reaction-saves", "gk-recoveries", "gk-passing-zone-entries",
  "gk-one-v-one", "gk-crossing", "gk-clearances", "gk-playing-around", "gk-playing-through", "gk-playing-over",
]);

export function isPreviousGoalkeeperTopic(item) {
  return item.revision === 0 && previousTopics.has(item.id);
}
