import { expect, test } from "@playwright/test";
import {
  getScoutingCountryFilterOptions,
  getScoutingCountryMatchingTokens,
  getScoutingDatabaseCountries,
  getScoutingRecordCountryTokens,
  matchesScoutingCountryToken,
  normalizeScoutingCountryFilters,
  renderScoutingDatabaseCountries,
} from "../src/modules/scouting/scouting-player-country.mjs";

test("Scouting player countries resolve source aliases, preserve both passports and never use the club", () => {
  const value = getScoutingDatabaseCountries("United States, Mexico; MX", "Canada");
  expect(value.source).toBe("Passport");
  expect(value.countries).toEqual([
    { label: "United States", code: "US", flag: String.fromCodePoint(0x1F1FA, 0x1F1F8) },
    { label: "Mexico", code: "MX", flag: String.fromCodePoint(0x1F1F2, 0x1F1FD) },
  ]);
  expect(getScoutingDatabaseCountries("England", "").countries[0]).toMatchObject({ code: "ENG" });
  expect(getScoutingDatabaseCountries("Korea Republic / C\u00f4te d'Ivoire", "").countries.map(({ code }) => code)).toEqual(["KR", "CI"]);
  expect(getScoutingDatabaseCountries("Bosnia and Herzegovina / Trinidad and Tobago", "").countries.map(({ code }) => code)).toEqual(["BA", "TT"]);
});

test("Scouting country options group aliases without losing exact membership", () => {
  const dual = getScoutingRecordCountryTokens("United States; Mexico", "Canada");
  expect(dual.some((token) => matchesScoutingCountryToken(token, "US"))).toBe(true);
  expect(dual.some((token) => matchesScoutingCountryToken(token, "MX"))).toBe(true);
  expect(dual.some((token) => matchesScoutingCountryToken(token, "CA"))).toBe(false);
  expect(matchesScoutingCountryToken("Guinea-Bissau", "GN")).toBe(false);
  expect(getScoutingCountryFilterOptions(["usa", "united states", "mexico"]).map(({ id }) => id)).toEqual(["MX", "US"]);
  expect(getScoutingCountryMatchingTokens(["us", "usa", "united states", "mexico"], "US")).toEqual(["us", "usa", "united states"]);
  expect(getScoutingCountryMatchingTokens(["denmark", "norway", "sweden", "finland"], "SE,NO,DK,SE")).toEqual(["denmark", "norway", "sweden"]);
  expect(normalizeScoutingCountryFilters(["us", "MX", "US", "all"])).toEqual(["MX", "US"]);
});

test("Scouting player countries distinguish birth from citizenship and leave missing data unknown", () => {
  const value = getScoutingDatabaseCountries("N/A", "Jamaica");
  expect(value.source).toBe("Birth country");
  expect(value.countries).toHaveLength(1);
  expect(renderScoutingDatabaseCountries(value, String)).toContain("Birth country: Jamaica");
  expect(getScoutingDatabaseCountries("Europe", "").countries).toEqual([]);
  expect(renderScoutingDatabaseCountries(getScoutingDatabaseCountries("", ""), String)).toContain("Country not recorded");
  expect(getScoutingDatabaseCountries("Unmapped source", "").countries).toEqual([{ label: "Unmapped source", code: "", flag: "" }]);
});
