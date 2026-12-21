import { normalizeLeaderboardDate, getLeaderboardTodayValue } from "../leaderboard/leaderboard-helpers.mjs";

const sessionPlannerLeaderboardClosedMonthReason =
  "This Leaderboard month is closed. Points can only be awarded in the active month.";
const sessionPlannerLeaderboardReadOnlyReason =
  "Leaderboard is read-only for your account.";

export function createSessionPlannerLeaderboardAwardAction({
  canEdit = false,
  getNow = () => new Date(),
  selectedDate = "",
  session = {},
  sessionTitle = "Session",
} = {}) {
  const occurredOn = normalizeLeaderboardDate(selectedDate);
  let today = "";
  try {
    today = getLeaderboardTodayValue(getNow());
  } catch {
    // A missing or stale clock must leave the cross-module shortcut fail-closed.
  }
  const hasBlocks = Array.isArray(session?.blocks) && session.blocks.length > 0;
  if (!hasBlocks || !occurredOn || !today || occurredOn > today) {
    return { visible: false, enabled: false, command: null, reason: "" };
  }

  if (occurredOn.slice(0, 7) !== today.slice(0, 7)) {
    return {
      visible: true,
      enabled: false,
      command: null,
      reason: sessionPlannerLeaderboardClosedMonthReason,
      statusLabel: "Month closed",
    };
  }

  if (!canEdit) {
    return {
      visible: true,
      enabled: false,
      command: null,
      reason: sessionPlannerLeaderboardReadOnlyReason,
      statusLabel: "Read only",
    };
  }

  const title = String(sessionTitle ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160) || "Session";
  return {
    visible: true,
    enabled: true,
    command: { occurredOn, title },
    reason: "",
    statusLabel: "",
  };
}
