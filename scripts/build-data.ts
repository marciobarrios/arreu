/**
 * Builds the static data the app ships with, from open sources:
 *  - Natural Earth 1:50m via world-atlas (public domain): globe geometry and stamp silhouettes
 *  - mledoze/countries via world-countries (ODbL): ISO codes, capitals, UN membership
 *  - GeoNames cities15000 (CC BY 4.0): city search
 *  - Wikidata (CC0): Catalan and Spanish city names
 *
 * Downloads are cached in scripts/.cache. Run with `bun run data`.
 */
import { $ } from "bun";
import { mkdir } from "node:fs/promises";
import earcut, { flatten } from "earcut";
import { geoArea, geoAzimuthalEqualArea, geoCentroid, geoDistance, geoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import world from "world-atlas/countries-50m.json";
import meta from "world-countries";

const CACHE = `${import.meta.dir}/.cache`;
const OUT = `${import.meta.dir}/..`;
await mkdir(CACHE, { recursive: true });

type Ring = [number, number][];
type Geometry = { type: string; arcs: any[]; id?: string; code: string; properties: { name: string } };

// ---------------------------------------------------------------- geometry

const topology = world as any;
const byNumeric = new Map(meta.map((c) => [Number(c.ccn3), c.cca2]));
const NAME_TO_CODE: Record<string, string> = {
  Kosovo: "XK",
  // Shown as part of the state the UN recognises.
  Somaliland: "SO",
  "N. Cyprus": "CY",
  "Indian Ocean Ter.": "",
  "Siachen Glacier": "",
};

const geometries: Geometry[] = topology.objects.countries.geometries.map((g: any) => ({
  ...g,
  code: g.id ? (byNumeric.get(Number(g.id)) ?? "") : (NAME_TO_CODE[g.properties.name] ?? ""),
}));

/** Polygons Natural Earth files under one state that we track under another code. */
const MOVES: { from: string; to: string; box: [number, number, number, number] }[] = [
  { from: "RU", to: "UA", box: [32, 44, 36.8, 46.3] }, // Crimea, as recognised by the UN
  { from: "FR", to: "GF", box: [-55, 2, -51, 6] },
  { from: "FR", to: "GP", box: [-62, 15.7, -60.9, 16.6] },
  { from: "FR", to: "MQ", box: [-61.4, 14.3, -60.7, 15] },
  { from: "FR", to: "RE", box: [55, -21.5, 56, -20.7] },
  { from: "FR", to: "YT", box: [44.8, -13.1, 45.5, -12.5] },
  { from: "NO", to: "SJ", box: [9, 74, 35, 81] },
  { from: "NL", to: "BQ", box: [-69, 11.9, -62.8, 17.8] },
];

for (const move of MOVES) {
  const source = geometries.find((g) => g.code === move.from)!;
  const [x0, y0, x1, y1] = move.box;
  const moved = source.arcs.filter((arcs) => {
    const poly = feature(topology, { type: "Polygon", arcs } as any) as any;
    return (poly.geometry.coordinates[0] as Ring).every(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
  });
  if (!moved.length) {
    console.warn(`  no polygon to move from ${move.from} to ${move.to}`);
    continue;
  }
  source.arcs = source.arcs.filter((a) => !moved.includes(a));
  const target = geometries.find((g) => g.code === move.to);
  if (target) {
    if (target.type === "Polygon") {
      target.type = "MultiPolygon";
      target.arcs = [target.arcs];
    }
    target.arcs.push(...moved);
  } else {
    geometries.push({ type: "MultiPolygon", arcs: moved, code: move.to, properties: { name: move.to } });
  }
}

/** code -> list of polygons (each a list of rings) */
const polygons = new Map<string, Ring[][]>();
for (const g of geometries) {
  const geo = (feature(topology, g as any) as any).geometry;
  const list: Ring[][] = geo.type === "Polygon" ? [geo.coordinates] : geo.coordinates;
  polygons.set(g.code, [...(polygons.get(g.code) ?? []), ...list]);
}

// ---------------------------------------------------------------- countries

const SKIP = new Set(["BV", "HM", "UM", "CC", "CX", "TK", "TF", "GS", "IO"]);
const CONTINENT = (c: (typeof meta)[number]) => {
  if (c.cca2 === "AQ") return "antarctica";
  if (c.region === "Americas") return c.subregion === "South America" ? "south-america" : "north-america";
  return c.region.toLowerCase();
};
const OBSERVERS = new Set(["VA", "PS"]);

const display = Object.fromEntries(
  ["ca", "es", "en"].map((l) => [l, new Intl.DisplayNames(l, { type: "region" })]),
);
const NAME_FIX: Record<string, [string, string, string]> = {
  CD: ["República Democràtica del Congo", "República Democrática del Congo", "Democratic Republic of the Congo"],
  CG: ["República del Congo", "República del Congo", "Republic of the Congo"],
  HK: ["Hong Kong", "Hong Kong", "Hong Kong"],
  MO: ["Macau", "Macao", "Macao"],
  PS: ["Palestina", "Palestina", "Palestine"],
  MM: ["Myanmar", "Myanmar", "Myanmar"],
  VA: ["Ciutat del Vaticà", "Ciudad del Vaticano", "Vatican City"],
  BQ: ["Bonaire, Sint Eustatius i Saba", "Bonaire, San Eustaquio y Saba", "Bonaire, Sint Eustatius and Saba"],
  FK: ["Illes Malvines", "Islas Malvinas", "Falkland Islands"],
  CI: ["Costa d’Ivori", "Costa de Marfil", "Côte d’Ivoire"],
  TR: ["Turquia", "Turquía", "Türkiye"],
};

const round = (n: number, d = 2) => Number(n.toFixed(d));

const countries = meta
  .filter((c) => !SKIP.has(c.cca2))
  .map((c) => {
    const polys = polygons.get(c.cca2) ?? [];
    const sized = polys
      .map((rings) => ({ rings, area: geoArea({ type: "Polygon", coordinates: rings }) }))
      .sort((a, b) => b.area - a.area);
    const total = sized.reduce((s, p) => s + p.area, 0);
    let center: [number, number] = [c.latlng[1], c.latlng[0]];
    let radius = 0.4;
    if (sized[0]) {
      center = geoCentroid({ type: "Polygon", coordinates: sized[0].rings });
      radius = Math.max(...sized[0].rings[0].map((p) => (geoDistance(p, center) * 180) / Math.PI));
    }
    const spoken = c.name.native as Record<string, { common: string }> | undefined;
    // Peru, Bolivia and Paraguay list a language other than Spanish first.
    const native = (spoken?.spa ?? Object.values(spoken ?? {})[0])?.common ?? c.name.common;
    const names = NAME_FIX[c.cca2] ?? (["ca", "es", "en"].map((l) => display[l].of(c.cca2)!) as [string, string, string]);
    return {
      code: c.cca2,
      kind: OBSERVERS.has(c.cca2) ? "observer" : c.unMember ? "member" : "territory",
      continent: CONTINENT(c),
      names,
      native,
      capital: [] as string[], // filled from the city data below
      area: Math.max(0, Math.round(c.area)),
      center: [round(center[0]), round(center[1])],
      radius: round(radius, 1),
      // Too small to hit on the globe: gets a ring marker.
      tiny: total < 1.6e-4,
    };
  })
  .sort((a, b) => a.code.localeCompare(b.code));

const count = (k: string) => countries.filter((c) => c.kind === k).length;
if (count("member") !== 193 || count("observer") !== 2) throw new Error(`Expected 193 + 2, got ${count("member")} + ${count("observer")}`);
if (countries.length > 255) throw new Error("Country index must fit in one byte");
const indexOf = new Map(countries.map((c, i) => [c.code, i + 1])); // 0 = none


// ---------------------------------------------------------------- mesh

const MAX_EDGE = 4;
const verts: number[] = [];
const vertCountry: number[] = [];
const indices: number[] = [];

const edgeLength = (a: number[], b: number[]) => {
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  return Math.hypot((a[0] - b[0]) * Math.cos(lat), a[1] - b[1]);
};

/** Some islands (Wrangel, Fiji) cross the 180° meridian and jump from 179 to -179. Triangulating needs them in one piece. */
const crosses = (ring: Ring) => ring.some((p, i) => i > 0 && Math.abs(p[0] - ring[i - 1][0]) > 180);

function addPolygon(rings: Ring[], country: number) {
  if (rings.some(crosses)) rings = rings.map((r) => r.map(([x, y]) => [x < 0 ? x + 360 : x, y]));
  const flat = flatten(rings);
  const tris = earcut(flat.vertices, flat.holes, 2);
  const cache = new Map<string, number>();
  const vertex = (p: number[]) => {
    const key = `${p[0]},${p[1]}`;
    let i = cache.get(key);
    if (i === undefined) {
      i = verts.length / 2;
      verts.push(p[0] > 180 ? p[0] - 360 : p[0], p[1]);
      vertCountry.push(country);
      cache.set(key, i);
    }
    return i;
  };
  // Split the longest edge until every edge is short enough to follow the sphere.
  const stack: number[][][] = [];
  for (let i = 0; i < tris.length; i += 3) {
    stack.push([0, 1, 2].map((k) => [flat.vertices[tris[i + k] * 2], flat.vertices[tris[i + k] * 2 + 1]]));
  }
  while (stack.length) {
    const [a, b, c] = stack.pop()!;
    const ab = edgeLength(a, b), bc = edgeLength(b, c), ca = edgeLength(c, a);
    const longest = Math.max(ab, bc, ca);
    if (longest <= MAX_EDGE) {
      indices.push(vertex(a), vertex(b), vertex(c));
      continue;
    }
    const mid = (p: number[], q: number[]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (longest === ab) stack.push([a, mid(a, b), c], [mid(a, b), b, c]);
    else if (longest === bc) stack.push([b, mid(b, c), a], [mid(b, c), c, a]);
    else stack.push([c, mid(c, a), b], [mid(c, a), a, b]);
  }
}

for (const [code, polys] of polygons) for (const rings of polys) addPolygon(rings, indexOf.get(code) ?? 0);

const segs: number[] = [];
const segCountry: number[] = [];
const collection = { type: "GeometryCollection", geometries } as any;
const seam = (a: number[], b: number[]) =>
  (Math.abs(a[0]) > 179.98 && Math.abs(b[0]) > 179.98) || (a[1] < -89.9 && b[1] < -89.9);
const pairs = new Map<string, any[]>();
for (const g of geometries) pairs.set(g.code, [...(pairs.get(g.code) ?? []), g]);

function addLines(filter: (a: any, b: any) => boolean, ids: [number, number]) {
  const lines = mesh(topology, collection, filter);
  for (const line of lines.coordinates) {
    for (let i = 1; i < line.length; i++) {
      if (seam(line[i - 1], line[i])) continue;
      segs.push(line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]);
      segCountry.push(...ids);
    }
  }
}
// One pass per coast owner and per neighbouring pair, so the shader can restyle a single country's outline.
for (const code of pairs.keys()) addLines((a, b) => a === b && a.code === code, [indexOf.get(code) ?? 0, 0]);
const seen = new Set<string>();
mesh(topology, collection, (a: any, b: any) => {
  if (a.code !== b.code) seen.add([a.code, b.code].sort().join("|"));
  return false;
});
for (const key of seen) {
  const [x, y] = key.split("|");
  addLines((a, b) => a.code !== b.code && [a.code, b.code].sort().join("|") === key, [indexOf.get(x) ?? 0, indexOf.get(y) ?? 0]);
}

const lon = (v: number) => Math.round((v / 180) * 32767);
const lat = (v: number) => Math.round((v / 90) * 32767);
const nV = vertCountry.length, nI = indices.length, nS = segCountry.length / 2;
const buf = new ArrayBuffer(12 + nI * 4 + nV * 4 + nS * 8 + nV + nS * 2);
new Uint32Array(buf, 0, 3).set([nV, nI, nS]);
let o = 12;
new Uint32Array(buf, o, nI).set(indices); o += nI * 4;
new Int16Array(buf, o, nV * 2).set(verts.map((v, i) => (i % 2 ? lat(v) : lon(v)))); o += nV * 4;
new Int16Array(buf, o, nS * 4).set(segs.map((v, i) => (i % 2 ? lat(v) : lon(v)))); o += nS * 8;
new Uint8Array(buf, o, nV).set(vertCountry); o += nV;
new Uint8Array(buf, o, nS * 2).set(segCountry);
// Static hosts rarely compress binary files, so it ships gzipped and the app inflates it.
await Bun.write(`${OUT}/public/geo/world.geo`, Bun.gzipSync(new Uint8Array(buf), { level: 9 }));

// ---------------------------------------------------------------- silhouettes

function simplify(ring: number[][], tol: number): number[][] {
  if (ring.length < 5) return ring;
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  const far = ring.reduce((best, p, i) => (Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1]) > best[1] ? [i, Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1])] : best), [0, 0])[0];
  keep[far] = 1;
  const stack = [[0, far], [far, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let max = 0, at = 0;
    const [ax, ay] = ring[a], [bx, by] = ring[b];
    const len = Math.hypot(bx - ax, by - ay) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((ring[i][0] - ax) * (by - ay) - (ring[i][1] - ay) * (bx - ax)) / len;
      if (d > max) { max = d; at = i; }
    }
    if (max > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return ring.filter((_, i) => keep[i]);
}

const shapes: Record<string, string> = {};
for (const c of countries) {
  const polys = polygons.get(c.code);
  if (!polys) continue;
  const areas = polys.map((r) => geoArea({ type: "Polygon", coordinates: r }));
  const max = Math.max(...areas);
  const reach = Math.max(c.radius * 1.8, 3);
  const used = polys.filter((r, i) => areas[i] > max * 0.012 && (geoDistance(geoCentroid({ type: "Polygon", coordinates: r }), c.center as any) * 180) / Math.PI < reach);
  const geo = { type: "MultiPolygon", coordinates: used } as any;
  const projection = geoAzimuthalEqualArea().rotate([-c.center[0], -c.center[1]]).fitExtent([[0, 0], [1000, 1000]], geo);
  const d = geoPath(projection)(geo) ?? "";
  shapes[c.code] = d.split("M").filter(Boolean).map((part) => {
    const ring = simplify(part.replace("Z", "").split("L").map((p) => p.split(",").map(Number)), 6);
    return ring.length < 4 ? "" : `M${ring.slice(0, -1).map((p) => p.map(Math.round).join(" ")).join("L")}Z`;
  }).join("");
}
await Bun.write(`${OUT}/src/data/shapes.json`, JSON.stringify(shapes));

// ---------------------------------------------------------------- cities

if (!(await Bun.file(`${CACHE}/cities15000.txt`).exists())) {
  await $`curl -sL -o ${CACHE}/cities.zip https://download.geonames.org/export/dump/cities15000.zip && unzip -oq ${CACHE}/cities.zip -d ${CACHE}`;
}
const rows = (await Bun.file(`${CACHE}/cities15000.txt`).text())
  .split("\n").filter(Boolean).map((l) => l.split("\t"))
  .filter((r) => r[7] !== "PPLX" && indexOf.has(r[8]))
  .sort((a, b) => Number(b[14]) - Number(a[14]));

const namesFile = `${CACHE}/city-names.csv`;
if (!(await Bun.file(namesFile).exists())) {
  const ids = rows.slice(0, 8000).map((r) => r[0]);
  let csv = "gn,ca,es\n";
  for (let i = 0; i < ids.length; i += 1000) {
    const query = `SELECT ?gn ?ca ?es WHERE { VALUES ?gn { ${ids.slice(i, i + 1000).map((x) => `"${x}"`).join(" ")} } ?c wdt:P1566 ?gn. OPTIONAL{?c rdfs:label ?ca FILTER(lang(?ca)="ca")} OPTIONAL{?c rdfs:label ?es FILTER(lang(?es)="es")} }`;
    const res = await fetch("https://query.wikidata.org/sparql", {
      method: "POST",
      headers: { Accept: "text/csv", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "city-names-build/1.0" },
      body: new URLSearchParams({ query }),
    });
    if (!res.ok) throw new Error(`Wikidata answered ${res.status}`);
    csv += (await res.text()).replaceAll("\r", "").split("\n").slice(1).join("\n");
  }
  await Bun.write(namesFile, csv);
}
const localNames = new Map<string, [string, string]>();
for (const line of (await Bun.file(namesFile).text()).split("\n").slice(1)) {
  const cells = [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] ?? m[2] ?? "").replaceAll('""', '"'));
  if (cells[0] && !localNames.has(cells[0])) localNames.set(cells[0], [cells[1] ?? "", cells[2] ?? ""]);
}
localNames.set("3176959", ["Florència", "Florencia"]); // missing from the Wikidata match
for (const c of countries) {
  const english = meta.find((m) => m.cca2 === c.code)!.capital?.[0];
  if (!english) continue;
  const city = rows.find((r) => r[8] === c.code && r[7] === "PPLC") ?? rows.find((r) => r[8] === c.code && r[1] === english);
  const [ca, es] = (city && localNames.get(city[0])) ?? ["", ""];
  c.capital = [ca || english, es || english, english];
}
await Bun.write(`${OUT}/src/data/countries.json`, `[\n${countries.map((c) => JSON.stringify(c)).join(",\n")}\n]\n`);

const seenCity = new Set<string>();
const lines: string[] = [];
for (const r of rows) {
  const key = `${r[1]}|${r[8]}`;
  if (seenCity.has(key)) continue;
  seenCity.add(key);
  const name = r[1] === "New York City" ? "New York" : r[1];
  const [ca, es] = localNames.get(r[0]) ?? ["", ""];
  lines.push([name, r[8], round(Number(r[5])), round(Number(r[4])), ca === name ? "" : ca, es === name ? "" : es].join("\t").trimEnd());
}
await Bun.write(`${OUT}/public/geo/cities.tsv`, lines.join("\n"));

console.log(`${countries.length} countries, ${nV} vertices, ${nI / 3} triangles, ${nS} segments, ${lines.length} cities`);
console.log("names to review:", countries.filter((c) => c.names.some((n) => /[()\-–]/.test(n) || n === c.code)).map((c) => `${c.code} ${c.names.join(" / ")}`).join("; "));
console.log("tiny:", countries.filter((c) => c.tiny).length, "no shape:", countries.filter((c) => !shapes[c.code]).map((c) => c.code).join(" "));
