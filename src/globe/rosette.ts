import { rng } from "./math";

export interface Rosette { petals: number; inner: number; waves: number; amp: number; twist: number; lines: number }

/** The guilloche is personal: the traveller's seed sets its character and each country adds to it. */
export function rosetteFor(seed: string, countries: number): Rosette {
  const r = rng(seed);
  return {
    petals: 5 + Math.floor(r() * 5) + Math.min(12, Math.floor(countries / 8)),
    inner: 18 + Math.floor(r() * 14),
    waves: 1 + (countries % 5) * 0.35,
    amp: 0.55 + r() * 0.45,
    twist: 0.35 + r() * 0.7,
    lines: 7 + Math.min(9, Math.floor(countries / 6)),
  };
}

/** Draws interlaced waves in a ring between `r0` and `r1`. */
export function drawRosette(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number, cy: number, r0: number, r1: number, p: Rosette, inks: (string | CanvasGradient)[], width = 0.6, phase = 0,
) {
  const mid = (r0 + r1) / 2, half = (r1 - r0) / 2;
  const steps = Math.min(1800, Math.max(360, Math.round(r1 * 3)));
  ctx.save();
  ctx.lineWidth = width;
  for (let k = 0; k < p.lines; k++) {
    ctx.beginPath();
    const shift = k * p.twist + phase;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const w = Math.sin(a * p.inner + shift) * 0.55 + Math.sin(a * p.petals - shift * p.waves) * 0.45 * p.amp;
      const r = mid + half * w * (0.7 + 0.3 * Math.cos(a * p.petals));
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.strokeStyle = inks[k % inks.length];
    ctx.stroke();
  }
  ctx.restore();
}
