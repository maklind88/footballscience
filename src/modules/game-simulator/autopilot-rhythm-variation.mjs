export function createAutopilotRhythmVariation({
  clamp, getActionSpaceValue, getAttackingDepth, getAutoPilotCandidatePattern,
  getAutoPilotPossessionPlan, getPitchLaneIndex, getPitchLaneKey, getPitchThreatProfile,
  getPlayerPressureLoad, getPossessionRhythmContext, getRecentPossessionSteps, getRecordedStepPattern,
  isSupportRole, isTransitionAttackStyle, possessionRhythmDefaults, uniquePrincipleLabels,
}) {
  function getAutoPilotRhythmGovernorAdjustment(candidate, carrier, startPoint, profile = {}) {
    if (!candidate?.target || !carrier?.team || !startPoint) {
      return { score: 0, labels: [], context: null };
    }
    const teamId = carrier.team;
    const rhythm = getPossessionRhythmContext(teamId, 10);
    if (!rhythm.steps) {
      return { score: 0, labels: [], context: null };
    }
    const recent = getRecentPossessionSteps(teamId, 7);
    const pattern = getAutoPilotCandidatePattern(candidate, carrier, startPoint);
    const targetThreat = getPitchThreatProfile(candidate.target, teamId);
    const startThreat = getPitchThreatProfile(startPoint, teamId);
    const actionSpace = getActionSpaceValue(startPoint, candidate.target, teamId, profile);
    const pressure = getPlayerPressureLoad(carrier, startPoint);
    const targetSeconds = profile.targetPossessionSeconds ?? possessionRhythmDefaults.targetSeconds;
    const averageActionTime = rhythm.duration / Math.max(rhythm.steps, 1);
    const targetActionTime = clamp(1.42 - (profile.tempo ?? 0.55) * 0.42, 0.72, 1.35);
    const maturity = clamp(rhythm.duration / Math.max(targetSeconds, 0.1), 0, 1.8);
    const recentPatterns = recent
      .map((step) => getRecordedStepPattern(step, teamId))
      .filter(Boolean);
    const recentVerticalActions = recentPatterns
      .slice(0, 3)
      .filter((entry) => ["line-break", "carry-forward", "front-line"].includes(entry.family)).length;
    const recentRecycles = recentPatterns
      .slice(0, 4)
      .filter((entry) => entry.family === "recycle" || entry.forwardGain <= -4.5).length;
    const recentFinalThird = recent.filter((step) => {
      const point = step.target ?? step.afterSnapshot?.ball?.position ?? null;
      return point && getAttackingDepth(point, teamId) >= 67;
    }).length;
    const recentShots = recent.filter((step) => step.actionType === "shot").length;
    const directStyle = profile.directness >= 0.68 || isTransitionAttackStyle(profile.styleKey) || profile.styleKey === "route-one";
    const rushedTempo =
  rhythm.steps >= 2 &&
  averageActionTime < targetActionTime * 0.72 &&
  !directStyle &&
  pressure <= 0.58;
    const stalePossession =
  rhythm.steps >= 3 &&
  rhythm.lineBreaks === 0 &&
  (rhythm.sidewaysPasses >= 2 || rhythm.backPasses >= 1 || recentRecycles >= 2);
    const overTargetWithoutThreat =
  maturity >= 0.9 &&
  targetThreat.value < startThreat.value + 0.06 &&
  rhythm.lineBreaks === 0;
    const finalThirdNeedsEndProduct =
  recentFinalThird >= 2 &&
  recentShots === 0 &&
  (getAttackingDepth(startPoint, teamId) >= 64 || startThreat.value >= 0.5);
    const supportAction =
  candidate.actionType === "pass" &&
  pattern.passDistance <= 20 &&
  pattern.forwardGain >= -8 &&
  (isSupportRole(pattern.receiverRoleKey) || pattern.receiverRoleKey === "rest" || pattern.receiverRoleKey === "gk");
    const valueAction =
  candidate.actionType === "shot" ||
  candidate.mustShoot ||
  candidate.isBoxPass ||
  candidate.isLineBreak ||
  targetThreat.value >= 0.62 ||
  actionSpace.lineBreakCount >= 1 ||
  pattern.forwardGain >= 7;
    const sterileAction =
  candidate.actionType === "pass" &&
  !candidate.isSwitch &&
  pattern.forwardGain < 3 &&
  targetThreat.value <= startThreat.value + 0.04 &&
  actionSpace.lineBreakCount === 0;
    const switchOrChangeLane =
  candidate.actionType === "pass" &&
  (candidate.isSwitch || Math.abs(getPitchLaneIndex(pattern.laneKey) - getPitchLaneIndex(getPitchLaneKey(startPoint))) >= 2);
    const labels = [];
    let score = 0;
    if (rushedTempo) {
      if (supportAction) {
        score += 0.2 + (profile.shortSupport ?? 0.5) * 0.18;
        labels.push("Rhythm: regain control");
      }
      if (
        candidate.actionType === "pass" &&
  pattern.passDistance >= 28 &&
  !candidate.isSwitch &&
  !candidate.isLineBreak &&
  !candidate.isBoxPass
      ) {
        score -= 0.36 + (1 - (profile.directness ?? 0.5)) * 0.22;
        labels.push("Rhythm: avoid rushed turnover");
      }
      if (candidate.actionType === "dribble" && pattern.forwardGain >= 4 && pressure <= 0.46) {
        score += 0.1 + (profile.carryBias ?? 0.5) * 0.08;
      }
    }
    if (recentVerticalActions >= 2 && !directStyle) {
      if (supportAction || switchOrChangeLane) {
        score += 0.12 + (profile.shortSupport ?? 0.5) * 0.08;
        labels.push("Rhythm: connect after vertical play");
      } else if (pattern.forwardGain >= 9 && !valueAction) {
        score -= 0.22 + (1 - (profile.directness ?? 0.5)) * 0.16;
      }
    }
    if (stalePossession || overTargetWithoutThreat) {
      if (valueAction || switchOrChangeLane) {
        score += 0.26 + (profile.progressionUrgency ?? 0.5) * 0.24;
        labels.push(stalePossession ? "Rhythm: change tempo" : "Rhythm: progress now");
      }
      if (sterileAction) {
        score -= 0.36 + (profile.progressionUrgency ?? 0.5) * 0.26 + maturity * 0.08;
        labels.push("Rhythm: stop sterile circulation");
      }
    }
    if (finalThirdNeedsEndProduct) {
      if (
        candidate.actionType === "shot" ||
  candidate.label === "cutback" ||
  candidate.label === "cross" ||
  candidate.isBoxPass ||
  targetThreat.cutbackZone >= 0.32
      ) {
        score += 0.32 + (profile.shootBias ?? 0.5) * 0.18 + (profile.deliveryBias ?? 0.5) * 0.12;
        labels.push("Rhythm: create end product");
      } else if (sterileAction && pressure <= 0.58) {
        score -= 0.42 + (profile.progressionUrgency ?? 0.5) * 0.2;
      }
    }
    if (
      rhythm.steps <= 1 &&
  !directStyle &&
  candidate.actionType === "shot" &&
  !candidate.mustShoot &&
  startThreat.value < 0.62
    ) {
      score -= 0.18;
    }
    return {
      score: clamp(score, -1.18, 1.1),
      labels: uniquePrincipleLabels(labels),
      context: {
        averageActionTime,
        targetActionTime,
        maturity,
        rushedTempo,
        stalePossession,
        overTargetWithoutThreat,
        finalThirdNeedsEndProduct,
        recentVerticalActions,
        recentRecycles,
        recentFinalThird,
        recentShots,
        pattern,
      },
    };
  }
  function getAutoPilotOpeningVariationAdjustment(candidate, carrier, startPoint, profile) {
    if (!candidate?.target || !carrier?.team) {
      return { score: 0, labels: [] };
    }
    const plan = getAutoPilotPossessionPlan(carrier.team, startPoint, profile);
    const rhythm = getPossessionRhythmContext(carrier.team);
    const stepLimit = plan.openingStepLimit ?? 0;
    if (!plan.openingKey || rhythm.steps >= stepLimit) {
      return { score: 0, labels: [] };
    }
    const pattern = getAutoPilotCandidatePattern(candidate, carrier, startPoint);
    const openingProgress = clamp(rhythm.steps / Math.max(stepLimit, 1), 0, 1);
    const laneFit = (plan.openingLanes ?? []).includes(pattern.laneKey);
    const familyFit = (plan.openingFamilies ?? []).includes(pattern.family);
    const receiverRoleFit = pattern.receiverRoleKey
      ? (plan.openingReceiverRoles ?? []).includes(pattern.receiverRoleKey)
      : candidate.actionType === "dribble" || candidate.actionType === "shot";
    const isLongUnsupported =
  candidate.actionType === "pass" &&
  pattern.passDistance >= 28 &&
  !candidate.isSwitch &&
  !candidate.isLineBreak &&
  !candidate.isBoxPass &&
  (candidate.supportNearTarget ?? 0) <= 0;
    const isSterileSideways =
  candidate.isSidewaysPass &&
  rhythm.sidewaysPasses >= 1 &&
  !familyFit &&
  !laneFit;
    const isEarlyBackPass =
  pattern.forwardGain <= -5 &&
  rhythm.steps >= 1 &&
  rhythm.forwardPasses === 0 &&
  candidate.receiverRoleKey !== "gk" &&
  profile.directness >= 0.5;
    const valuableException =
  candidate.actionType === "shot" ||
  candidate.mustShoot ||
  candidate.isBoxPass ||
  getPitchThreatProfile(candidate.target, carrier.team).value >= 0.62;
    let score = 0;
    if (laneFit) {
      score += 0.18 + (1 - openingProgress) * 0.12;
    }
    if (familyFit) {
      score += 0.26 + (1 - openingProgress) * 0.16;
    }
    if (receiverRoleFit) {
      score += 0.15;
    }
    if (pattern.family === "switch" && plan.openingKey === "switch-to-weak-side" && rhythm.steps >= 1) {
      score += 0.28 + profile.switchBias * 0.18;
    }
    if (pattern.family === "wide-overload" && plan.openingKey === "wide-probe") {
      score += 0.32 + profile.overlapBias * 0.2;
    }
    if (pattern.family === "line-break" && plan.openingKey === "half-space-probe") {
      score += 0.24 + profile.lineBreakBias * 0.22;
    }
    if (pattern.family === "front-line" && plan.openingKey === "vertical-threat") {
      score += 0.28 + profile.directness * 0.18;
    }
    if (!valuableException) {
      if (isLongUnsupported) {
        score -= plan.openingLongPassPenalty ?? 0.32;
      }
      if (isSterileSideways) {
        score -= 0.24 + profile.progressionUrgency * 0.18;
      }
      if (isEarlyBackPass) {
        score -= 0.22 + profile.progressionUrgency * 0.16;
      }
    }
    const labels = [];
    if (score >= 0.24) {
      labels.push(`Opening variation: ${plan.openingLabel}`);
    }
    return {
      score: clamp(score, -0.72, 0.82),
      labels: uniquePrincipleLabels(labels),
      openingKey: plan.openingKey,
    };
  }

  return {
    getAutoPilotRhythmGovernorAdjustment, getAutoPilotOpeningVariationAdjustment,
  };
}
