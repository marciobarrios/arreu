import { type Lang, countryName, flag, fold, getCountry } from "../data/countries";
import { rng } from "../globe/math";
import { drawRosette, rosetteFor } from "../globe/rosette";
import { DICTS, formatDate, formatKm } from "../i18n";
import { type Stats, computeStats, isBeen, visitDate } from "../store/derive";
import type { Data } from "../store/types";
import { DISPLAY, MONO, SANS, fit, stampCanvas, stampDate } from "./stamp";

type Ctx = CanvasRenderingContext2D;
/** Page size in drawing units; the proportions of a real passport. */
export const PAGE_W = 600;
export const PAGE_H = 852;
export const PER_PAGE = 6;

export interface PassportData {
  seed: string; name: string; number: string; home: string; issued: string;
  stamps: { code: string; date: string; dated: boolean }[];
  stats: Stats; lang: Lang; uv: boolean;
}

export function passportData(data: Data, lang: Lang, uv: boolean): PassportData {
  const stats = computeStats(data);
  const r = rng(data.profile.seed);
  const stamps = Object.values(data.countries)
    .filter((c) => isBeen(c) && getCountry(c.code))
    .map((c) => ({ code: c.code, visit: visitDate(c.code, data), since: c.since }))
    // Dated visits first, in travel order; then the rest as they were marked.
    .sort((a, b) => (a.visit && b.visit ? a.visit.localeCompare(b.visit) : a.visit ? -1 : b.visit ? 1 : a.since.localeCompare(b.since)))
    .map(({ code, visit }) => ({ code, dated: !!visit, date: stampDate(visit) }));
  return {
    seed: data.profile.seed, name: data.profile.name.trim(), number: `AR${String(Math.floor(r() * 1e6)).padStart(6, "0")}`,
    home: data.profile.home?.name ?? "", issued: stamps.length ? Object.values(data.countries).map((c) => c.since).sort()[0].slice(0, 10) : "",
    stamps, stats, lang, uv,
  };
}

export function mrz(d: Pick<PassportData, "name" | "number" | "stats">): [string, string] {
  const words = fold(d.name || "Arreu").toUpperCase().replace(/[^A-Z ]/g, "").split(/\s+/).filter(Boolean);
  const [given = "ARREU", ...family] = words;
  const l1 = `P<ARR${family.length ? `${family.join("<")}<<${given}` : given}`;
  const digits = [...d.number].reduce((s, c, i) => s + (/\d/.test(c) ? +c : c.charCodeAt(0) - 55) * [7, 3, 1][i % 3], 0) % 10;
  const l2 = `${d.number}<${digits}ARR${String(d.stats.been.length).padStart(3, "0")}<${String(d.stats.total)}<${String(d.stats.percent).padStart(3, "0")}PCT`;
  return [l1.slice(0, 36).padEnd(36, "<"), l2.slice(0, 36).padEnd(36, "<")];
}

const INK = "#123c4a";
const tones = (uv: boolean) =>
  uv
    ? { ink: "#c9ccff", soft: "rgba(201,204,255,.72)", stops: ["#140f42", "#1c1258", "#0e1b4f"], a: "rgba(96,255,214,.26)", b: "rgba(190,120,255,.3)" }
    : { ink: INK, soft: "rgba(18,60,74,.72)", stops: ["#d6ebe5", "#e8e0f3", "#dbe8f6"], a: "rgba(18,96,104,.2)", b: "rgba(91,74,158,.2)" };

const surfaces = new Map<string, HTMLCanvasElement>();

/** Security paper: tinted gradient, crossing wave bands and the traveller's rosette. */
export function paper(w: number, h: number, seed: string, countries: number, uv: boolean, side = 0, rosetteAt: [number, number, number] | null = [0.5, 0.45, 0.42]) {
  const key = [w, h, seed, countries, uv, side, rosetteAt].join();
  const hit = surfaces.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const x = c.getContext("2d")!, t = tones(uv), u = w / PAGE_W;
  const g = x.createLinearGradient(0, 0, w, h);
  t.stops.forEach((s, i) => g.addColorStop(i / 2, s));
  x.fillStyle = g;
  x.fillRect(0, 0, w, h);
  x.lineWidth = 0.8 * u;
  for (const [ink, tilt, off] of [[t.a, 0.16, 0], [t.b, -0.13, 7]] as const) {
    x.strokeStyle = ink;
    for (let k = -h * 0.25; k < h * 1.25; k += 13 * u) {
      x.beginPath();
      for (let i = 0; i < w + 8 * u; i += 8 * u) // one step past the edge
        x.lineTo(i, k + off * u + i * tilt * (side ? -1 : 1) + Math.sin(i / (46 * u) + k / (90 * u)) * 11 * u + Math.sin(i / (150 * u) - k / (60 * u)) * 9 * u);
      x.stroke();
    }
  }
  if (rosetteAt) {
    const [rx, ry, rr] = rosetteAt, p = rosetteFor(seed, countries);
    for (let k = 0; k < 4; k++) drawRosette(x, rx * w, ry * h, rr * w * (0.16 + k * 0.21), rr * w * (0.44 + k * 0.21), { ...p, inner: p.inner - k * 3 }, [t.a, t.b], 0.9 * u, k);
  }
  if (surfaces.size > 24) surfaces.clear();
  surfaces.set(key, c);
  c.addEventListener("contextlost", () => surfaces.delete(key));
  return c;
}

const start = (x: Ctx, d: PassportData, side: number, rosette?: [number, number, number] | null) => {
  x.drawImage(paper(x.canvas.width, x.canvas.height, d.seed, d.stats.been.length, d.uv, side, rosette), 0, 0);
  x.save();
  x.scale(x.canvas.width / PAGE_W, x.canvas.width / PAGE_W);
};

export function foil(x: Ctx, w: number, h: number, shift = 0) {
  const g = x.createLinearGradient(-w * 0.2 + shift * w, 0, w * 0.9 + shift * w, h);
  ["#e9d6a4", "#a9e6d9", "#b9c6ff", "#f3b9dc", "#f5dfa0", "#a7e9e2", "#c7bcff"].forEach((c, i) => g.addColorStop(i / 6, c));
  return g;
}

export function drawCover(x: Ctx, d: PassportData) {
  const t = DICTS[d.lang].doc;
  x.save();
  x.scale(x.canvas.width / PAGE_W, x.canvas.width / PAGE_W);
  const g = x.createLinearGradient(0, 0, PAGE_W, PAGE_H);
  g.addColorStop(0, "#17485a");
  g.addColorStop(1, "#0b2a37");
  x.fillStyle = g;
  x.fillRect(0, 0, PAGE_W, PAGE_H);
  // Leather grain
  const r = rng("grain");
  for (let i = 0; i < 5200; i++) {
    x.fillStyle = r() > 0.5 ? "rgba(255,255,255,.028)" : "rgba(0,0,0,.06)";
    x.fillRect(r() * PAGE_W, r() * PAGE_H, 1 + r() * 3, 1 + r() * 2);
  }
  const ink = foil(x, PAGE_W, PAGE_H);
  x.fillStyle = x.strokeStyle = ink;
  x.textAlign = "center";
  x.font = `600 84px ${DISPLAY}`;
  x.fillText("Arreu", PAGE_W / 2, 158);
  const p = rosetteFor(d.seed, d.stats.been.length);
  x.save();
  for (let k = 0; k < 4; k++) drawRosette(x, PAGE_W / 2, 420, 26 + k * 34, 74 + k * 34, { ...p, inner: p.inner - k * 3 }, [ink], 1.1, k);
  x.restore();
  x.lineWidth = 2.4;
  x.beginPath(); x.arc(PAGE_W / 2, 420, 183, 0, 7); x.stroke();
  x.font = `500 40px ${DISPLAY}`;
  x.fillText(t.passport, PAGE_W / 2, 706);
  // Biometric passport mark
  x.lineWidth = 4;
  x.strokeRect(PAGE_W / 2 - 30, 742, 60, 36);
  x.beginPath(); x.moveTo(PAGE_W / 2 - 30, 760); x.lineTo(PAGE_W / 2 - 11, 760); x.moveTo(PAGE_W / 2 + 11, 760); x.lineTo(PAGE_W / 2 + 30, 760); x.stroke();
  x.beginPath(); x.arc(PAGE_W / 2, 760, 11, 0, 7); x.stroke();
  x.restore();
}

export function drawBack(x: Ctx) {
  const { width: w, height: h } = x.canvas;
  const g = x.createLinearGradient(w, 0, 0, h);
  g.addColorStop(0, "#17485a");
  g.addColorStop(1, "#0b2a37");
  x.fillStyle = g;
  x.fillRect(0, 0, w, h);
}

function field(x: Ctx, label: string, value: string, px: number, py: number, max: number, size = 30, soft = "", ink = "") {
  x.textAlign = "left";
  x.textBaseline = "alphabetic";
  x.fillStyle = soft;
  x.font = `500 15px ${SANS}`;
  x.fillText(label, px, py);
  x.fillStyle = ink;
  fit(x, value, max, size, (s) => `600 ${s}px ${DISPLAY}`, 12);
  x.fillText(value, px, py + size + 4);
}

/** The data page: who, how many, and the machine readable zone. */
export function drawIdPage(x: Ctx, d: PassportData) {
  const t = DICTS[d.lang].doc, c = tones(d.uv), s = d.stats;
  start(x, d, 1, [0.76, 0.33, 0.44]);
  x.fillStyle = c.ink;
  x.textAlign = "left";
  x.textBaseline = "alphabetic";
  x.font = `600 34px ${DISPLAY}`;
  x.fillText(t.passport, 44, 74);
  x.font = `22px ${MONO}`;
  x.textAlign = "right";
  x.fillText(d.number, PAGE_W - 44, 72);

  x.textAlign = "left";
  const big = String(s.been.length);
  x.font = `600 250px ${DISPLAY}`;
  x.fillText(big, 34, 322);
  const w = Math.min(x.measureText(big).width, 400);
  x.font = `600 34px ${DISPLAY}`;
  x.fillText(`/ ${s.total}`, 46 + w, 322);
  x.fillStyle = c.soft;
  x.font = `500 19px ${SANS}`;
  x.fillText(t.countries, 46, 358);

  field(x, t.surname, d.name || "–", 44, 430, 510, 42, c.soft, c.ink);
  field(x, t.world, `${s.percent}%`, 44, 528, 150, 30, c.soft, c.ink);
  field(x, t.continents, `${s.byContinent.filter((k) => k.been).length} / 6`, 222, 528, 150, 30, c.soft, c.ink);
  field(x, t.trips, String(s.trips), 400, 528, 150, 30, c.soft, c.ink);
  field(x, t.distance, s.km ? formatKm(s.km, d.lang) : "–", 44, 612, 160, 30, c.soft, c.ink);
  field(x, t.issued, d.issued ? formatDate(d.issued, d.lang) : "–", 222, 612, 330, 30, c.soft, c.ink);

  x.strokeStyle = c.soft;
  x.lineWidth = 1;
  x.beginPath(); x.moveTo(44, 726); x.lineTo(PAGE_W - 44, 726); x.stroke();
  x.fillStyle = c.ink;
  const [a, b] = mrz(d);
  fit(x, a, PAGE_W - 88, 34, (z) => `${z}px ${MONO}`);
  x.fillText(a, 44, 768);
  x.fillText(b, 44, 804);
  x.restore();
}

/** Where each stamp of a page goes. Loose, but never off the paper. */
export function stampSlots(seed: string, page: number, per = PER_PAGE) {
  const r = rng(`${seed}-page-${page}`);
  const cols = 2, rows = Math.ceil(per / cols);
  return Array.from({ length: per }, (_, i) => ({
    x: PAGE_W * (0.27 + (i % cols) * 0.46) + (r() - 0.5) * 34,
    y: 156 + Math.floor(i / cols) * ((PAGE_H - 290) / (rows - 1)) + (r() - 0.5) * 40,
    rot: (r() - 0.5) * 0.62,
    size: 246 + r() * 30,
  }));
}

export function drawStampPage(x: Ctx, d: PassportData, page: number) {
  const c = tones(d.uv), t = DICTS[d.lang].doc;
  start(x, d, page % 2, [0.5, 0.5, 0.5]);
  const items = d.stamps.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  if (!items.length) {
    x.fillStyle = c.soft;
    x.textAlign = "center";
    x.font = `500 22px ${DISPLAY}`;
    x.fillText(t.blank, PAGE_W / 2, PAGE_H / 2);
  }
  const slots = stampSlots(d.seed, page), scale = x.canvas.width / PAGE_W;
  x.globalCompositeOperation = d.uv ? "screen" : "multiply";
  items.forEach((s, i) => {
    const p = slots[i];
    x.save();
    x.translate(p.x, p.y);
    x.rotate(p.rot);
    x.drawImage(stampCanvas({ country: getCountry(s.code)!, date: s.date, lang: d.lang, seed: d.seed }, Math.ceil(p.size * scale), d.uv), -p.size / 2, -p.size / 2, p.size, p.size);
    x.restore();
  });
  x.globalCompositeOperation = "source-over";
  x.fillStyle = c.soft;
  x.font = `17px ${MONO}`;
  x.textAlign = page % 2 ? "left" : "right"; // odd pages are on the left
  x.fillText(String(page + 2), page % 2 ? 34 : PAGE_W - 34, PAGE_H - 28);
  x.restore();
}

export type PageKind = { kind: "cover" } | { kind: "id" } | { kind: "stamps"; page: number } | { kind: "back" };

/** Cover, data page, stamp pages (at least two) and back. Always an even number, so leaves close properly. */
export function pageList(d: PassportData): PageKind[] {
  let stamps = Math.max(2, Math.ceil(d.stamps.length / PER_PAGE));
  if ((stamps + 3) % 2) stamps++;
  return [{ kind: "cover" }, { kind: "id" }, ...Array.from({ length: stamps }, (_, page) => ({ kind: "stamps" as const, page })), { kind: "back" }];
}

export function drawPage(x: Ctx, d: PassportData, p: PageKind) {
  if (p.kind === "cover") drawCover(x, d);
  else if (p.kind === "id") drawIdPage(x, d);
  else if (p.kind === "stamps") drawStampPage(x, d, p.page);
  else drawBack(x);
}

/** What a screen reader gets instead of the drawing. */
export function describePage(d: PassportData, p: PageKind) {
  const t = DICTS[d.lang];
  if (p.kind === "id") return [d.name, t.countOf(d.stats.been.length, d.stats.total), t.percent(d.stats.percent)].filter(Boolean).join(", ");
  if (p.kind !== "stamps") return t.doc.passport;
  const items = d.stamps.slice(p.page * PER_PAGE, (p.page + 1) * PER_PAGE);
  return items.length ? items.map((s) => `${flag(s.code)} ${countryName(getCountry(s.code)!, d.lang)}`).join(", ") : t.doc.blank;
}
