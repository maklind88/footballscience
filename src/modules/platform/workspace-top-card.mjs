import { platformDefaultClubId, platformDefaultTeamId } from "../../core/app-runtime-constants.mjs";
import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";

const defaultClubName = "Football Science";
let readClubIdentity = () => null;

function normalizeIdentity(identity) {
  const name = String(identity?.name || "").trim() || defaultClubName;
  const initials = String(identity?.initials || "").trim()
    || name.split(/\s+/).map((word) => word[0]).join("").slice(0, 3).toUpperCase();
  return { name, initials, logoUrl: String(identity?.logoUrl || "").trim() };
}

export function resolveWorkspaceClubIdentity({
  user,
  structure,
  team,
  getLogoUrl = () => "",
  getInitials = () => "",
} = {}) {
  const teamId = String(user?.teamId || user?.team_id || "").trim();
  const clubId = String(user?.clubId || user?.club_id || "").trim();
  const accountTeamId = teamId === "team-ncc-first" ? platformDefaultTeamId : teamId;
  const accountClubId = clubId === "club-ncc" ? platformDefaultClubId : clubId;
  if (!user || !team || (accountTeamId && team.id !== accountTeamId) || (accountClubId && team.clubId !== accountClubId)) return null;
  const club = structure?.clubs?.find((candidate) => candidate.id === team.clubId);
  const identity = club || team;
  return {
    name: identity.name,
    logoUrl: (team.logoUrl && getLogoUrl(team)) || getLogoUrl(identity) || getLogoUrl(team),
    initials: getInitials(identity, identity.name),
  };
}

export function initializeWorkspaceTopCards(getClubIdentity, documentRef) {
  readClubIdentity = getClubIdentity;
  documentRef.addEventListener("error", (event) => {
    const image = event.target;
    const mark = image?.parentElement;
    if (image?.tagName !== "IMG" || !mark?.hasAttribute("data-workspace-club-mark")) return;
    mark.classList.remove("has-logo");
    image.hidden = true;
    mark.querySelector("strong").hidden = false;
  }, true);
}

export function renderWorkspaceTopCardIdentity({ title = "", identity } = {}) {
  const { name, initials, logoUrl } = normalizeIdentity(identity ?? readClubIdentity());
  return `<div class="workspace-top-card__identity">
    <span class="workspace-top-card__mark${logoUrl ? " has-logo" : ""}" data-workspace-club-mark aria-hidden="true">
      ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="">` : ""}
      <strong${logoUrl ? " hidden" : ""}>${escapeHtml(initials)}</strong>
    </span>
    <div class="workspace-top-card__copy">
      <h1 class="workspace-top-card__title">${escapeHtml(title)}</h1>
      <p class="workspace-top-card__club">${escapeHtml(name)}</p>
    </div>
  </div>`;
}

// The static workspace shells are reused when the account or active team changes.
export function refreshStaticWorkspaceTopCards(documentRef) {
  const headers = documentRef.querySelectorAll("[data-workspace-club-identity]");
  if (!headers.length) return;
  const { name, initials, logoUrl } = normalizeIdentity(readClubIdentity());
  for (const header of headers) {
    const mark = header.querySelector("[data-workspace-club-mark]");
    const image = mark.querySelector("img");
    const fallback = mark.querySelector("strong");
    header.querySelector(".workspace-top-card__club").textContent = name;
    fallback.textContent = initials;
    if (image.getAttribute("src") === (logoUrl || null)) continue;
    mark.classList.toggle("has-logo", Boolean(logoUrl));
    image.hidden = !logoUrl;
    fallback.hidden = Boolean(logoUrl);
    if (logoUrl) image.src = logoUrl;
    else image.removeAttribute("src");
  }
}
