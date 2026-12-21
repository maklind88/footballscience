export function createSequenceFileActions({
  clearBallAction, cloneVector, defaultScenarioInfo, distance, hasBallAction, logEvent,
  persistCurrentFrameSnapshot, pitch, sequenceStorageKey, squadBlueprints, teams, ui,
  updateSequenceButtons, win, documentRef, URLRef, BlobRef, state, captureSnapshot, applySnapshot,
  cloneSnapshot, cloneSequenceStep, cloneScenarioInfo, markSimulatorSaved, writeSavedSequenceLibrary,
  sanitizeFileName,
}) {
  function createCommittedSnapshotFromCurrentState() {
    const snapshot = captureSnapshot();
    if (state.draftStep?.actionType === "dribble") {
      const carrier = snapshot.players.find(
        (player) => player.id === state.draftStep.carrierPlayerId
      );
      if (carrier && distance(carrier.position, state.ball.position) > 0.02) {
        carrier.position = cloneVector(state.ball.target);
      }
    }
    return snapshot;
  }
  function applyCommittedSnapshot(snapshot) {
    applySnapshot(snapshot);
  }
  function serializeSequence() {
    if (
      state.sequence.steps.length &&
  !state.sequence.isPlaying &&
  !state.isRunning &&
  !hasBallAction() &&
  !state.draftStep
    ) {
      persistCurrentFrameSnapshot(captureSnapshot());
    }
    return {
      version: 1,
      savedAt: new Date().toISOString(),
      surfacePreset: state.surfacePreset,
      weatherPreset: state.weatherPreset,
      scenario: cloneScenarioInfo(state.scenario),
      initialSnapshot: state.sequence.initialSnapshot
        ? cloneSnapshot(state.sequence.initialSnapshot)
        : null,
      steps: state.sequence.steps.map(cloneSequenceStep),
    };
  }
  function loadSequenceData(data) {
    if (!data || !Array.isArray(data.steps)) {
      return false;
    }
    state.sequence.isPlaying = false;
    state.sequence.playbackIndex = -1;
    state.sequence.currentFrameIndex = -1;
    state.sequence.phase = null;
    state.sequence.transition = null;
    state.sequence.actionTargets = null;
    state.sequence.initialSnapshot = data.initialSnapshot
      ? cloneSnapshot(data.initialSnapshot)
      : data.steps[0]?.beforeSnapshot
        ? cloneSnapshot(data.steps[0].beforeSnapshot)
        : null;
    state.surfacePreset = data.surfacePreset ?? state.surfacePreset;
    state.weatherPreset = data.weatherPreset ?? state.weatherPreset;
    state.sequence.steps = data.steps.map(cloneSequenceStep);
    markSimulatorSaved();
    state.example = null;
    state.scenario = cloneScenarioInfo(data.scenario ?? defaultScenarioInfo);
    clearBallAction();
    state.time = 0;
    ui.playPauseButton.textContent = "Start";
    if (state.sequence.initialSnapshot) {
      applySnapshot(state.sequence.initialSnapshot);
    }
    updateSequenceButtons();
    return true;
  }
  function saveSequenceToLocal() {
    if (!state.sequence.steps.length) {
      logEvent("There is no sequence to save yet.");
      return;
    }
    const defaultName =
  state.scenario.title && state.scenario.title !== defaultScenarioInfo.title
    ? state.scenario.title
    : `Sequence ${new Date().toLocaleDateString("en-GB")}`;
    const requestedName = win.prompt("What would you like to name this sequence?", defaultName);
    if (requestedName === null) {
      return;
    }
    const name = requestedName.trim() || defaultName;
    const sequence = serializeSequence();
    const entry = {
      id: `saved-sequence-${Date.now()}`,
      name,
      savedAt: sequence.savedAt,
      sequence,
    };
    writeSavedSequenceLibrary([entry, ...state.savedSequences]);
    markSimulatorSaved();
    logEvent(`Sequence "${name}" was saved centrally.`);
  }
  function loadSequenceFromLocal() {
    if (state.savedSequences.length) {
      const latest = state.savedSequences[0];
      if (loadSequenceData(latest.sequence)) {
        logEvent(`Latest central sequence loaded: ${latest.name}.`);
      } else {
        logEvent("The latest central sequence could not be read.");
      }
      return;
    }
    const raw = win.localStorage.getItem(sequenceStorageKey);
    if (!raw) {
      logEvent("No saved central sequence was found.");
      return;
    }
    try {
      const data = JSON.parse(raw);
      if (loadSequenceData(data)) {
        logEvent(`Saved sequence loaded with ${state.sequence.steps.length} steps.`);
      } else {
        logEvent("The saved sequence could not be read.");
      }
    } catch {
      logEvent("The saved sequence is corrupted and could not be loaded.");
    }
  }
  function downloadSequence(sequenceData = null, suggestedName = null) {
    const data = sequenceData ?? serializeSequence();
    if (!data?.steps?.length) {
      logEvent("There is no sequence to download yet.");
      return;
    }
    const blob = new BlobRef([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URLRef.createObjectURL(blob);
    const link = documentRef.createElement("a");
    const datePart = new Date().toISOString().slice(0, 10);
    link.href = url;
    const fileStem = sanitizeFileName(suggestedName ?? data.scenario?.title ?? "football-sequence");
    link.download = `${fileStem}-${datePart}.json`;
    documentRef.body.appendChild(link);
    link.click();
    link.remove();
    URLRef.revokeObjectURL(url);
    logEvent("Sequence downloaded as JSON.");
  }
  function createStepThumbnail(snapshot) {
    const width = 168;
    const height = 108;
    const sx = width / pitch.length;
    const sy = height / pitch.width;
    const playerCircles = snapshot.players
      .map((player) => {
        const original = squadBlueprints.find((item) => item.id === player.id);
        const color = original?.team === "home" ? teams.home.color : teams.away.color;
        return `<circle cx="${(player.position.x * sx).toFixed(1)}" cy="${(player.position.y * sy).toFixed(1)}" r="3.4" fill="${color}" stroke="white" stroke-width="0.8" />`;
      })
      .join("");
    const ball = snapshot.ball
      ? `<circle cx="${(snapshot.ball.position.x * sx).toFixed(1)}" cy="${(snapshot.ball.position.y * sy).toFixed(1)}" r="2.6" fill="#fff5d6" stroke="#5f4d2d" stroke-width="0.8" />`
      : "";
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <rect width="${width}" height="${height}" rx="10" fill="#1f7a45"/>
        <rect x="2" y="2" width="${width - 4}" height="${height - 4}" rx="8" fill="none" stroke="rgba(255,255,255,0.9)" stroke-width="1.6"/>
        <line x1="${width / 2}" y1="2" x2="${width / 2}" y2="${height - 2}" stroke="rgba(255,255,255,0.9)" stroke-width="1.2"/>
        <circle cx="${width / 2}" cy="${height / 2}" r="14" fill="none" stroke="rgba(255,255,255,0.9)" stroke-width="1.2"/>
        ${playerCircles}
        ${ball}
      </svg>
    `;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  return {
    createCommittedSnapshotFromCurrentState, applyCommittedSnapshot, serializeSequence,
    loadSequenceData, saveSequenceToLocal, loadSequenceFromLocal, downloadSequence, createStepThumbnail,
  };
}
