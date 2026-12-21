const canonicalTargetFields = Object.freeze({
  sub_phase: "subPhase",
  team_principle: "teamPrincipleId",
  team_principle_id: "teamPrincipleId",
  mini_game_principle: "miniGamePrincipleId",
  mini_game_principle_id: "miniGamePrincipleId",
  player: "playerId",
  player_id: "playerId",
  pitch_zone: "pitchZone",
});

export function canonicalCodingTargetField(value = "") {
  const field = String(value || "").trim();
  return canonicalTargetFields[field] || field;
}
