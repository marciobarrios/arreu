import { type Country, type Lang, capitalName, countryName } from "../data/countries";
import shapes from "../data/shapes.json";
import { rng } from "../globe/math";

type Ctx = CanvasRenderingContext2D;
export const INKS = ["#b3203f", "#35439c", "#146a50", "#6a3d9a", "#0f5f74", "#9a4f0c"];
export const INKS_UV = ["#ff6b9d", "#8ea2ff", "#5cf5c0", "#d08bff", "#5fe3ff", "#ffc46b"];
export const DISPLAY = '"Bodoni Moda Variable", "Bodoni 72", serif';
export const SANS = '"Libre Franklin Variable", system-ui, sans-serif';
export const MONO = '"Share Tech Mono", monospace';

const paths = new Map<string, Path2D>();
function silhouette(code: string) {
  const d = (shapes as Record<string, string>)[code];
  if (!d) return null;
  if (!paths.has(code)) paths.set(code, new Path2D(d));
  return paths.get(code)!;
}

/** Shrinks text until it fits. Leaves the font set. */
export function fit(x: Ctx, text: string, max: number, size: number, font: (s: number) => string, min = 6) {
  let s = size;
  x.font = font(s);
  const w = x.measureText(text).width;
  if (w > max) s = Math.max(min, (s * max) / w);
  x.font = font(s);
  return s;
}

function arcText(x: Ctx, text: string, r: number, size: number, bottom: boolean, maxAngle: number) {
  const font = (s: number) => `700 ${s}px ${SANS}`;
  const track = 1.12;
  const s = fit(x, text, (r * maxAngle) / track, size, font, 5);
  const chars = [...text], widths = chars.map((c) => x.measureText(c).width * track);
  const total = widths.reduce((a, b) => a + b, 0) / r;
  let a = bottom ? Math.PI / 2 + total / 2 : -Math.PI / 2 - total / 2;
  x.textAlign = "center";
  x.textBaseline = "middle";
  chars.forEach((c, i) => {
    const half = widths[i] / r / 2;
    a += bottom ? -half : half;
    x.save();
    x.rotate(a);
    x.translate(r, 0);
    x.rotate(bottom ? -Math.PI / 2 : Math.PI / 2);
    x.fillText(c, 0, 0);
    x.restore();
    a += bottom ? -half : half;
  });
  return s;
}

const polygon = (x: Ctx, n: number, r: number, turn: number) => {
  x.beginPath();
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * Math.PI * 2;
    x[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
  }
  x.closePath();
};

/** Day first in every language, like real stamps. Undated visits get the app's name. */
export const stampDate = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join(".") : "ARREU");

export interface StampData { country: Country; date: string; lang: Lang; seed: string }

const cache = new Map<string, HTMLCanvasElement>();

/** A rubber stamp, the same every time for the same country and traveller. */
export function stampCanvas(d: StampData, px: number, uv = false): HTMLCanvasElement {
  const key = [d.country.code, d.date, d.lang, d.seed, px, uv].join("|");
  const hit = cache.get(key);
  if (hit) return hit;
  const r = rng(`${d.seed}-${d.country.code}`);
  const inks = uv ? INKS_UV : INKS;
  const ink = inks[Math.floor(r() * inks.length)], kind = Math.floor(r() * 6);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = px;
  const x = canvas.getContext("2d")!;
  x.scale(px / 220, px / 220);
  x.translate(110, 110);
  x.strokeStyle = x.fillStyle = ink;
  x.lineJoin = "round";
  x.textAlign = "center";
  x.textBaseline = "middle";

  const name = countryName(d.country, d.lang).toLocaleUpperCase(d.lang), native = d.country.native;
  const capital = capitalName(d.country, d.lang);
  const shape = (cx: number, cy: number, size: number, alpha = 0.9) => {
    const p = silhouette(d.country.code);
    if (!p) return;
    x.save();
    x.globalAlpha = alpha;
    x.translate(cx - size / 2, cy - size / 2);
    x.scale(size / 1000, size / 1000);
    x.fill(p);
    x.restore();
  };
  const text = (t: string, cx: number, cy: number, max: number, size: number, font: (s: number) => string) => {
    fit(x, t, max, size, font);
    x.fillText(t, cx, cy);
  };
  const bold = (s: number) => `800 ${s}px ${SANS}`, mono = (s: number) => `${s}px ${MONO}`, serif = (s: number) => `600 ${s}px ${DISPLAY}`;

  if (kind === 0) {
    x.lineWidth = 4;
    x.beginPath(); x.arc(0, 0, 100, 0, 7); x.stroke();
    x.lineWidth = 1.5;
    x.beginPath(); x.arc(0, 0, 93, 0, 7); x.stroke();
    x.beginPath(); x.arc(0, 0, 66, 0, 7); x.stroke();
    arcText(x, name, 80, 19, false, 2.7);
    arcText(x, capital || native, 80, 14, true, 1.9);
    shape(0, -14, 66);
    text(d.date, 0, 38, 92, 19, mono);
  } else if (kind === 1) {
    x.lineWidth = 4;
    x.beginPath(); x.roundRect(-104, -70, 208, 140, 12); x.stroke();
    x.lineWidth = 1.5;
    x.beginPath(); x.roundRect(-96, -62, 192, 124, 6); x.stroke();
    text(name, 0, -42, 176, 24, bold);
    x.beginPath(); x.moveTo(-96, -24); x.lineTo(96, -24); x.stroke();
    shape(-54, 18, 66);
    text(d.date, 38, 8, 100, 23, mono);
    text(native, 38, 36, 100, 17, serif);
  } else if (kind === 2) {
    x.lineWidth = 4;
    polygon(x, 3, 116, -Math.PI / 2);
    x.save(); x.translate(0, 26); x.scale(1.02, 1); x.stroke(); x.lineWidth = 1.4; x.scale(0.89, 0.89); x.stroke(); x.restore();
    shape(0, -16, 52);
    text(d.date, 0, 26, 92, 16, mono);
    text(name, 0, 48, 106, 19, bold);
    text(native, 0, 66, 112, 11, serif);
  } else if (kind === 3) {
    x.lineWidth = 4;
    x.beginPath(); x.ellipse(0, 0, 106, 74, 0, 0, 7); x.stroke();
    x.lineWidth = 1.5;
    x.beginPath(); x.ellipse(0, 0, 98, 66, 0, 0, 7); x.stroke();
    shape(0, 0, 104, 0.16);
    text(name, 0, -20, 146, 24, bold);
    text(d.date, 0, 8, 130, 22, mono);
    text(native, 0, 36, 112, 17, serif);
  } else if (kind === 4) {
    x.lineWidth = 4;
    polygon(x, 6, 106, 0); x.stroke();
    x.lineWidth = 1.5;
    polygon(x, 6, 97, 0); x.stroke();
    shape(0, -44, 54);
    text(name, 0, 4, 160, 23, bold);
    text(d.date, 0, 31, 130, 20, mono);
    text(capital || native, 0, 57, 100, 14, serif);
  } else {
    // Postmark with cancellation waves
    x.lineWidth = 3;
    x.beginPath(); x.arc(-34, 0, 70, 0, 7); x.stroke();
    x.lineWidth = 1.4;
    x.beginPath(); x.arc(-34, 0, 48, 0, 7); x.stroke();
    x.save(); x.translate(-34, 0); arcText(x, name, 59, 14, false, 2.9); arcText(x, capital || native, 59, 11, true, 1.9); x.restore();
    text(d.date, -34, 0, 88, 18, mono);
    x.lineWidth = 3;
    for (let k = -2; k <= 2; k++) {
      x.beginPath();
      const x0 = -34 + Math.sqrt(74 ** 2 - (k * 18) ** 2);
      for (let i = x0; i <= 106; i += 2) x.lineTo(i, k * 18 + Math.sin((i - x0) * 0.13) * 5);
      x.stroke();
    }
  }

  // Worn rubber: uneven pressure and missing specks
  x.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 260; i++) {
    x.globalAlpha = 0.25 + r() * 0.6;
    x.beginPath();
    x.arc((r() - 0.5) * 220, (r() - 0.5) * 220, r() ** 3 * 2.4, 0, 7);
    x.fill();
  }
  x.globalAlpha = 1;
  const a = r() * Math.PI * 2, g = x.createLinearGradient(Math.cos(a) * 110, Math.sin(a) * 110, -Math.cos(a) * 110, -Math.sin(a) * 110);
  g.addColorStop(0, "rgba(0,0,0,.45)");
  g.addColorStop(0.45, "rgba(0,0,0,0)");
  x.fillStyle = g;
  x.fillRect(-110, -110, 220, 220);

  if (cache.size > 400) cache.clear();
  cache.set(key, canvas);
  canvas.addEventListener("contextlost", () => cache.delete(key));
  return canvas;
}

export async function loadFonts() {
  await Promise.all([`600 20px ${DISPLAY}`, `700 20px ${DISPLAY}`, `500 20px ${SANS}`, `800 20px ${SANS}`, `20px ${MONO}`].map((f) => document.fonts.load(f, "AÀçñ€0")));
}
