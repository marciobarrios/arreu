import { type Lang, fold } from "./countries";

export interface City { name: string; cc: string; lon: number; lat: number; ca: string; es: string; keys: string[] }

let loading: Promise<City[]> | null = null;

export function loadCities(): Promise<City[]> {
  loading ??= fetch("/geo/cities.tsv")
    .then((r) => {
      if (!r.ok) throw new Error(`cities: ${r.status}`);
      return r.text();
    })
    .then((text) =>
      text.split("\n").map((line) => {
        const [name, cc, lon, lat, ca = "", es = ""] = line.split("\t");
        return { name, cc, lon: +lon, lat: +lat, ca, es, keys: [name, ca, es].filter(Boolean).map(fold) };
      }),
    )
    .catch((e) => {
      loading = null; // allow another try once back online
      throw e;
    });
  return loading;
}

export const cityName = (c: City, lang: Lang) => (lang === "ca" && c.ca) || (lang === "es" && c.es) || c.name;

/** Cities are stored largest first, so the first hits are the most likely ones. */
export function searchCities(cities: City[], query: string, limit = 6): City[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const exact: City[] = [], starts: City[] = [], inner: City[] = [];
  for (const c of cities) {
    if (c.keys.includes(q)) exact.push(c);
    else if (starts.length < limit && c.keys.some((k) => k.startsWith(q))) starts.push(c);
    else if (inner.length < limit && c.keys.some((k) => k.includes(` ${q}`))) inner.push(c);
  }
  return [...exact, ...starts, ...inner].slice(0, limit);
}
