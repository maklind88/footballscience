export function createDashboardIdentity({
  getElement, getPlatformStructureState, getPlatformTeamDisplayTeam, getPlatformTeamLogoUrl, getUserClubName,
}) {
  function getHomeClubIdentity(currentUser) {
    const structure = getPlatformStructureState();
    const displayTeam = getPlatformTeamDisplayTeam(currentUser, structure) || {};
    const resolvedClubName = String(
      getUserClubName(currentUser, structure)
        || currentUser?.clubName
        || currentUser?.club
        || displayTeam.name
        || "Football Science"
    ).trim();
    const clubName = resolvedClubName && !["club", "team"].includes(resolvedClubName.toLowerCase())
      ? resolvedClubName
      : "Football Science";
    const initials = clubName
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 3)
      .toUpperCase() || "FS";
    return { clubName, initials, logoUrl: getPlatformTeamLogoUrl(displayTeam) };
  }

  function syncHomeClubIdentity(currentUser) {
    const clubNameElement = getElement("dashboardClubName");
    const clubMarkElement = getElement("dashboardClubMark");
    const logoImage = getElement("dashboardClubLogoImage");
    const logoInitials = getElement("dashboardClubLogoInitials");
    const identity = getHomeClubIdentity(currentUser);

    if (clubNameElement) clubNameElement.textContent = identity.clubName;
    clubMarkElement?.setAttribute?.("aria-label", `${identity.clubName} logo`);
    clubMarkElement?.classList?.toggle("has-logo", Boolean(identity.logoUrl));
    if (logoInitials) {
      logoInitials.textContent = identity.initials;
      logoInitials.hidden = Boolean(identity.logoUrl);
    }
    if (logoImage) {
      logoImage.hidden = !identity.logoUrl;
      logoImage.alt = identity.logoUrl ? `${identity.clubName} logo` : "";
      if (identity.logoUrl) {
        logoImage.src = identity.logoUrl;
        logoImage.onerror = () => {
          clubMarkElement?.classList?.remove("has-logo");
          logoImage.hidden = true;
          if (logoInitials) logoInitials.hidden = false;
        };
      } else {
        logoImage.removeAttribute?.("src");
      }
    }
  }

  return { getHomeClubIdentity, syncHomeClubIdentity };
}
