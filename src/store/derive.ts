import { CONTINENTS, COUNTRIES, type Continent, TOTAL, getCountry, isSovereign } from "../data/countries";
import type { CountryRecord, Data, Place, Trip } from "./types";

export const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export const isBeen = (r?: CountryRecord) => !!r && !r.deleted && r.status !== "wish";

export const liveTrips = (data: Data): Trip[] =>
  Object.values(data.trips)
    .filter((t) => !t.deleted)
    .sort((a, b) => (b.start || "").localeCompare(a.start || "") || b.updatedAt.localeCompare(a.updatedAt));

/** Undated trips count as past. */
export const isPast = (t: Pick<Trip, "start">, now = today()) => !t.start || t.start <= now;

/** First known visit, for the stamp. Null when only the marking date is known. */
export function visitDate(code: string, data: Data): string | null {
  const dates = liveTrips(data).filter((t) => t.start && isPast(t) && t.stops.some((s) => s.cc === code)).map((t) => t.start);
  return dates.length ? dates.sort()[0] : null;
}

export interface Stats {
  been: string[];
  territories: string[];
  wish: string[];
  total: number;
  percent: number;
  byContinent: { id: Continent; been: number; total: number }[];
  trips: number;
  places: number;
  km: number;
  top: string[];
}

export function distanceKm(a: Place, b: Place) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The line a trip draws: from home, if known, through every stop. */
export const tripPath = (t: Trip, home?: Place): Place[] => (home && t.stops.length ? [home, ...t.stops] : t.stops);

export function computeStats(data: Data): Stats {
  const records = Object.values(data.countries).filter((r) => !r.deleted && getCountry(r.code));
  const all = records.filter(isBeen).sort((a, b) => a.since.localeCompare(b.since)).map((r) => r.code);
  const been = all.filter(isSovereign);
  const trips = liveTrips(data).filter((t) => isPast(t));
  const places = new Set(trips.flatMap((t) => t.stops.map((s) => `${s.name}|${s.cc}`)));
  let km = 0;
  for (const t of trips) {
    const path = tripPath(t, data.profile.home);
    for (let i = 1; i < path.length; i++) km += distanceKm(path[i - 1], path[i]);
  }
  return {
    been,
    territories: all.filter((c) => !isSovereign(c)),
    wish: records.filter((r) => r.status === "wish").map((r) => r.code),
    total: TOTAL,
    percent: Math.round((been.length / TOTAL) * 100),
    byContinent: CONTINENTS.filter((c) => c !== "antarctica").map((id) => ({
      id,
      been: been.filter((c) => getCountry(c)!.continent === id).length,
      total: COUNTRIES.filter((c) => c.continent === id && c.kind !== "territory").length,
    })),
    trips: trips.length,
    places: places.size,
    km: Math.round(km),
    top: records.filter((r) => isBeen(r) && r.rating === 5).map((r) => r.code),
  };
}

export const ACHIEVEMENTS = [
  "first", "ten", "quarter", "hundred", "continents", "south", "islands", "micro", "around", "lived", "critic",
] as const;
export type AchievementId = (typeof ACHIEVEMENTS)[number];

const MICRO = ["AD", "MC", "SM", "VA", "LI", "MT"];
const ISLANDS = ["AG", "BB", "BS", "CU", "CV", "CY", "DM", "DO", "FJ", "FM", "GB", "GD", "HT", "ID", "IE", "IS", "JM", "JP", "KI", "KM", "KN", "LC", "LK", "MG", "MH", "MT", "MU", "MV", "NR", "NZ", "PG", "PH", "PW", "SB", "SC", "SG", "ST", "TL", "TO", "TT", "TV", "VC", "VU", "WS", "BH", "BN"];
const EARTH_KM = 40075;

export function achievements(data: Data, s: Stats): { id: AchievementId; value: number; goal: number; done: boolean }[] {
  const goals: Record<AchievementId, [number, number]> = {
    first: [s.been.length, 1],
    ten: [s.been.length, 10],
    quarter: [s.been.length, 49],
    hundred: [s.been.length, 100],
    continents: [s.byContinent.filter((c) => c.been).length, 6],
    south: [s.been.filter((c) => getCountry(c)!.center[1] < 0).length, 5],
    islands: [s.been.filter((c) => ISLANDS.includes(c)).length, 5],
    micro: [s.been.filter((c) => MICRO.includes(c)).length, 3],
    around: [s.km, EARTH_KM],
    lived: [Object.values(data.countries).filter((r) => !r.deleted && r.status === "lived").length, 2],
    critic: [Object.values(data.countries).filter((r) => isBeen(r) && r.rating).length, 10],
  };
  return ACHIEVEMENTS.map((id) => {
    const [value, goal] = goals[id];
    return { id, value: Math.min(value, goal), goal, done: value >= goal };
  });
}
