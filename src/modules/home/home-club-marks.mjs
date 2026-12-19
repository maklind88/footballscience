// City names and short forms are specific to the Courage schedule.
const courageNames = new Set(["north carolina courage", "nc courage", "ncc"]);
const opponents = new Map();

function register(file, code, ...aliases) {
  const mark = { logo: "assets/team-logos/opponents/" + file, badge: code };
  for (const alias of [code, ...aliases]) opponents.set(alias.toLowerCase(), mark);
}

register("angel-city.svg", "LA", "Angel City", "Angel City FC", "ACFC");
register("bay-fc.svg", "BAY", "Bay FC");
register("boston-legacy.svg", "BOS", "Boston", "Boston Legacy", "Boston Legacy FC");
register("carolina-ascent.png", "ASC", "Carolina Ascent", "Carolina Ascent FC");
register("chicago-stars.svg", "CHI", "Chicago", "Chicago Stars", "Chicago Stars FC");
register("denver-summit.svg", "DEN", "Denver", "Denver Summit", "Denver Summit FC");
register("gotham.svg", "GFC", "Gotham", "Gotham FC", "NJ/NY Gotham", "NJ/NY Gotham FC");
register("houston-dash.svg", "HOU", "Houston", "Houston Dash");
register("kansas-city-current.svg", "KC", "Kansas", "Kansas City", "KC Current", "Kansas City Current");
register("orlando-pride.svg", "ORL", "Orlando", "Orlanda", "Orlando Pride", "Orlando Pride SC");
register("portland-thorns.svg", "POR", "Portland", "Portland Thorns", "Portland Thorns FC");
register("racing-louisville.svg", "LOU", "Louisville", "Racing Louisville", "Racing Louisville FC");
register("san-diego-wave.svg", "SD", "San Diego", "San Diego Wave", "San Diego Wave FC");
register("seattle-reign.svg", "SEA", "Seattle", "Seattle Reign", "Seattle Reign FC");
register("utah-royals.svg", "UTA", "Utah", "Utah Royals", "Utah Royals FC");
register("washington-spirit.svg", "WAS", "Washington", "Washington Spirit");
register("brann.png", "BRA", "Brann", "SK Brann");
register("rosenborg.png", "RBK", "Rosenborg", "Rosenborg BK");

function key(value) {
  return String(value || "").toLowerCase().replace(/\s+/g, " ").trim().replace(/ \([ap]m et\)$/, "");
}

function isCourage(club) {
  return courageNames.has(key(club.clubName || club.initials));
}

export function isHomeClub(name, club) {
  const team = key(name);
  return Boolean(team) && (team === key(club.clubName) || team === key(club.initials)
    || (isCourage(club) && courageNames.has(team)));
}

function shieldLabel(team) {
  if (/\b(playoffs?|cup|friendly|scrimmage|tbd|tba|match|unknown)\b/.test(team)) return "✦";
  const words = team.match(/[\p{L}\p{N}]+/gu) || [];
  const initials = words.length > 1 ? words.map((word) => word[0]).join("") : words[0];
  return initials?.slice(0, 3).toUpperCase() || "✦";
}

export function renderClubMark(name, club, escapeHtml, { lazy = false } = {}) {
  const team = key(name);
  const own = isHomeClub(team, club);
  const opponent = !own && isCourage(club) ? opponents.get(team) : null;
  const logo = own ? club.logoUrl : opponent?.logo;
  const badge = (own ? club.initials : opponent?.badge) || shieldLabel(team);
  const image = logo
    ? `<img src="${escapeHtml(logo)}" alt=""${lazy ? ' loading="lazy"' : ""} onerror="this.hidden=true">`
    : "";
  return `<span class="dashboard-match-mark" aria-hidden="true">${image}<b class="dashboard-match-shield">${escapeHtml(badge)}</b></span>`;
}
