const sections = [
  ["overview", "Overview", ["overview", "checkins", "exposure", "session"]],
  ["load-plan", "Microcycle", ["load-plan", "microcycle", "drills", "balance", "method"]],
  ["players", "Players", ["players", "player", "positions", "testing"]],
  ["season", "Analysis", ["season"]],
  ["lift", "Lift", ["lift"]],
];

export function navigation(ctx, action) {
  const { view, escape, loadPlanningEnabled, checkinsEnabled } = ctx;
  const coach = view === "coach";
  const current = view === "load-plan" && ctx.planning?.mode !== "team" ? "player" : view;
  const active = sections.find(([, , views]) => views.includes(current))?.[0] ?? "data";
  const primary = coach
    ? ""
    : sections
        .filter(([key]) => key !== "load-plan" || loadPlanningEnabled)
        .filter(([key]) => key !== "lift")
        .map(([key, label]) => action(escape, "view", key, label, key === active ? ' aria-current="page"' : ""))
        .join("");
  const secondary = {
    overview:
      view === "overview"
        ? []
        : [
            ["session", "Session details"],
            ...(checkinsEnabled
              ? [
                  ["checkins", "Wellness & RPE"],
                  ["exposure", "Participation"],
                ]
              : []),
          ],
    "load-plan":
      view === "load-plan"
        ? []
        : [
            ["load-plan", "Team week"],
            ["balance", "Week balance"],
            ["microcycle", "Week structure"],
            ["drills", "Drill Library"],
            ["method", "References"],
          ],
    players:
      view === "load-plan"
        ? []
        : [["players", "Squad"], ["positions", "Positions"], ...(checkinsEnabled ? [["testing", "Testing"]] : [])],
    lift: [],
    season: [],
    data: [
      ["data", "Data Review"],
      ...(checkinsEnabled ? [["gps-devices", "GPS Devices"], ["intake", "Add data"]] : []),
      ...(ctx.gpsHistoryEnabled ? [["gps-history", "GPS History"]] : []),
    ],
  }[active];
  const options = secondary
    .map(([key, label]) => action(escape, "view", key, label, ` aria-pressed="${view === key}"`))
    .join("");
  const plans =
    active === "players" && loadPlanningEnabled && view !== "load-plan"
      ? action(escape, "open-baselines", "", "Baselines")
      : "";
  const data = coach
    ? ""
    : action(escape, "view", "data", "Data", ` class="pr-data-link"${active === "data" ? ' aria-current="page"' : ''}`);
  const toggle = action(
    escape,
    "view",
    coach ? "overview" : "coach",
    coach ? "Exit coach view" : "Coach view",
    ` class="pr-coach-toggle" aria-pressed="${coach}"`,
  );
  const lift = !coach && ctx.liftEnabled ? action(escape,"view","lift","Lift",` class="pr-lift-link"${active==="lift"?' aria-current="page"':""}`) : "";
  return { primary:primary + data + lift, links: coach ? "" : options + plans, tools:toggle };
}
