import { scoutingPortraits } from "./scouting-portrait-catalog.mjs";
import { resolveTeamPortrait, teamPortraitLookup } from "./scouting-team-portraits.mjs";

const approvedRows = new Map();
for (const [file, author, license, title, rows] of scoutingPortraits) {
  const photo = { file, author, license, title };
  for (const row of rows) {
    const id = row[0];
    approvedRows.set(id, approvedRows.has(id) ? null : { row, photo });
  }
}

// The same Excel row may be returned by the API or a saved snapshot. Neither
// a name nor an import row number on its own establishes a player's identity.
export function scoutingPortrait(record) {
  if (!Array.isArray(record) || record[18] || (record[15] && record[15] !== "scouting-excel")) return null;
  const id = String(record[0] || "").replace(/^scouting-excel::/, "");
  const entry = approvedRows.get(id);
  if (entry === null || (record[17] && String(record[17]).replace(/^scouting-excel::/, "") !== id)) return null;
  const version = record[20]?.generatedDatasetVersion;
  if (version && version !== "scouting-player-database-v1-24351-100") return null;
  if (!entry) return teamPortraitLookup(record, id);
  const [, name, club, league, season, age, birth, passport] = entry.row;
  if (record[1] !== name || record[2] !== club || record[3] !== club ||
      record[4] !== league || record[5] !== season || String(record[7]) !== String(age) ||
      record[10] !== birth || record[11] !== passport || /courage/i.test(club)) return null;
  return entry.photo;
}

export function renderPortraitCredit({ title, author, license, lookup }, escapeHtml) {
  if (lookup) return '<small class="scouting-portrait-credit" hidden></small>';
  const [, type, version] = license.split(" ");
  const source = "https://commons.wikimedia.org/wiki/File:" + title;
  const terms = "https://creativecommons.org/licenses/" + type.toLowerCase() + "/" + version + "/";
  return `<small class="scouting-portrait-credit">
    <a href="${escapeHtml(source)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(title)}">Photo: ${escapeHtml(author)}</a>
    <a href="${escapeHtml(terms)}" target="_blank" rel="noopener noreferrer">${escapeHtml(license)}</a>
    <span>Resized</span>
  </small>`;
}

export function renderScoutingPortrait(photo, initials, escapeHtml) {
  const attributes = photo.lookup
    ? `data-lookup="${escapeHtml(photo.lookup)}"`
    : `data-file="${photo.file}" title="Photo: ${escapeHtml(photo.author)} · ${escapeHtml(photo.license)}"`;
  return `<fs-scouting-portrait class="scouting-record-avatar" ${attributes} aria-hidden="true">
    <span class="scouting-record-avatar-fallback">${escapeHtml(initials)}</span>
  </fs-scouting-portrait>`;
}

// One observer across tabs. Detached/replaced search results must never
// trigger a download. Only catalog files on this origin can be requested.
const tag = "fs-scouting-portrait";
if (globalThis.customElements && !customElements.get(tag)) {
  const files = new Set(scoutingPortraits.map(([file]) => file));
  const observer = globalThis.IntersectionObserver && new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting && entry.target.isConnected) entry.target.loadPortrait();
    }
  });

  customElements.define(tag, class extends HTMLElement {
    connectedCallback() {
      if (observer) observer.observe(this);
      else this.loadPortrait();
    }

    disconnectedCallback() {
      observer?.unobserve(this);
    }

    async loadPortrait() {
      observer?.unobserve(this);
      const { file, lookup } = this.dataset;
      const team = lookup ? await resolveTeamPortrait(lookup) : null;
      if (!this.isConnected || this.dataset.lookup !== lookup || this.querySelector("img")) return;
      if (lookup ? !team : !files.has(file)) return;
      const img = new Image(120, 120);
      img.alt = "";
      if (!observer) img.loading = "lazy";
      img.decoding = "async";
      img.draggable = false;
      img.addEventListener("error", () => img.remove(), { once: true });
      img.addEventListener("load", () => {
        img.classList.add("is-loaded");
        this.querySelector(".scouting-record-avatar-fallback")?.remove();
        if (!team) return;
        this.title = "Source: " + team.provider;
        const credit = this.closest(".scouting-profile-identity")?.querySelector(".scouting-portrait-credit");
        if (!credit) return;
        const link = document.createElement("a");
        link.textContent = this.title;
        link.href = team.source;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        credit.replaceChildren(link);
        credit.hidden = false;
      }, { once: true });
      this.append(img);
      img.src = "/assets/scouting/portraits/" + (team?.file || file);
    }
  });
}
