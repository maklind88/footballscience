// Display only, after the team RPC has resolved the assigned coach. The stored
// title is also an access and notification check, so never rewrite the profile.
function projectLeadershipCoach(coach) {
  const name = typeof coach?.name === "string" ? coach.name.trim().slice(0, 180) : "";
  if (!name || name.includes("@") || coach.role !== "Head of Leadership") return null;
  const role = /^Grant\s+Barge$/i.test(name) ? "Senior Director of Leadership" : coach.role;
  return { name, role };
}

module.exports = { projectLeadershipCoach };
