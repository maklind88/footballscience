// City names and short forms are specific to the Courage schedule.
const courageNames = new Set(["north carolina courage", "nc courage", "ncc"]);
const opponents = new Map();
const courageTint = { light: "#e5effa", dark: "#273c56" };
const neutralTint = { light: "#eef1f5", dark: "#2d3746" };

// The tints belong to the same local mark as the badge, regardless of fixture order.
function register(file, code, light, dark, ...aliases) {
  const mark = { logo: "assets/team-logos/opponents/" + file, badge: code, tint: { light, dark } };
  for (const alias of [code, ...aliases]) opponents.set(alias.toLowerCase(), mark);
}

register("angel-city.svg", "LA", "#fae9e5", "#4f3437", "Angel City", "Angel City FC", "ACFC");
register("bay-fc.svg", "BAY", "#ffe6e3", "#543336", "Bay FC");
register("boston-legacy.svg", "BOS", "#e0faeb", "#193f38", "Boston", "Boston Legacy", "Boston Legacy FC");
register("carolina-ascent.png", "ASC", "#fff0d9", "#4c3828", "Carolina Ascent", "Carolina Ascent FC");
register("chicago-stars.svg", "CHI", "#e1f3fc", "#1f4056", "Chicago", "Chicago Stars", "Chicago Stars FC");
register("denver-summit.svg", "DEN", "#dfefea", "#183f3d", "Denver", "Denver Summit", "Denver Summit FC");
register("gotham.svg", "GFC", "#e4f5f8", "#244250", "Gotham", "Gotham FC", "NJ/NY Gotham", "NJ/NY Gotham FC");
register("houston-dash.svg", "HOU", "#feeadc", "#503529", "Houston", "Houston Dash");
register("kansas-city-current.svg", "KC", "#ddf4f2", "#1f4247", "Kansas", "Kansas City", "KC Current", "Kansas City Current");
register("orlando-pride.svg", "ORL", "#f0eaf9", "#392e53", "Orlando", "Orlanda", "Orlando Pride", "Orlando Pride SC");
register("portland-thorns.svg", "POR", "#f7e5e8", "#4e2935", "Portland", "Portland Thorns", "Portland Thorns FC");
register("racing-louisville.svg", "LOU", "#eeeaf4", "#39334c", "Louisville", "Racing Louisville", "Racing Louisville FC");
register("san-diego-wave.svg", "SD", "#fce4f0", "#502a44", "San Diego", "San Diego Wave", "San Diego Wave FC");
register("seattle-reign.svg", "SEA", "#e7ebf9", "#28355b", "Seattle", "Seattle Reign", "Seattle Reign FC");
register("utah-royals.svg", "UTA", "#fff3cf", "#483d24", "Utah", "Utah Royals", "Utah Royals FC");
register("washington-spirit.svg", "WAS", "#e6ebf0", "#303b47", "Washington", "Washington Spirit");
register("brann.png", "BRA", "#ffe3e6", "#532a35", "Brann", "SK Brann");
register("rosenborg.png", "RBK", "#efefef", "#38383a", "Rosenborg", "Rosenborg BK");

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

export function resolveClubMark(name, club) {
  const team = key(name);
  const own = isHomeClub(team, club);
  const opponent = !own && isCourage(club) ? opponents.get(team) : null;
  if (opponent) return opponent;
  return {
    logo: own ? club.logoUrl : "",
    badge: (own && club.initials) || shieldLabel(team),
    tint: own && isCourage(club) ? courageTint : neutralTint,
  };
}

export function renderClubMark({ logo, badge }, escapeHtml, { lazy = false } = {}) {
  const image = logo
    ? `<img src="${escapeHtml(logo)}" alt=""${lazy ? ' loading="lazy"' : ""} onerror="this.hidden=true">`
    : "";
  return `<span class="dashboard-match-mark" aria-hidden="true">${image}<b class="dashboard-match-shield">${escapeHtml(badge)}</b></span>`;
}
