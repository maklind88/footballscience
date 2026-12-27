import { scoutingPortraits } from "./scouting-portrait-catalog.mjs";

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
  if (!entry || (record[17] && String(record[17]).replace(/^scouting-excel::/, "") !== id)) return null;
  const version = record[20]?.generatedDatasetVersion;
  if (version && version !== "scouting-player-database-v1-24351-100") return null;
  const [, name, club, league, season, age, birth, passport] = entry.row;
  if (record[1] !== name || record[2] !== club || record[3] !== club ||
      record[4] !== league || record[5] !== season || String(record[7]) !== String(age) ||
      record[10] !== birth || record[11] !== passport || /courage/i.test(club)) return null;
  return entry.photo;
}

export function renderPortraitCredit({ title, author, license }, escapeHtml) {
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
  return `<fs-scouting-portrait class="scouting-record-avatar" data-file="${photo.file}" aria-hidden="true"
    title="Photo: ${escapeHtml(photo.author)} · ${escapeHtml(photo.license)}">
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

    loadPortrait() {
      observer?.unobserve(this);
      const file = this.dataset.file;
      if (!files.has(file) || this.querySelector("img")) return;
      const img = new Image(120, 120);
      img.alt = "";
      if (!observer) img.loading = "lazy";
      img.decoding = "async";
      img.draggable = false;
      img.addEventListener("error", () => img.remove(), { once: true });
      img.addEventListener("load", () => img.classList.add("is-loaded"), { once: true });
      this.append(img);
      img.src = "/assets/scouting/portraits/" + file;
    }
  });
}
