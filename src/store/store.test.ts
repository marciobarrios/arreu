import { describe, expect, test } from "bun:test";
import { COUNTRIES, TOTAL, countryIndex, searchCountries } from "../data/countries";
import { achievements, computeStats, visitDate } from "./derive";
import { type Backup, detectLang, mergeBackup, parseBackup } from "./transfer";
import type { CountryRecord, Data, Place, Trip } from "./types";

const rec = (code: string, p: Partial<CountryRecord> = {}): CountryRecord => ({ code, status: "visited", since: "2020-01-01T00:00:00.000Z", updatedAt: "2020-01-01T00:00:00.000Z", mustSee: [], highlights: [], notes: "", ...p });
const place = (cc: string, lon: number, lat: number): Place => ({ name: cc, cc, lon, lat });
const trip = (id: string, p: Partial<Trip> = {}): Trip => ({ id, title: "", start: "", end: "", companions: "", notes: "", stops: [], updatedAt: "2020-01-01T00:00:00.000Z", ...p });
const data = (countries: CountryRecord[] = [], trips: Trip[] = []): Data => ({
  countries: Object.fromEntries(countries.map((c) => [c.code, c])), trips: Object.fromEntries(trips.map((t) => [t.id, t])),
  profile: { name: "", seed: "s", updatedAt: "2020-01-01T00:00:00.000Z" },
});

describe("countries", () => {
  test("195 = 193 UN members + Palestine and the Vatican", () => {
    expect(TOTAL).toBe(195);
    expect(COUNTRIES.filter((c) => c.kind === "observer").map((c) => c.code)).toEqual(["PS", "VA"]);
  });
  test("codes are unique and names exist in the three languages", () => {
    expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(COUNTRIES.length);
    expect(COUNTRIES.every((c) => c.names.length === 3 && c.names.every((n) => n && n !== c.code))).toBe(true);
    expect(countryIndex("??")).toBe(0);
  });
  test("search ignores accents and accepts any language, native names and capitals", () => {
    for (const [q, code] of [["japo", "JP"], ["Alemania", "DE"], ["germany", "DE"], ["reykjavik", "IS"], ["日本", "JP"], ["costa d'ivori", "CI"]]) expect(searchCountries(q)[0]?.code).toBe(code);
    expect(searchCountries("  ")).toEqual([]);
  });
});

describe("stats", () => {
  test("territories, wishes and deleted records stay out of the count", () => {
    const s = computeStats(data([rec("ES"), rec("DE", { status: "lived" }), rec("GL"), rec("NZ", { status: "wish" }), rec("FR", { deleted: true })]));
    expect(s.been).toEqual(["ES", "DE"]);
    expect(s.territories).toEqual(["GL"]);
    expect(s.wish).toEqual(["NZ"]);
    expect(s.byContinent.reduce((n, c) => n + c.total, 0)).toBe(195);
  });
  test("distance starts at home and future trips don't count yet", () => {
    const d = data([], [trip("a", { start: "2020-05-01", stops: [place("FR", 2.35, 48.85)] }), trip("b", { start: "2999-01-01", stops: [place("JP", 139, 35)] })]);
    d.profile.home = place("ES", 2.17, 41.39);
    const s = computeStats(d);
    expect(s.trips).toBe(1);
    expect(s.km).toBeGreaterThan(810);
    expect(s.km).toBeLessThan(850);
  });
  test("the stamp shows the first dated visit", () => {
    const stops = [place("JP", 139, 35)];
    expect(visitDate("JP", data([], [trip("a", { start: "2022-03-01", stops }), trip("b", { start: "2019-03-01", stops }), trip("c", { stops })]))).toBe("2019-03-01");
    expect(visitDate("JP", data())).toBeNull();
  });
  test("achievements stop at their goal", () => {
    const d = data(["ES", "FR", "IT"].map((c) => rec(c)));
    expect(achievements(d, computeStats(d)).find((a) => a.id === "first")).toEqual({ id: "first", value: 1, goal: 1, done: true });
  });
});

describe("backup", () => {
  const backup = (p: Partial<Backup>): Backup => ({ app: "arreu", version: 1, exportedAt: "", countries: [], trips: [], photos: [], profile: data().profile, ...p });
  test("the newest copy wins, deletions included", () => {
    const { data: m, changed } = mergeBackup(data([rec("ES", { rating: 5, updatedAt: "2024-01-01T00:00:00.000Z" }), rec("FR")]),
      backup({ countries: [rec("ES", { rating: 1 }), rec("FR", { deleted: true, updatedAt: "2023-01-01T00:00:00.000Z" }), rec("IT")] }));
    expect(m.countries.ES.rating).toBe(5);
    expect(m.countries.FR.deleted).toBe(true);
    expect(changed.countries.map((c) => c.code)).toEqual(["FR", "IT"]);
  });
  test("survives a round trip", () => {
    const b = backup({ countries: [rec("ES", { rating: 4, again: "yes", mustSee: ["Cadaqués"] })], trips: [trip("t", { start: "2024-01-02", stops: [place("ES", 3.2, 42.2)] })] });
    const p = parseBackup(JSON.stringify(b));
    expect(p.countries).toEqual(b.countries);
    expect(p.trips).toEqual(b.trips);
  });
  test("rejects other files and drops invalid entries", () => {
    expect(() => parseBackup("{}")).toThrow();
    expect(() => parseBackup("nope")).toThrow();
    const p = parseBackup(JSON.stringify({ app: "arreu", version: 1, countries: [null, { code: "XX", status: "visited" }, { code: "ES", status: "visited", rating: 99 }], trips: [{ id: "a", start: "x", stops: [{ lon: 999, lat: 0 }] }], photos: [{ id: "p", data: "javascript:alert(1)" }] }));
    expect(p.countries.map((c) => [c.code, c.rating])).toEqual([["ES", undefined]]);
    expect(p.trips[0]).toMatchObject({ start: "", stops: [] });
    expect(p.photos).toEqual([]);
  });
});

test("language detection follows the browser's order", () => {
  expect(detectLang(["fr-FR", "es-ES", "ca"])).toBe("es");
  expect(detectLang(["ca-ES", "es"])).toBe("ca");
  expect(detectLang(["fr"])).toBe("en");
});
