import { LANGS, getCountry } from "../data/countries";
import type { CountryRecord, Data, Photo, Place, Profile, Synced, Trip } from "./types";

export interface Backup {
  app: "arreu";
  version: 1;
  exportedAt: string;
  countries: CountryRecord[];
  trips: Trip[];
  profile: Profile;
  photos: (Omit<Photo, "blob"> & { data: string })[];
}

const str = (v: unknown, max = 5000) => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x, 300)).filter(Boolean).slice(0, 200) : []);
const iso = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : new Date(0).toISOString());
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

function place(v: any): Place | null {
  if (!v || !Number.isFinite(v.lon) || !Number.isFinite(v.lat) || Math.abs(v.lon) > 180 || Math.abs(v.lat) > 90) return null;
  return { name: str(v.name, 200), cc: getCountry(v.cc) ? v.cc : "", lon: v.lon, lat: v.lat };
}

// These read data we may not have written (a file, the server): they keep what is valid and drop the rest.

export function parseCountry(r: any): CountryRecord | null {
  if (!r || !getCountry(r.code) || !["visited", "lived", "wish"].includes(r.status)) return null;
  return {
    code: r.code, status: r.status, since: iso(r.since), updatedAt: iso(r.updatedAt),
    ...(r.deleted === true && { deleted: true }),
    ...(Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5 && { rating: r.rating }),
    ...(["yes", "maybe", "no"].includes(r.again) && { again: r.again }),
    mustSee: list(r.mustSee), highlights: list(r.highlights), notes: str(r.notes, 20000),
    ...(typeof r.photo === "string" && r.photo && { photo: str(r.photo, 100) }),
  };
}

export function parseTrip(t: any): Trip | null {
  if (!t || typeof t.id !== "string" || !t.id) return null;
  return {
    id: str(t.id, 100), title: str(t.title, 200), start: day(t.start), end: day(t.end),
    companions: str(t.companions, 300), notes: str(t.notes, 20000), updatedAt: iso(t.updatedAt),
    ...(t.deleted === true && { deleted: true }),
    stops: (Array.isArray(t.stops) ? t.stops : []).map(place).filter(Boolean).slice(0, 300) as Place[],
  };
}

export function parseProfile(raw: any): Profile {
  const p = raw ?? {}, home = place(p.home);
  return { name: str(p.name, 80), seed: str(p.seed, 60), updatedAt: iso(p.updatedAt), ...(home && { home }) };
}

export function parseBackup(text: string): Backup {
  const raw = JSON.parse(text);
  if (raw?.app !== "arreu" || raw.version !== 1) throw new Error("not-arreu");
  const all = <T,>(v: unknown, parse: (x: any) => T | null) => (Array.isArray(v) ? v : []).map(parse).filter((x): x is T & {} => x !== null);
  return {
    app: "arreu", version: 1, exportedAt: iso(raw.exportedAt),
    countries: all(raw.countries, parseCountry), trips: all(raw.trips, parseTrip), profile: parseProfile(raw.profile),
    photos: all(raw.photos, (x) =>
      x && typeof x.id === "string" && typeof x.data === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(x.data)
        ? { id: str(x.id, 100), updatedAt: iso(x.updatedAt), data: x.data as string } : null),
  };
}

/** Last write wins. Ties keep the local copy. */
export function mergeRecords<T extends Synced>(local: Record<string, T>, incoming: T[], key: (t: T) => string): { merged: Record<string, T>; changed: T[] } {
  const merged = { ...local };
  const changed: T[] = [];
  for (const item of incoming) {
    const mine = merged[key(item)];
    if (!mine || item.updatedAt > mine.updatedAt) {
      merged[key(item)] = item;
      changed.push(item);
    }
  }
  return { merged, changed };
}

export function mergeBackup(data: Data, b: Backup) {
  const countries = mergeRecords(data.countries, b.countries, (r) => r.code);
  const trips = mergeRecords(data.trips, b.trips, (t) => t.id);
  const newer = b.profile.seed && b.profile.updatedAt > data.profile.updatedAt;
  return {
    data: { countries: countries.merged, trips: trips.merged, profile: newer ? b.profile : data.profile } satisfies Data,
    changed: { countries: countries.changed, trips: trips.changed, profile: newer ? b.profile : null },
  };
}

export const detectLang = (langs: readonly string[]) =>
  LANGS.find((l) => l === langs.filter(Boolean).map((x) => x.slice(0, 2).toLowerCase()).find((x) => (LANGS as string[]).includes(x))) ?? "en";
