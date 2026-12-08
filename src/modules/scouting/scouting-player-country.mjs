const sourceAliases = new Map(Object.entries({
  "bahamas": "BS",
  "bosnia and herzegovina": "BA",
  "cape verde islands": "CV",
  "china pr": "CN",
  "congo": "CG",
  "congo dr": "CD",
  "czech republic": "CZ",
  "faroe islands": "FO",
  "gambia": "GM",
  "great britain": "GB",
  "hong kong": "HK",
  "ivory coast": "CI",
  "korea dpr": "KP",
  "korea republic": "KR",
  "palestine": "PS",
  "republic of ireland": "IE",
  "st kitts and nevis": "KN",
  "tahiti": "PF",
  "trinidad and tobago": "TT",
  "turkey": "TR",
  "united states minor outlying islands": "UM",
}));

const footballRegions = new Map([
  ["england", { code: "ENG", subdivision: "gbeng" }],
  ["scotland", { code: "SCO", subdivision: "gbsct" }],
  ["wales", { code: "WAL", subdivision: "gbwls" }],
  ["northern ireland", { code: "NIR" }],
]);
const nonCountryCodes = new Set(["AC", "CP", "DG", "EA", "EU", "EZ", "IC", "QO", "TA", "UN", "ZZ"]);
const genericSources = new Set(["c america", "europe", "n", "n a", "unknown", "not available"]);
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
let englishRegionCodes;

function countryKey(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function getEnglishRegionCodes() {
  if (englishRegionCodes) return englishRegionCodes;
  const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
  englishRegionCodes = new Map();
  for (const first of letters) {
    for (const second of letters) {
      const code = first + second;
      if (nonCountryCodes.has(code)) continue;
      const name = names.of(code);
      if (!name) continue;
      englishRegionCodes.set(code.toLowerCase(), code);
      englishRegionCodes.set(countryKey(name), code);
    }
  }
  return englishRegionCodes;
}

function renderFlag(code, subdivision) {
  if (subdivision) {
    return String.fromCodePoint(0x1F3F4, ...Array.from(subdivision, (letter) => 0xE0000 + letter.charCodeAt(0)), 0xE007F);
  }
  return /^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(...Array.from(code, (letter) => 0x1F1E6 + letter.charCodeAt(0) - 65))
    : "";
}

function resolveCountries(source, resolveLegacyCode) {
  const countries = [];
  const seen = new Set();
  for (const label of source.replace(/\bn\s*\/\s*a\b/gi, "").split(/[,;/]/).map((value) => value.trim()).filter(Boolean)) {
    const key = countryKey(label);
    if (!key || genericSources.has(key)) continue;
    const region = footballRegions.get(key);
    const knownCodes = getEnglishRegionCodes();
    const legacyCode = resolveLegacyCode(label);
    const code = region?.code || sourceAliases.get(key) || knownCodes.get(key) || knownCodes.get(legacyCode.toLowerCase()) || "";
    const identity = code || key;
    if (seen.has(identity)) continue;
    seen.add(identity);
    countries.push({ label, code, flag: renderFlag(code, region?.subdivision) });
  }
  return countries;
}

export function getScoutingDatabaseCountries(passport = "", birth = "", resolveLegacyCode = () => "") {
  const passports = resolveCountries(passport, resolveLegacyCode);
  return passports.length
    ? { source: "Passport", countries: passports }
    : { source: "Birth country", countries: resolveCountries(birth, resolveLegacyCode) };
}

export function renderScoutingDatabaseCountries({ source, countries }, escapeHtml) {
  if (!countries.length) {
    return '<span class="scouting-discovery-country is-unknown" title="Country not recorded"><span aria-hidden="true">&ndash;</span><span class="scouting-sr-only">Country not recorded</span></span>';
  }
  const label = `${source}: ${countries.map((country) => country.label).join(", ")}`;
  return `<span class="scouting-discovery-country" title="${escapeHtml(label)}">
    <span class="scouting-sr-only">${escapeHtml(label)}</span>
    <span class="scouting-discovery-country-values" aria-hidden="true">${countries.slice(0, 2).map((country) => `
      <span class="scouting-discovery-country-item">${country.flag ? `<span class="scouting-discovery-flag">${country.flag}</span>` : ""}
        <span class="scouting-discovery-country-name">${escapeHtml(countries.length > 1 && country.code ? country.code : country.label)}</span>
      </span>`).join("")}${countries.length > 2 ? `<span>+${countries.length - 2}</span>` : ""}</span>
    ${source === "Birth country" ? '<small class="scouting-discovery-country-source" aria-hidden="true">Born</small>' : ""}
  </span>`;
}
