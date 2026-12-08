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
  "usa": "US",
  "u s a": "US",
  "united states of america": "US",
  "mex": "MX",
  "can": "CA",
  "uk": "GB",
  "gbr": "GB",
  "holland": "NL",
}));

const footballRegions = new Map([
  ["england", { code: "ENG", label: "England", subdivision: "gbeng" }],
  ["scotland", { code: "SCO", label: "Scotland", subdivision: "gbsct" }],
  ["wales", { code: "WAL", label: "Wales", subdivision: "gbwls" }],
  ["northern ireland", { code: "NIR", label: "Northern Ireland" }],
]);
for (const region of [...footballRegions.values()]) {
  footballRegions.set(region.code.toLowerCase(), region);
}
const nonCountryCodes = new Set(["AC", "CP", "DG", "EA", "EU", "EZ", "IC", "QO", "TA", "UN", "ZZ"]);
const genericSources = new Set(["c america", "europe", "n", "n a", "unknown", "not available"]);
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const englishRegionNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
let englishRegionCodes;

function countryKey(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function getEnglishRegionCodes() {
  if (englishRegionCodes) return englishRegionCodes;
  englishRegionCodes = new Map();
  for (const first of letters) {
    for (const second of letters) {
      const code = first + second;
      if (nonCountryCodes.has(code)) continue;
      const name = englishRegionNames.of(code);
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

export function getScoutingCountryTokens(source = "") {
  return String(source ?? "").replace(/\bn\s*\/\s*a\b/gi, "").split(/[,;/]/)
    .map((value) => value.trim()).filter((value) => countryKey(value) && !genericSources.has(countryKey(value)));
}

function identifyCountry(label, resolveLegacyCode = () => "") {
  const key = countryKey(label);
  const region = footballRegions.get(key);
  const knownCodes = getEnglishRegionCodes();
  const code = region?.code || sourceAliases.get(key) || knownCodes.get(key) || knownCodes.get(resolveLegacyCode(label).toLowerCase()) || "";
  return { id: code || key, code, flag: renderFlag(code, region?.subdivision) };
}

function resolveCountries(source, resolveLegacyCode) {
  const countries = [];
  const seen = new Set();
  for (const label of getScoutingCountryTokens(source)) {
    const { id, code, flag } = identifyCountry(label, resolveLegacyCode);
    if (seen.has(id)) continue;
    seen.add(id);
    countries.push({ label, code, flag });
  }
  return countries;
}

export function normalizeScoutingCountryFilter(value = "") {
  const key = countryKey(String(value ?? ""));
  return /^[a-z]{2,3}$/.test(key) && key !== "all" ? key.toUpperCase() : key.slice(0, 80) || "all";
}

export function normalizeScoutingCountryFilters(value) {
  const selections = Array.isArray(value) ? value : String(value ?? "").split(",");
  return [...new Set(selections.slice(0, 256).map(normalizeScoutingCountryFilter).filter((id) => id !== "all"))].sort();
}

export function getScoutingRecordCountryTokens(passport = "", birth = "") {
  const passports = getScoutingCountryTokens(passport);
  return passports.length ? passports : getScoutingCountryTokens(birth);
}

export function getScoutingCountryFilterOptions(tokens = []) {
  const options = new Map();
  for (const token of new Set(tokens)) {
    const id = getScoutingCountryId(token);
    if (id === "all" || options.has(id)) continue;
    const label = footballRegions.get(id.toLowerCase())?.label ||
      (/^[A-Z]{2}$/.test(id) ? englishRegionNames.of(id) : "") ||
      token.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
    options.set(id, { id, label });
  }
  return [...options.values()].sort((a, b) => a.label.localeCompare(b.label, "en"));
}

export function matchesScoutingCountryToken(token, filter) {
  return getScoutingCountryId(token) === filter;
}

export function getScoutingCountryId(token) {
  return normalizeScoutingCountryFilter(identifyCountry(token).id);
}

export function getScoutingCountryMatchingTokens(tokens, filter) {
  const ids = new Set(normalizeScoutingCountryFilters(filter));
  return [...new Set(tokens.filter((token) => ids.has(getScoutingCountryId(token)))
    .map((token) => token.trim().toLowerCase().replace(/\s+/g, " ")))];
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
