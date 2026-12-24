import raw from "./countries.json";

export type Continent = "africa" | "asia" | "europe" | "north-america" | "south-america" | "oceania" | "antarctica";
export type Lang = "ca" | "es" | "en";

export interface Country {
  code: string;
  /** UN members and observers make up the 195; territories are counted apart. */
  kind: "member" | "observer" | "territory";
  continent: Continent;
  names: [ca: string, es: string, en: string];
  native: string;
  /** Same order as `names`. Empty for places without a capital. */
  capital: string[];
  area: number;
  center: [lon: number, lat: number];
  /** Angular radius of the main landmass, in degrees. */
  radius: number;
  tiny: boolean;
}

export const COUNTRIES = raw as unknown as Country[];
export const LANGS: Lang[] = ["ca", "es", "en"];
export const CONTINENTS: Continent[] = ["europe", "asia", "africa", "north-america", "south-america", "oceania", "antarctica"];
export const TOTAL = COUNTRIES.filter((c) => c.kind !== "territory").length;

const byCode = new Map(COUNTRIES.map((c, i) => [c.code, { country: c, index: i + 1 }]));

export const getCountry = (code: string) => byCode.get(code)?.country;
/** Index used by the globe geometry. 0 means "no country". */
export const countryIndex = (code: string) => byCode.get(code)?.index ?? 0;
export const countryAt = (index: number) => COUNTRIES[index - 1];
export const isSovereign = (code: string) => {
  const c = getCountry(code);
  return !!c && c.kind !== "territory";
};
export const countryName = (c: Country, lang: Lang) => c.names[LANGS.indexOf(lang)];
export const capitalName = (c: Country, lang: Lang) => c.capital[LANGS.indexOf(lang)] ?? "";
export const flag = (code: string) => String.fromCodePoint(...[...code].map((ch) => 0x1f1a5 + ch.charCodeAt(0)));

export const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[’'`.-]/g, " ").trim();

const haystack = COUNTRIES.map((c) => ({ c, keys: [...c.names, c.native, ...c.capital].map(fold) }));

/** Matches any of the three languages, the native name or the capital. Best match first. */
export function searchCountries(query: string, limit = 8): Country[] {
  const q = fold(query);
  if (!q) return [];
  const scored: { c: Country; score: number }[] = [];
  for (const { c, keys } of haystack) {
    let best = Infinity;
    keys.forEach((k, i) => {
      const capital = i >= 4 ? 3 : 0;
      if (k === q) best = Math.min(best, 0 + capital);
      else if (k.startsWith(q)) best = Math.min(best, 1 + capital);
      else if (k.includes(` ${q}`)) best = Math.min(best, 2 + capital);
    });
    if (c.kind === "territory") best += 0.5;
    if (best < Infinity) scored.push({ c, score: best });
  }
  return scored.sort((a, b) => a.score - b.score || b.c.area - a.c.area).slice(0, limit).map((s) => s.c);
}
