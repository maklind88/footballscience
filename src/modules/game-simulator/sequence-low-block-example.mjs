export function createSequenceLowBlockExample({
  clearBallAction, createInitialState, logEvent, setLastFrame, setState, ui, updateModeButtons,
  updateSequenceButtons, vec, state, applySnapshot, cloneSnapshot, buildSnapshotFromFormations,
  withSnapshotOverrides, cancelSequenceAdvance,
}) {
  function createLowBlockPressExample() {
    const startSnapshot = buildSnapshotFromFormations({
      homeFormation: "4-1-4-1",
      awayFormation: "4-3-3",
      selectedPlayerId: "H10",
      ball: {
        position: vec(66, 22),
        ownerPlayerId: "A2",
      },
      overrides: {
        H2: vec(21, 12),
        H3: vec(18, 25),
        H4: vec(18, 43),
        H5: vec(21, 56),
        H6: vec(28, 34),
        H10: vec(38, 24),
        H8: vec(38, 44),
        H11: vec(40, 14),
        H7: vec(40, 54),
        H9: vec(50, 34),
        A2: vec(66, 22),
        A3: vec(74, 34),
        A4: vec(75, 49),
        A5: vec(55, 11),
        A6: vec(60, 27),
        A8: vec(60, 42),
        A7: vec(58, 57),
        A11: vec(46, 15),
        A9: vec(44, 34),
        A10: vec(46, 53),
      },
    });
    const stepOneAfter = withSnapshotOverrides(startSnapshot, {
      overrides: {
        A2: vec(56, 28),
        H10: vec(45.5, 27.5),
        H9: vec(48.5, 32.2),
        H11: vec(39.2, 17.4),
        H6: vec(30.4, 31.8),
        H2: vec(20.6, 14.1),
        H3: vec(18.7, 26.4),
        H4: vec(18.6, 42.2),
        H8: vec(37.6, 41.7),
        H7: vec(39.1, 52.4),
        A6: vec(58.7, 29.5),
        A11: vec(45.4, 17.0),
        A3: vec(73.2, 33.6),
        A5: vec(54.8, 11.7),
      },
      ball: {
        position: vec(56, 28),
        ownerPlayerId: "A2",
      },
    });
    const stepTwoAfter = withSnapshotOverrides(stepOneAfter, {
      overrides: {
        A5: vec(53, 12),
        H11: vec(43, 15.8),
        H10: vec(43.6, 25.4),
        H6: vec(31.4, 31.7),
        H2: vec(21.6, 13.7),
        H9: vec(48.3, 33.3),
        H8: vec(37.2, 41.0),
        H7: vec(38.7, 51.7),
        A2: vec(56, 28.2),
        A6: vec(56.5, 29.1),
        A11: vec(44.8, 16.1),
      },
      ball: {
        position: vec(53, 12),
        ownerPlayerId: "A5",
      },
      selectedPlayerId: "H11",
    });
    const stepThreeAfter = withSnapshotOverrides(stepTwoAfter, {
      overrides: {
        A5: vec(46.5, 10.8),
        H11: vec(46.1, 13.6),
        H10: vec(44.2, 22.9),
        H2: vec(23.2, 13.3),
        H6: vec(32.4, 30.9),
        H3: vec(19.2, 26.0),
        H9: vec(48.0, 33.5),
        A6: vec(54.4, 27.8),
        A11: vec(43.6, 15.0),
      },
      ball: {
        position: vec(46.5, 10.8),
        ownerPlayerId: "A5",
      },
    });
    return {
      scenario: {
        title: "4-1-4-1 low block: centre-back drives forward",
        text:
  "The opposition left centre-back drives the ball into midfield. The nearest No. 8 steps out to press, the striker screens the six, and the holding midfielder protects the pocket in front of the back line.",
        meta:
  "Load the example and hit 'Play From Here' to watch the press step by step with realistic distances.",
      },
      initialSnapshot: startSnapshot,
      overlaySteps: [
        {
          title: "Step 1: No. 8 steps out, No. 9 screens",
          arrows: [
            { from: vec(38, 24), to: vec(45.5, 27.5), color: "#ffe28a", label: "Nearest No. 8 steps out" },
            { from: vec(50, 34), to: vec(48.5, 32.2), color: "#d6efff", label: "No. 9 screens the six" },
            { from: vec(28, 34), to: vec(30.4, 31.8), color: "#d6efff", label: "No. 6 protects the pocket" },
            { from: vec(40, 14), to: vec(39.2, 17.4), color: "#d6efff", label: "Winger tucks in" },
            { from: vec(66, 22), to: vec(56, 28), color: "#ffcf98", label: "Centre-back drives" },
          ],
        },
        {
          title: "Step 2: play is forced wide",
          arrows: [
            { from: vec(56, 28), to: vec(53, 12), color: "#ffcf98", label: "Ball is forced wide" },
            { from: vec(39.2, 17.4), to: vec(43, 15.8), color: "#ffe28a", label: "Winger jumps" },
            { from: vec(45.5, 27.5), to: vec(43.6, 25.4), color: "#d6efff", label: "No. 8 covers inside" },
            { from: vec(30.4, 31.8), to: vec(31.4, 31.7), color: "#d6efff", label: "No. 6 holds" },
          ],
        },
        {
          title: "Step 3: wide trap",
          arrows: [
            { from: vec(53, 12), to: vec(46.5, 10.8), color: "#ffcf98", label: "Full-back drives down the line" },
            { from: vec(43, 15.8), to: vec(46.1, 13.6), color: "#ffe28a", label: "Winger presses hard" },
            { from: vec(21.6, 13.7), to: vec(23.2, 13.3), color: "#d6efff", label: "Full-back covers behind" },
            { from: vec(43.6, 25.4), to: vec(44.2, 22.9), color: "#d6efff", label: "No. 8 locks the inside" },
          ],
        },
      ],
      steps: [
        {
          id: "low-block-step-1",
          actionType: "dribble",
          target: vec(56, 28),
          speed: 4.3,
          speedMode: "manual",
          carrierPlayerId: "A2",
          beforeSnapshot: startSnapshot,
          afterSnapshot: stepOneAfter,
        },
        {
          id: "low-block-step-2",
          actionType: "pass",
          target: vec(53, 12),
          speed: 9,
          speedMode: "manual",
          carrierPlayerId: null,
          receiverPlayerId: "A5",
          beforeSnapshot: stepOneAfter,
          afterSnapshot: stepTwoAfter,
        },
        {
          id: "low-block-step-3",
          actionType: "dribble",
          target: vec(46.5, 10.8),
          speed: 3.3,
          speedMode: "manual",
          carrierPlayerId: "A5",
          beforeSnapshot: stepTwoAfter,
          afterSnapshot: stepThreeAfter,
        },
      ],
    };
  }
  function loadLowBlockPressExample() {
    cancelSequenceAdvance();
    setState(createInitialState());
    setLastFrame(null);
    const example = createLowBlockPressExample();
    state.sequence.steps = example.steps;
    state.sequence.initialSnapshot = cloneSnapshot(example.initialSnapshot);
    state.sequence.isPlaying = false;
    state.sequence.playbackIndex = -1;
    state.sequence.currentFrameIndex = -1;
    state.sequence.phase = null;
    state.sequence.transition = null;
    state.sequence.actionTargets = null;
    state.scenario = example.scenario;
    state.example = {
      id: "low-block-4141",
      overlaySteps: example.overlaySteps,
    };
    applySnapshot(example.initialSnapshot);
    clearBallAction();
    ui.playPauseButton.textContent = "Start";
    updateModeButtons();
    updateSequenceButtons();
    logEvent("4-1-4-1 example loaded: centre-back drives forward and the nearest No. 8 presses.");
  }

  return { createLowBlockPressExample, loadLowBlockPressExample };
}
