export function createDecisionVariation({
  getActionSpaceValue, getAutoPilotCandidatePattern, getAutoPilotRoleStrength, getPitchLaneIndex,
  getPitchThreatProfile, getPlayerDecisionContext, getPlayerTendency, getRecentPossessionSteps,
  getRecordedStepPattern, isTransitionAttackStyle, clamp, randomBetween, chooseWeightedOption,
  getPlayerBallControlPoint,
}) {
  function getNaturalDecisionDiversityWeight(candidate, profile = {}, options = {}) {
    const carrier = options.carrier ?? candidate?.carrier ?? null;
    const startPoint =
  options.startPoint ??
  (carrier ? getPlayerBallControlPoint(carrier) : null);
    if (!candidate?.target || !carrier?.team || !startPoint) {
      return 1;
    }
    const recent = getRecentPossessionSteps(carrier.team, 7)
      .map((step) => getRecordedStepPattern(step, carrier.team))
      .filter(Boolean);
    if (!recent.length) {
      return 1;
    }
    const pattern = getAutoPilotCandidatePattern(candidate, carrier, startPoint);
    const targetThreat = getPitchThreatProfile(candidate.target, carrier.team);
    const lastPattern = recent[0] ?? null;
    let familyStreak = 0;
    let laneStreak = 0;
    for (const entry of recent) {
      if (entry.family === pattern.family) {
        familyStreak += 1;
      } else {
        break;
      }
    }
    for (const entry of recent) {
      if (entry.laneKey === pattern.laneKey && entry.thirdKey === pattern.thirdKey) {
        laneStreak += 1;
      } else {
        break;
      }
    }
    const sameReceiverRoleCount = pattern.receiverRoleKey
      ? recent.filter((entry) => entry.receiverRoleKey === pattern.receiverRoleKey).length
      : 0;
    const sameSpaceCount = recent.filter((entry) => entry.targetSpaceLabel === pattern.targetSpaceLabel).length;
    const highValueException =
  candidate.actionType === "shot" ||
  candidate.mustShoot ||
  candidate.isBoxPass ||
  candidate.isLineBreak ||
  targetThreat.value >= 0.7 ||
  targetThreat.centralPocket >= 0.48;
    const identityRepeat =
  ((profile.styleKey === "wing-play" || profile.styleKey === "overlap-wide") &&
  ["wide-overload", "cross", "cutback", "switch"].includes(pattern.family)) ||
  ((profile.styleKey === "control-possession" || profile.styleKey === "tiki-taka" || profile.styleKey === "fluid-combinations") &&
  ["support-link", "third-player", "line-break"].includes(pattern.family)) ||
  (isTransitionAttackStyle(profile.styleKey) &&
  ["line-break", "carry-forward", "front-line", "shot"].includes(pattern.family));
    const repeatTolerance = identityRepeat ? 0.56 : 1;
    const laneShiftFromLast = lastPattern
      ? Math.abs(getPitchLaneIndex(pattern.laneKey) - getPitchLaneIndex(lastPattern.laneKey))
      : 0;
    let weight = 1;
    if (!highValueException) {
      weight -= clamp(familyStreak * 0.1 * repeatTolerance, 0, 0.34);
      weight -= clamp(laneStreak * 0.12, 0, 0.38);
      weight -= clamp((sameReceiverRoleCount - 1) * 0.05, 0, 0.18);
      weight -= clamp((sameSpaceCount - 2) * 0.05, 0, 0.2);
    }
    if (laneStreak >= 2 && laneShiftFromLast >= 2) {
      weight += 0.18 + (profile.switchBias ?? 0.5) * 0.1;
    }
    if (familyStreak >= 2 && pattern.family !== lastPattern?.family) {
      weight += 0.14 + (profile.tempo ?? 0.5) * 0.08;
    }
    if (recent.some((entry) => entry.family === "recycle") && pattern.forwardGain >= 6) {
      weight += 0.12 + (profile.progressionUrgency ?? 0.5) * 0.08;
    }
    if (highValueException) {
      weight += candidate.actionType === "shot" ? 0.12 : 0.06;
    }
    const naturalNoise = randomBetween(
      -clamp(0.04 + (profile.risk ?? 0.5) * 0.04, 0.04, 0.1),
      clamp(0.05 + (profile.tempo ?? 0.5) * 0.06, 0.05, 0.12)
    );
    return clamp(weight + naturalNoise, highValueException ? 0.72 : 0.36, 1.42);
  }
  function getAutoPilotDecisionPersonalityWeight(candidate, profile = {}, options = {}) {
    const carrier = options.carrier ?? candidate?.carrier ?? null;
    const startPoint =
  options.startPoint ??
  (carrier ? getPlayerBallControlPoint(carrier) : null);
    if (!candidate?.target || !carrier || !startPoint) {
      return 1;
    }
    const context = getPlayerDecisionContext(carrier);
    const pattern = getAutoPilotCandidatePattern(candidate, carrier, startPoint);
    const targetThreat = getPitchThreatProfile(candidate.target, carrier.team);
    const actionSpace = getActionSpaceValue(startPoint, candidate.target, carrier.team, profile);
    const decisionSecurity = clamp(
      context.profile.perception * 0.24 +
  context.profile.decisionQuality * 0.3 +
  context.profile.tacticalDiscipline * 0.18 +
  context.profile.composure * 0.16 +
  context.profile.technicalSecurity * 0.12,
      0,
      1
    );
    const creativeFreedom = clamp(
      (profile.risk ?? 0.5) * 0.26 +
  (profile.tempo ?? 0.5) * 0.16 +
  (1 - context.profile.tacticalDiscipline) * 0.14 +
  context.profile.decisionQuality * 0.18,
      0,
      0.72
    );
    const underPressure = clamp(context.pressure, 0, 1);
    const isHighValue =
  candidate.mustShoot ||
  candidate.isLineBreak ||
  candidate.isBoxPass ||
  candidate.actionType === "shot" ||
  targetThreat.value >= 0.62 ||
  targetThreat.centralPocket >= 0.42 ||
  actionSpace.spacePriority?.score >= 0.62;
    let fit = 0;
    let tendencyFit = 0;
    if (candidate.actionType === "dribble") {
      fit =
  getAutoPilotRoleStrength(carrier, "dribbler") * 0.58 +
  getAutoPilotRoleStrength(carrier, "runner") * 0.22;
      tendencyFit =
  getPlayerTendency(carrier, "dribble") * 0.62 +
  getPlayerTendency(carrier, "boxRun") * 0.18;
    } else if (candidate.actionType === "shot") {
      fit =
  getAutoPilotRoleStrength(carrier, "finisher") * 0.66 +
  getAutoPilotRoleStrength(carrier, "runner") * 0.12;
      tendencyFit =
  getPlayerTendency(carrier, "boxRun") * 0.28 +
  (profile.shootBias ?? 0.5) * 0.28;
    } else if (pattern.family === "switch" || candidate.isSwitch) {
      fit =
  getAutoPilotRoleStrength(carrier, "switcher") * 0.62 +
  getAutoPilotRoleStrength(carrier, "creator") * 0.18;
      tendencyFit = getPlayerTendency(carrier, "switchPlay") * 0.68;
    } else if (pattern.family === "cross" || pattern.family === "cutback" || candidate.isBoxPass) {
      fit =
  getAutoPilotRoleStrength(carrier, "crosser") * 0.48 +
  getAutoPilotRoleStrength(carrier, "creator") * 0.28;
      tendencyFit =
  getPlayerTendency(carrier, "earlyCross") * 0.46 +
  getPlayerTendency(carrier, "passAndMove") * 0.18;
    } else if (
      pattern.family === "line-break" ||
  pattern.family === "front-line" ||
  candidate.isLineBreak
    ) {
      fit =
  getAutoPilotRoleStrength(carrier, "creator") * 0.46 +
  getAutoPilotRoleStrength(carrier, "receiver") * 0.18;
      tendencyFit =
  getPlayerTendency(carrier, "lineBreakPass") * 0.58 +
  getPlayerTendency(carrier, "passAndMove") * 0.16;
    } else if (pattern.family === "support-link" || pattern.family === "recycle") {
      fit =
  getAutoPilotRoleStrength(carrier, "receiver") * 0.34 +
  getAutoPilotRoleStrength(carrier, "creator") * 0.24;
      tendencyFit =
  getPlayerTendency(carrier, "retain") * 0.5 +
  getPlayerTendency(carrier, "passAndMove") * 0.22;
    } else {
      fit =
  getAutoPilotRoleStrength(carrier, "creator") * 0.32 +
  getAutoPilotRoleStrength(carrier, "receiver") * 0.22;
      tendencyFit = getPlayerTendency(carrier, "passAndMove") * 0.34;
    }
    const personalityFit = clamp((fit + tendencyFit) / 1.18, 0, 1.16);
    const pressureSafetyFit =
  underPressure >= 0.48
    ? candidate.actionType === "pass" && pattern.forwardGain <= 6 && (candidate.receiverPressure ?? 1) <= 0.68
      ? 0.12 + context.profile.pressResistance * 0.1
      : candidate.actionType === "dribble" && getAutoPilotRoleStrength(carrier, "dribbler") >= 0.66
        ? 0.08 + context.profile.pressResistance * 0.08
        : -0.12 * underPressure
    : 0;
    const lowValueRisk =
  !isHighValue &&
  (
    (candidate.actionType === "shot" && targetThreat.box < 0.16) ||
  (candidate.actionType === "pass" && pattern.forwardGain < -5 && !(candidate.isSwitch || pattern.family === "switch")) ||
  (candidate.actionType === "dribble" && actionSpace.openTarget < 0.32 && underPressure >= 0.42)
  );
    const intelligenceGuard =
  lowValueRisk
    ? -0.18 - decisionSecurity * 0.18
    : isHighValue
      ? decisionSecurity * 0.12
      : decisionSecurity * 0.04;
    const naturalVariance = randomBetween(
      -clamp(0.035 + (1 - decisionSecurity) * 0.06, 0.035, 0.095),
      clamp(0.04 + creativeFreedom * 0.08, 0.04, 0.105)
    );
    const score =
  0.9 +
  personalityFit * 0.18 +
  pressureSafetyFit +
  intelligenceGuard +
  naturalVariance;
    return clamp(score, lowValueRisk ? 0.62 : 0.74, isHighValue ? 1.28 : 1.2);
  }
  function chooseScoredCandidateWithVariation(candidates, profile = {}, options = {}) {
    const available = candidates.filter(Boolean);
    if (!available.length) {
      return null;
    }
    const sorted = [...available].sort((a, b) => b.score - a.score);
    const bestScore = sorted[0].score ?? 0;
    const tolerance =
  options.tolerance ??
  clamp(0.54 + (profile.risk ?? 0.5) * 0.52 + (profile.tempo ?? 0.5) * 0.28, 0.55, 1.45);
    const temperature =
  options.temperature ??
  clamp(0.22 + (profile.risk ?? 0.5) * 0.16 + (profile.tempo ?? 0.5) * 0.1, 0.2, 0.58);
    const pool = sorted.filter((candidate, index) => (
      index === 0 ||
  (candidate.score ?? 0) >= bestScore - tolerance ||
  candidate.mustShoot
    ));
    return chooseWeightedOption(pool, (candidate) => {
      const relativeScore = ((candidate.score ?? 0) - bestScore) / Math.max(temperature, 0.01);
      const principleBoost = candidate.isPrinciplePattern ? 1.1 : 1;
      const preferredBoost = options.preferredCandidate && candidate === options.preferredCandidate ? 1.35 : 1;
      const shotBoost = candidate.actionType === "shot" && (candidate.mustShoot || profile.phaseKey === "finalThird") ? 1.25 : 1;
      const diversityWeight = getNaturalDecisionDiversityWeight(candidate, profile, options);
      const personalityWeight = getAutoPilotDecisionPersonalityWeight(candidate, profile, options);
      return Math.exp(relativeScore) * principleBoost * preferredBoost * shotBoost * diversityWeight * personalityWeight;
    });
  }

  return {
    getNaturalDecisionDiversityWeight, getAutoPilotDecisionPersonalityWeight,
    chooseScoredCandidateWithVariation,
  };
}
