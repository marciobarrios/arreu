export type Vec3 = [number, number, number];
export type LonLat = [lon: number, lat: number];
const D = Math.PI / 180;

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOut = (t: number) => 1 - (1 - t) ** 4;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
/** Shortest signed way around, in degrees. */
export const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

export function toVec([lon, lat]: LonLat): Vec3 {
  const c = Math.cos(lat * D);
  return [c * Math.cos(lon * D), c * Math.sin(lon * D), Math.sin(lat * D)];
}

/** World vector to view space: x right, y up, z toward the viewer. */
export function rotate(v: Vec3, [lon, lat]: LonLat): Vec3 {
  const sl = Math.sin(lon * D), cl = Math.cos(lon * D), sp = Math.sin(lat * D), cp = Math.cos(lat * D);
  const fwd = v[0] * cl + v[1] * sl;
  return [-v[0] * sl + v[1] * cl, v[2] * cp - fwd * sp, v[2] * sp + fwd * cp];
}

/** Point on the unit disc back to coordinates. Null outside the globe. */
export function unproject(x: number, y: number, [lon, lat]: LonLat): LonLat | null {
  const r2 = x * x + y * y;
  if (r2 > 1) return null;
  const z = Math.sqrt(1 - r2), sp = Math.sin(lat * D), cp = Math.cos(lat * D);
  return [wrap(lon + Math.atan2(x, z * cp - y * sp) / D), Math.asin(clamp(z * sp + y * cp, -1, 1)) / D];
}

export function slerp(a: Vec3, b: Vec3, t: number): Vec3 {
  const w = angle(a, b);
  if (w < 1e-6) return a;
  const s = Math.sin(w), p = Math.sin((1 - t) * w) / s, q = Math.sin(t * w) / s;
  return [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q];
}

export const angle = (a: Vec3, b: Vec3) => Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));

/** Small seeded generator: the same trips always draw the same passport. */
export function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353), (h = (h << 13) | (h >>> 19));
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
