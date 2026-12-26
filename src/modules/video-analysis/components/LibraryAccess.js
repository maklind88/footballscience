import { escapeHtml } from "./renderHelpers.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";

export function canManageLibrary(context) {
  const user = context?.currentUser;
  return Boolean(user?.id && user.role === "admin" && user.clubId === "club-ncc" &&
    user.teamId === "team-ncc-first" && !user.playerOnly && user.status !== "paused");
}

export function libraryAccessButton() {
  return `<button type="button" data-library-access aria-haspopup="dialog">
    ${playerHeaderIcon("users")}Library access</button>`;
}

export function renderLibraryAccess(teamName) {
  return `<header>
    <div><h2 id="fs-access-title">Library access</h2>
      <p>FS Player &middot; ${escapeHtml(teamName || "First team")}</p></div>
    <button type="button" aria-label="Close library access" data-close>${playerHeaderIcon("x")}</button>
  </header>
  <section data-directory>
    <label>${playerHeaderIcon("search")}<input type="search" aria-label="Search staff" placeholder="Search by name or role" autocomplete="off"></label>
    <div data-members></div>
  </section>
  <section data-confirmation hidden></section>
  <p role="status" hidden></p>
  <button type="button" data-retry hidden>${playerHeaderIcon("refreshCw")} Refresh staff</button>`;
}

export function renderMembers(staff, query) {
  const search = query.trim().toLowerCase();
  const matches = staff.filter(person => (person.name + " " + person.role).toLowerCase().includes(search));
  if (!matches.length) return `<p>${staff.length ? "No matching staff" : "No eligible coaches or analysts"}</p>`;
  return [true, false].map(granted => {
    const members = matches.filter(person => person.hasAccess === granted);
    if (!members.length) return "";
    const action = granted ? "Remove access" : "Give access";
    return `<h3>${granted ? "Has access" : "No access"} (${members.length})</h3>
      <ul>${members.map(person => `<li>
        <div><strong>${escapeHtml(person.name)}</strong><small>${person.role === "coach" ? "Coach" : "Analyst"}</small></div>
        <button type="button" data-change="${escapeHtml(person.id)}" class="${granted ? "remove" : "grant"}"
          aria-label="${action} ${granted ? "for" : "to"} ${escapeHtml(person.name)}">${action}</button>
      </li>`).join("")}</ul>`;
  }).join("");
}

export function renderAccessConfirmation(person) {
  const remove = person.hasAccess;
  const name = escapeHtml(person.name);
  return `<h3>${remove ? "Remove access for" : "Give access to"} ${name}?</h3>
    <p>${remove
      ? "Their FS Player will return to their default library. They will lose access to this library."
      : "This will switch their FS Player to this library, including its shared clips, timelines and playlists."}</p>
    <p>No recordings, tags or playlists will be moved or deleted.</p>
    <footer>
      <button type="button" data-cancel>Cancel</button>
      <button type="button" data-confirm class="${remove ? "remove" : "grant"}">${remove ? "Remove access" : "Give access"}</button>
    </footer>`;
}
