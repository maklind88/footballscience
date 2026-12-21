// The original schema requires a football phase even for standalone player
// labels. Keep its legacy storage value out of FS Player and analysis results.
const storageDefault = "In Possession";

function playerLabel(subPhase, metadata) {
  return subPhase === "Player" && (metadata?.clipKind || metadata?.clip_kind) === "player";
}

function storagePhase(clip) {
  return clip.phase === "Player" && playerLabel(clip.subPhase, clip.metadata)
    ? storageDefault : clip.phase;
}

function displayedPhase(row, metadata = row.metadata) {
  return row.phase === storageDefault && playerLabel(row.sub_phase, metadata)
    ? "Player" : row.phase;
}

function filterPhase(params, phase) {
  if (!phase) return;
  params.set("phase", "eq." + (phase === "Player" ? storageDefault : phase));
  if (phase === "Player") params.set("sub_phase", "eq.Player");
}

module.exports = { storagePhase, displayedPhase, filterPhase };
