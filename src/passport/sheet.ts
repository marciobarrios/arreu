import { getCountry } from "../data/countries";
import { rng } from "../globe/math";
import { DICTS, formatDate, formatKm } from "../i18n";
import type { Trip } from "../store/types";
import { type PassportData, paper } from "./pages";
import { DISPLAY, MONO, SANS, fit, stampCanvas } from "./stamp";

type Ctx = CanvasRenderingContext2D;
export const SHEET_W = 1400;
/** For the public page, read mostly on phones: narrower, so the text stays legible without zooming. */
export const PAGE_SHEET_W = 900;
const HEAD = 500, FOOT = 96, TRIPS_HEAD = 120, ROW = 84, GAP = 48;
/** Safari on iPhone draws nothing on a canvas with more pixels than this. */
const MAX_PIXELS = 16_000_000;

/** Every stamp and every trip on one sheet: more of them means smaller stamps and more columns, never fewer. */
export function sheetLayout(stamps: number, trips: number, width = SHEET_W) {
  const narrow = width < SHEET_W, margin = narrow ? 48 : 80, inner = width - margin * 2;
  let cols = narrow ? 3 : 4;
  while (cols < (narrow ? 6 : 10) && Math.ceil(stamps / cols) * (inner / cols) > 1000) cols++;
  const cell = inner / cols, stampsH = Math.ceil(stamps / cols) * cell;
  const tripCols = narrow ? 1 : trips > 36 ? 3 : trips > 5 ? 2 : 1, tripRows = Math.ceil(trips / tripCols);
  const tripsY = HEAD + stampsH, height = Math.ceil(tripsY + (trips ? TRIPS_HEAD + tripRows * ROW : 30) + FOOT);
  return { width, margin, inner, cols, cell, tripCols, tripRows, tripsY, height, scale: Math.min(1, Math.sqrt(MAX_PIXELS / (width * height))) };
}

/** The places of a trip in order, without repeating one when several stops in a row share it. */
export const routeText = (t: Pick<Trip, "stops">) => t.stops.map((s) => s.name).filter((n, i, all) => n !== all[i - 1]).join(" – ");

function clip(x: Ctx, text: string, max: number) {
  if (x.measureText(text).width <= max) return text;
  const chars = [...text];
  while (chars.length && x.measureText(`${chars.join("")}…`).width > max) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

/** The two lines next to the big number. */
const counts = ({ lang, stats: s }: PassportData) => {
  const T = DICTS[lang];
  return [T.countOf(s.been.length, s.total).replace(/^\d+\s/, ""), T.percent(s.percent) + (s.territories.length ? `, ${T.territories(s.territories.length)}` : "")];
};

/** The whole passport as one image. */
export function drawSheet(canvas: HTMLCanvasElement, d: PassportData, trips: Trip[], width = SHEET_W) {
  const T = DICTS[d.lang], s = d.stats, l = sheetLayout(d.stamps.length, trips.length, width), M = l.margin, right = width - M;
  const ink = d.uv ? "#e3e2ff" : "#123c4a", soft = d.uv ? "rgba(201,204,255,.8)" : "rgba(18,60,74,.8)";
  canvas.width = Math.floor(width * l.scale);
  canvas.height = Math.floor(l.height * l.scale);
  const x = canvas.getContext("2d")!;
  x.drawImage(paper(canvas.width, canvas.height, d.seed, s.been.length, d.uv, 0, null), 0, 0);
  x.scale(l.scale, l.scale);
  x.textBaseline = "alphabetic";
  const rule = (y: number) => {
    x.strokeStyle = soft;
    x.lineWidth = 1.5;
    x.beginPath(); x.moveTo(M, y); x.lineTo(right, y); x.stroke();
  };

  // Who and how many
  x.fillStyle = ink;
  x.textAlign = "left";
  x.font = `600 56px ${DISPLAY}`;
  x.fillText("Arreu", M, 116);
  if (d.name) {
    x.textAlign = "right";
    fit(x, d.name, right - M - 240, 56, (z) => `600 ${z}px ${DISPLAY}`);
    x.fillText(d.name, right, 116);
    x.textAlign = "left";
  }
  const num = String(s.been.length);
  x.font = `600 230px ${DISPLAY}`;
  x.fillText(num, M - 8, 336);
  const nx = M + x.measureText(num).width + 24;
  const [of, percent] = counts(d);
  fit(x, of, right - nx, 46, (z) => `600 ${z}px ${SANS}`);
  x.fillText(of, nx, 278);
  fit(x, percent, right - nx, 36, (z) => `500 ${z}px ${SANS}`);
  x.fillText(percent, nx, 332);
  rule(384);
  const facts = [`${T.doc.continents}: ${s.byContinent.filter((c) => c.been).length} / 6`, s.trips > 0 && T.tripCount(s.trips), s.places > 0 && T.places(s.places), s.km > 0 && formatKm(s.km, d.lang)].filter(Boolean) as string[];
  x.fillStyle = soft;
  const gap = width < SHEET_W ? 32 : 54;
  fit(x, facts.join(""), l.inner - gap * (facts.length - 1), 30, (z) => `500 ${z}px ${SANS}`);
  let fx = M;
  for (const f of facts) {
    x.fillText(f, fx, 434);
    fx += x.measureText(f).width + gap;
  }

  // Stamps
  x.globalCompositeOperation = d.uv ? "screen" : "multiply";
  const r = rng(`${d.seed}-sheet`), size = l.cell * 0.94;
  d.stamps.forEach((it, i) => {
    x.save();
    x.translate(M + (i % l.cols + 0.5) * l.cell + (r() - 0.5) * l.cell * 0.05, HEAD + (Math.floor(i / l.cols) + 0.5) * l.cell + (r() - 0.5) * l.cell * 0.05);
    x.rotate((r() - 0.5) * 0.36);
    x.drawImage(stampCanvas({ country: getCountry(it.code)!, date: it.date, lang: d.lang, seed: d.seed }, Math.ceil(size * l.scale), d.uv), -size / 2, -size / 2, size, size);
    x.restore();
  });
  x.globalCompositeOperation = "source-over";

  // Trips, read down each column
  if (trips.length) {
    x.fillStyle = ink;
    x.font = `600 46px ${DISPLAY}`;
    x.fillText(T.doc.trips, M, l.tripsY + 68);
    rule(l.tripsY + 90);
    const w = (l.inner - GAP * (l.tripCols - 1)) / l.tripCols;
    trips.forEach((t, i) => {
      const tx = M + Math.floor(i / l.tripRows) * (w + GAP), ty = l.tripsY + TRIPS_HEAD + (i % l.tripRows) * ROW;
      const date = t.start ? formatDate(t.start, d.lang, { month: "short", year: "numeric" }) : "";
      const route = routeText(t);
      x.fillStyle = soft;
      x.font = `24px ${MONO}`;
      x.textAlign = "right";
      x.fillText(date, tx + w, ty + 32);
      const dw = date ? x.measureText(date).width + 20 : 0;
      x.textAlign = "left";
      if (t.title && route) {
        x.font = `500 23px ${SANS}`;
        x.fillText(clip(x, route, w), tx, ty + 62);
      }
      x.fillStyle = ink;
      x.font = `600 30px ${SANS}`;
      x.fillText(clip(x, t.title || route || T.untitled, w - dw), tx, ty + 32);
    });
  }

  x.fillStyle = ink;
  x.font = `28px ${MONO}`;
  x.fillText(location.host, M, l.height - 44);
  x.textAlign = "right";
  x.fillText(d.number, right, l.height - 44);
}

/** The preview that chats and social networks show next to a link. */
export function drawCard(canvas: HTMLCanvasElement, d: PassportData) {
  const W = (canvas.width = 1200), H = (canvas.height = 630), x = canvas.getContext("2d")!, [of, percent] = counts(d);
  x.drawImage(paper(W, H, d.seed, d.stats.been.length, d.uv, 0, null), 0, 0);
  x.fillStyle = d.uv ? "#e3e2ff" : "#123c4a";
  x.textBaseline = "alphabetic";
  x.font = `600 48px ${DISPLAY}`;
  x.fillText("Arreu", 60, 96);
  x.font = `600 260px ${DISPLAY}`;
  x.fillText(String(d.stats.been.length), 50, 372);
  fit(x, of, 480, 48, (z) => `600 ${z}px ${SANS}`);
  x.fillText(of, 60, 446);
  fit(x, percent, 480, 34, (z) => `500 ${z}px ${SANS}`);
  x.fillText(percent, 60, 496);
  if (d.name) {
    fit(x, d.name, 480, 44, (z) => `600 ${z}px ${DISPLAY}`);
    x.fillText(d.name, 60, 576);
  }
  // Dated stamps first: they are the trips the person has written down.
  const dated = d.stamps.filter((s) => s.dated).slice(-6), picks = [...dated, ...d.stamps.filter((s) => !s.dated).slice(0, 6 - dated.length)];
  const r = rng(`${d.seed}-card`), size = picks.length > 2 ? 210 : 290, cols = picks.length > 4 ? 3 : Math.min(2, picks.length), rows = Math.ceil(picks.length / cols);
  x.globalCompositeOperation = d.uv ? "screen" : "multiply";
  picks.forEach((it, i) => {
    x.save();
    x.translate(860 + ((i % cols) - (cols - 1) / 2) * size, H / 2 + (Math.floor(i / cols) - (rows - 1) / 2) * (size + 20));
    x.rotate((r() - 0.5) * 0.4);
    x.drawImage(stampCanvas({ country: getCountry(it.code)!, date: it.date, lang: d.lang, seed: d.seed }, size, d.uv), -size / 2, -size / 2);
    x.restore();
  });
  x.globalCompositeOperation = "source-over";
}
