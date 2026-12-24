import { COUNTRIES, countryAt, countryIndex, getCountry } from "../data/countries";
import type { Status } from "../store/types";
import { type LonLat, type Vec3, angle, clamp, easeInOut, easeOut, lerp, rotate, slerp, toVec, unproject, wrap } from "./math";
import { type Rosette, drawRosette, rosetteFor } from "./rosette";
import { DISC_VERT, LAND_FRAG, LAND_VERT, LINE_FRAG, LINE_VERT, OCEAN_FRAG } from "./shaders";

export type Theme = "paper" | "uv";
export interface Route { id: string; path: { lon: number; lat: number; name: string }[]; home: boolean }
export interface Insets { left: number; right: number; top: number; bottom: number }
export interface GlobeEvents {
  onTap?: (code: string | null, at: LonLat) => void;
  onHover?: (code: string | null, x: number, y: number) => void;
  onMove?: () => void;
}

const STATUS: Record<Status, number> = { visited: 1, lived: 2, wish: 3 };
const PALETTE = {
  paper: { ocean: "#eef4f1", land: "#cfe0da", line: "#123c4a", wish: "#b3203f", accent: "#b3203f", halo: "#f3f7f5", inks: ["rgba(18,96,104,.42)", "rgba(91,74,158,.38)"] },
  uv: { ocean: "#110c38", land: "#1d1a5e", line: "#6f7bff", wish: "#ff4f8b", accent: "#ff6b9d", halo: "#0a0726", inks: ["rgba(96,255,214,.34)", "rgba(160,120,255,.42)"] },
};
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Vec3;
export const MAX_ZOOM = 9;

interface Geo { idx: Uint32Array; ll: Int16Array; country: Uint8Array; seg: Int16Array; owners: Uint8Array }
let geo: Promise<Geo> | null = null;

export function loadGeo(): Promise<Geo> {
  geo ??= (async () => {
    const res = await fetch("/geo/world.geo");
    if (!res.ok || !res.body) throw new Error(`world: ${res.status}`);
    const buf = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const [nV, nI, nS] = new Uint32Array(buf, 0, 3);
    let o = 12;
    const idx = new Uint32Array(buf, o, nI); o += nI * 4;
    const ll = new Int16Array(buf, o, nV * 2); o += nV * 4;
    const seg = new Int16Array(buf, o, nS * 4); o += nS * 8;
    const country = new Uint8Array(buf, o, nV); o += nV;
    return { idx, ll, seg, country, owners: new Uint8Array(buf, o, nS * 2) };
  })().catch((e) => {
    geo = null;
    throw e;
  });
  return geo;
}

function program(gl: WebGL2RenderingContext, vert: string, frag: string) {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? "link");
  const cache = new Map<string, WebGLUniformLocation | null>();
  return { p, u: (n: string) => (cache.has(n) ? cache.get(n)! : (cache.set(n, gl.getUniformLocation(p, n)), cache.get(n)!)) };
}
type Program = ReturnType<typeof program>;

const TINY = COUNTRIES.filter((c) => c.tiny).map((c) => ({ c, v: toVec(c.center) }));

/** Big countries get their name first when two would overlap. */
const BY_SIZE = [...COUNTRIES].sort((a, b) => b.radius - a.radius);

/**
 * The globe: WebGL2 for the engraved world, a 2D canvas on top for routes, places and labels,
 * and another below for the guilloche. It only draws when something changes.
 */
export class Globe {
  readonly under = document.createElement("canvas");
  readonly gpu = document.createElement("canvas");
  readonly over = document.createElement("canvas");
  center: LonLat = [6, 34];
  zoom = 1;
  labels: (code: string) => string = (c) => c;

  private gl: WebGL2RenderingContext | null = null;
  private progs: { ocean: Program; land: Program; line: Program } | null = null;
  private vaos: { disc: WebGLVertexArrayObject; land: WebGLVertexArrayObject; line: WebGLVertexArrayObject } | null = null;
  private counts = { idx: 0, seg: 0 };
  private stateTex: WebGLTexture | null = null;
  private state = new Float32Array(256 * 2 * 4);
  private reveals = new Map<number, { t0: number; max: number; delay: number }>();
  private status = new Map<string, Status>();
  private w = 1; private h = 1; private dpr = 1;
  private insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
  private cx = 0; private cy = 0; private targetSet = false;
  private raf = 0; private dirty = true; private last = 0;
  private vel: [number, number] = [0, 0];
  private fly: { t0: number; dur: number; from: [number, number, number]; to: [number, number, number] } | null = null;
  private tilt: [number, number] = [0, 0];
  private theme: Theme = "paper";
  private left = 0; private leftTarget = 0;
  private hover: string | null = null; private selected: string | null = null;
  private routes: Route[] = []; private activeRoute: string | null = null; private routeT0 = 0;
  private pin: LonLat | null = null;
  private stamp: { at: Vec3; t0: number } | null = null;
  private rosette: Rosette = rosetteFor("arreu", 0);
  private underKey = "";
  private spinning = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { dist: number; zoom: number } | null = null;
  private drag: { x: number; y: number; t: number; moved: number; type: string } | null = null;
  private lastTap = { t: 0, x: 0, y: 0 };
  private observer: ResizeObserver | null = null;
  private data: Geo | null = null;
  private abort = new AbortController();
  private reduce = matchMedia("(prefers-reduced-motion: reduce)");

  constructor(private host: HTMLElement | null, private events: GlobeEvents = {}) {
    for (const c of [this.under, this.gpu, this.over]) c.className = "globe-layer";
    this.rowReset();
    if (host) {
      host.append(this.under, this.gpu, this.over);
      this.bind(host);
      this.observer = new ResizeObserver(() => this.resize(host.clientWidth, host.clientHeight, Math.min(2, devicePixelRatio || 1)));
      this.observer.observe(host);
    }
  }

  async init() {
    const data = await loadGeo();
    if (this.abort.signal.aborted) return;
    this.data = data;
    this.gpu.addEventListener("webglcontextlost", (e) => e.preventDefault(), { signal: this.abort.signal });
    this.gpu.addEventListener("webglcontextrestored", () => { this.setupGl(); this.invalidate(); }, { signal: this.abort.signal });
    this.setupGl();
    for (const c of [this.under, this.over]) c.addEventListener("contextrestored", () => { this.underKey = ""; this.invalidate(); }, { signal: this.abort.signal });
    if (this.host) this.loop(performance.now());
  }

  destroy() {
    this.abort.abort();
    cancelAnimationFrame(this.raf);
    this.observer?.disconnect();
    this.gl?.getExtension("WEBGL_lose_context")?.loseContext();
    for (const c of [this.under, this.gpu, this.over]) c.remove();
  }

  // ---------------------------------------------------------------- setup

  private setupGl() {
    const gl = this.gpu.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: !this.host });
    if (!gl) throw new Error("webgl2");
    this.gl = gl;
    const d = this.data!;
    this.progs = { ocean: program(gl, DISC_VERT, OCEAN_FRAG), land: program(gl, LAND_VERT, LAND_FRAG), line: program(gl, LINE_VERT, LINE_FRAG) };
    const buffer = (target: number, data: ArrayBufferView<ArrayBuffer>) => {
      const b = gl.createBuffer()!;
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      return b;
    };
    const attr = (p: Program, name: string, size: number, type: number, norm: boolean, divisor = 0) => {
      const l = gl.getAttribLocation(p.p, name);
      if (l < 0) return;
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, type, norm, 0, 0);
      gl.vertexAttribDivisor(l, divisor);
    };
    const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const disc = gl.createVertexArray()!;
    gl.bindVertexArray(disc);
    buffer(gl.ARRAY_BUFFER, quad);
    attr(this.progs.ocean, "aPos", 2, gl.FLOAT, false);
    const land = gl.createVertexArray()!;
    gl.bindVertexArray(land);
    buffer(gl.ELEMENT_ARRAY_BUFFER, d.idx as Uint32Array<ArrayBuffer>);
    buffer(gl.ARRAY_BUFFER, d.ll as Int16Array<ArrayBuffer>);
    attr(this.progs.land, "aLl", 2, gl.SHORT, true);
    buffer(gl.ARRAY_BUFFER, d.country as Uint8Array<ArrayBuffer>);
    attr(this.progs.land, "aCountry", 1, gl.UNSIGNED_BYTE, false);
    const line = gl.createVertexArray()!;
    gl.bindVertexArray(line);
    buffer(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]));
    attr(this.progs.line, "aCorner", 2, gl.FLOAT, false);
    buffer(gl.ARRAY_BUFFER, d.seg as Int16Array<ArrayBuffer>);
    attr(this.progs.line, "aSeg", 4, gl.SHORT, true, 1);
    buffer(gl.ARRAY_BUFFER, d.owners as Uint8Array<ArrayBuffer>);
    attr(this.progs.line, "aOwners", 2, gl.UNSIGNED_BYTE, false, 1);
    gl.bindVertexArray(null);
    this.vaos = { disc, land, line };
    this.counts = { idx: d.idx.length, seg: d.owners.length / 2 };
    this.stateTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.stateTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 256, 2);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    this.dirty = true;
  }

  private rowReset() {
    for (let i = 0; i < 256; i++) this.state[i * 4 + 2] = 10; // fully revealed
  }

  resize(w: number, h: number, dpr: number) {
    if (!w || !h) return;
    this.w = w; this.h = h; this.dpr = dpr;
    for (const c of [this.under, this.gpu, this.over]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    this.underKey = "";
    this.targetSet = false;
    this.invalidate();
    if (this.host && this.progs) this.draw(performance.now()); // avoid a blank frame while resizing
  }

  // ---------------------------------------------------------------- public state

  invalidate() { this.dirty = true; }

  setInsets(i: Insets, jump = false) {
    this.insets = i;
    if (jump) this.targetSet = false;
    this.invalidate();
  }

  setTheme(t: Theme) { this.theme = t; this.underKey = ""; this.invalidate(); }
  setLeft(on: boolean, jump = false) { this.leftTarget = on ? 1 : 0; if (jump) this.left = this.leftTarget; this.invalidate(); }
  setIdentity(seed: string, countries: number) { this.rosette = rosetteFor(seed, countries); this.underKey = ""; this.invalidate(); }
  setSpin(on: boolean) { this.spinning = on && !this.reduce.matches; this.invalidate(); }
  setPin(at: LonLat | null) { this.pin = at; this.invalidate(); }

  setSelected(code: string | null) {
    this.selected = code;
    for (let i = 0; i < 256; i++) this.state[(256 + i) * 4 + 3] = 0;
    if (code) this.state[(256 + countryIndex(code)) * 4 + 3] = 1;
    this.invalidate();
  }

  /** `from` is where the ink starts spreading for countries that just changed. */
  setStatuses(next: Map<string, Status>, animate: boolean, from?: LonLat | null) {
    const now = performance.now();
    let order = 0;
    for (const c of COUNTRIES) {
      const before = this.status.get(c.code), after = next.get(c.code);
      if (before === after) continue;
      const i = countryIndex(c.code);
      this.state[i * 4] = after ? STATUS[after] : 0;
      this.state[i * 4 + 1] = before ? STATUS[before] : 0;
      if (animate && !this.reduce.matches) this.startReveal(i, from ?? c.center, now, order++ * 60);
      else this.state[i * 4 + 2] = 10;
    }
    this.status = new Map(next);
    this.invalidate();
  }

  private startReveal(i: number, from: LonLat, t0: number, delay: number) {
    const c = countryAt(i), o = toVec(from);
    this.state.set(o, (256 + i) * 4);
    this.state[i * 4 + 2] = 0;
    this.reveals.set(i, { t0, delay, max: ((c.radius * Math.PI) / 180) * 1.4 + angle(o, toVec(c.center)) + 0.02 });
  }

  /** Drives a reveal by hand, for video frames. */
  setReveal(code: string, t: number) {
    const i = countryIndex(code), c = getCountry(code);
    if (!c) return;
    this.state.set(toVec(c.center), (256 + i) * 4);
    this.state[i * 4 + 2] = t >= 1 ? 10 : easeOut(t) * ((c.radius * Math.PI) / 180) * 1.5;
  }

  stampAt(at: LonLat) {
    if (this.reduce.matches) return;
    this.stamp = { at: toVec(at), t0: performance.now() };
    this.invalidate();
  }

  setRoutes(routes: Route[], active: string | null) {
    if (active !== this.activeRoute) this.routeT0 = performance.now();
    this.routes = routes;
    this.activeRoute = active;
    this.invalidate();
  }

  flyTo(at: LonLat, zoom: number, dur = 1100) {
    const to: [number, number, number] = [this.center[0] + wrap(at[0] - this.center[0]), clamp(at[1], -85, 85), clamp(zoom, 0.8, MAX_ZOOM)];
    this.vel = [0, 0];
    this.spinning = false;
    if (this.reduce.matches || dur === 0) {
      this.center = [wrap(to[0]), to[1]];
      this.zoom = to[2];
      this.fly = null;
    } else this.fly = { t0: performance.now(), dur, from: [this.center[0], this.center[1], this.zoom], to };
    this.invalidate();
  }

  flyToCountry(code: string) {
    const c = getCountry(code);
    if (c) this.flyTo(c.center, clamp(0.42 / Math.sin((clamp(c.radius, 1, 80) * Math.PI) / 180), 1, 5));
  }

  /** Frames a set of points. */
  flyToPoints(points: LonLat[]) {
    if (!points.length) return;
    const vs = points.map(toVec);
    const sum = vs.reduce<Vec3>((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
    const len = Math.hypot(...sum);
    if (len < 1e-3) return this.flyTo(points[0], 1);
    const m: Vec3 = [sum[0] / len, sum[1] / len, sum[2] / len];
    const spread = Math.max(...vs.map((v) => angle(v, m)), 0.03);
    this.flyTo([(Math.atan2(m[1], m[0]) * 180) / Math.PI, (Math.asin(m[2]) * 180) / Math.PI], clamp(0.75 / Math.sin(Math.min(spread, Math.PI / 2)), 1, 6));
  }

  zoomBy(f: number) { this.flyTo(this.fly ? [this.fly.to[0], this.fly.to[1]] : this.center, (this.fly?.to[2] ?? this.zoom) * f, 350); }

  // ---------------------------------------------------------------- geometry

  get radius() {
    const { left, right, top, bottom } = this.insets;
    return Math.max(60, Math.min(this.w - left - right, this.h - top - bottom) * 0.5 * 0.86) * this.zoom;
  }

  private targetCenter(): [number, number] {
    const { left, right, top, bottom } = this.insets;
    return [left + (this.w - left - right) / 2, top + (this.h - top - bottom) / 2];
  }

  private project(v: Vec3, lift = 1): { x: number; y: number; z: number; hidden: boolean } {
    const p = rotate(v, this.center), r = this.radius;
    return { x: this.cx + p[0] * r * lift, y: this.cy - p[1] * r * lift, z: p[2], hidden: p[2] < 0 && Math.hypot(p[0], p[1]) * lift < 1 };
  }

  private locate(x: number, y: number) { return unproject((x - this.cx) / this.radius, (this.cy - y) / this.radius, this.center); }

  /** Country under a point. Tiny ones win when their marker is close. */
  pick(x: number, y: number, reach: number): string | null {
    const at = this.locate(x, y);
    let best: string | null = null, dist = reach;
    for (const { c, v } of TINY) {
      const p = this.project(v);
      if (p.z < 0.05) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < dist) { dist = d; best = c.code; }
    }
    if (best || !at) return best;
    const i = this.hit(at);
    return i ? countryAt(i).code : null;
  }

  private grid: Map<number, number[]> | null = null;

  /** Point in triangle over the same mesh the GPU draws, through a 3° grid. */
  private hit([lon, lat]: LonLat): number {
    const d = this.data;
    if (!d) return 0;
    const S = 3, key = (x: number, y: number) => y * 200 + x;
    const lonOf = (i: number) => (d.ll[i * 2] / 32767) * 180, Y = (i: number) => (d.ll[i * 2 + 1] / 32767) * 90;
    if (!this.grid) {
      this.grid = new Map();
      for (let t = 0; t < d.idx.length; t += 3) {
        const xs = [0, 1, 2].map((k) => lonOf(d.idx[t + k])), ys = [0, 1, 2].map((k) => Y(d.idx[t + k]));
        // Triangles over the 180° meridian are listed once per side
        const span = Math.max(...xs) - Math.min(...xs) > 180 ? [xs.map((v) => (v < 0 ? v + 360 : v)), xs.map((v) => (v > 0 ? v - 360 : v))] : [xs];
        for (const xs of span) {
          const x1 = Math.floor((Math.max(...xs) + 180) / S), y1 = Math.floor((Math.max(...ys) + 90) / S);
          for (let gx = Math.floor((Math.min(...xs) + 180) / S); gx <= x1; gx++)
            for (let gy = Math.floor((Math.min(...ys) + 90) / S); gy <= y1; gy++) {
              const k = key(gx, gy), cell = this.grid.get(k);
              if (cell) cell.push(t);
              else this.grid.set(k, [t]);
            }
        }
      }
    }
    for (const t of this.grid.get(key(Math.floor((lon + 180) / S), Math.floor((lat + 90) / S))) ?? []) {
      const [a, b, c] = [d.idx[t], d.idx[t + 1], d.idx[t + 2]];
      const X = (i: number) => lon + wrap(lonOf(i) - lon);
      const s = (p: number, q: number) => (X(q) - X(p)) * (lat - Y(p)) - (Y(q) - Y(p)) * (lon - X(p));
      const u = s(a, b), v = s(b, c), w = s(c, a);
      if ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) return d.country[a];
    }
    return 0;
  }

  // ---------------------------------------------------------------- input

  private bind(host: HTMLElement) {
    const o = { signal: this.abort.signal };
    const pos = (e: { clientX: number; clientY: number }) => {
      const b = host.getBoundingClientRect();
      return { x: e.clientX - b.left, y: e.clientY - b.top };
    };
    host.addEventListener("pointerdown", (e) => {
      if (e.button > 0) return;
      host.setPointerCapture(e.pointerId);
      const p = pos(e);
      this.pointers.set(e.pointerId, p);
      this.fly = null;
      this.spinning = false;
      this.vel = [0, 0];
      this.events.onMove?.();
      if (this.pointers.size === 1) this.drag = { ...p, t: e.timeStamp, moved: 0, type: e.pointerType };
      else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom };
        if (this.drag) this.drag.moved = 99;
      }
    }, o);
    host.addEventListener("pointermove", (e) => {
      const p = pos(e), prev = this.pointers.get(e.pointerId);
      if (!prev) {
        if (e.pointerType === "mouse") {
          this.tilt = [(p.x / this.w - 0.5) * 1.4, (p.y / this.h - 0.5) * 1.4];
          this.setHover(this.pick(p.x, p.y, 9), p.x, p.y);
          this.invalidate();
        }
        return;
      }
      this.pointers.set(e.pointerId, p);
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.zoom = clamp(this.pinch.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / this.pinch.dist), 0.8, MAX_ZOOM);
      }
      const n = this.pointers.size, k = 180 / Math.PI / this.radius / n;
      const dx = (p.x - prev.x) * k, dy = (p.y - prev.y) * k;
      const c = Math.max(0.25, Math.cos((this.center[1] * Math.PI) / 180));
      this.center = [wrap(this.center[0] - dx / c), clamp(this.center[1] + dy, -88, 88)];
      if (this.drag) {
        const dt = Math.max(1, e.timeStamp - this.drag.t);
        this.drag.moved += Math.hypot(p.x - prev.x, p.y - prev.y);
        this.drag.t = e.timeStamp;
        this.vel = [lerp(this.vel[0], -dx / c / dt, 0.5), lerp(this.vel[1], dy / dt, 0.5)];
      }
      if (this.drag && this.drag.moved > 5) this.setHover(null, 0, 0);
      this.invalidate();
    }, o);
    const up = (e: PointerEvent) => {
      if (!this.pointers.delete(e.pointerId)) return;
      const d = this.drag;
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pointers.size) return;
      this.drag = null;
      if (!d || e.type === "pointercancel") return;
      if (e.timeStamp - d.t > 80 || this.reduce.matches) this.vel = [0, 0];
      if (d.moved > (d.type === "mouse" ? 5 : 10)) return;
      this.vel = [0, 0];
      const p = pos(e), at = this.locate(p.x, p.y);
      const dbl = e.timeStamp - this.lastTap.t < 320 && Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < 24;
      this.lastTap = { t: dbl ? 0 : e.timeStamp, ...p };
      if (dbl && at) return this.flyTo(at, this.zoom * 2, 450);
      this.events.onTap?.(this.pick(p.x, p.y, d.type === "mouse" ? 10 : 18), at ?? [0, 0]);
    };
    host.addEventListener("pointerup", up, o);
    host.addEventListener("pointercancel", up, o);
    host.addEventListener("pointerleave", () => this.setHover(null, 0, 0), o);
    host.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.fly = null;
      this.spinning = false;
      const p = pos(e), before = this.locate(p.x, p.y);
      const unit = e.deltaMode === 1 ? 16 : 1;
      this.zoom = clamp(this.zoom * Math.exp(-clamp(e.deltaY * unit, -120, 120) * (e.ctrlKey ? 0.01 : 0.0018)), 0.8, MAX_ZOOM);
      const after = this.locate(p.x, p.y);
      if (before && after) this.center = [wrap(this.center[0] + wrap(before[0] - after[0])), clamp(this.center[1] + before[1] - after[1], -88, 88)];
      this.events.onMove?.();
      this.invalidate();
    }, { ...o, passive: false });
    host.addEventListener("keydown", (e) => {
      const step = 12 / this.zoom;
      const move: Record<string, LonLat> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      if (move[e.key]) this.flyTo([this.center[0] + move[e.key][0], this.center[1] + move[e.key][1]], this.zoom, 250);
      else if (e.key === "+" || e.key === "=") this.zoomBy(1.4);
      else if (e.key === "-") this.zoomBy(1 / 1.4);
      else if (e.key === "Enter") {
        const at = this.center;
        this.events.onTap?.(this.pick(this.cx, this.cy, 18), at);
      } else return;
      e.preventDefault();
    }, o);
  }

  private setHover(code: string | null, x: number, y: number) {
    if (code !== this.hover) {
      if (this.hover) this.state[countryIndex(this.hover) * 4 + 3] = 0;
      if (code) this.state[countryIndex(code) * 4 + 3] = 1;
      this.hover = code;
      this.invalidate();
    }
    this.events.onHover?.(code, x, y);
  }

  // ---------------------------------------------------------------- frame

  private loop = (t: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(50, t - this.last || 16);
    this.last = t;
    this.step(t, dt);
    if (this.dirty && this.w > 1) {
      this.dirty = false;
      this.draw(t);
    }
  };

  private step(t: number, dt: number) {
    if (this.fly) {
      const f = this.fly, k = clamp((t - f.t0) / f.dur, 0, 1), e = easeInOut(k);
      // Pull back a little on long flights.
      const hop = clamp(Math.hypot(f.to[0] - f.from[0], f.to[1] - f.from[1]) / 90, 0, 1) * 0.35 * Math.sin(Math.PI * e);
      this.center = [wrap(lerp(f.from[0], f.to[0], e)), lerp(f.from[1], f.to[1], e)];
      this.zoom = Math.max(0.8, Math.exp(lerp(Math.log(f.from[2]), Math.log(f.to[2]), e)) * (1 - hop));
      if (k === 1) this.fly = null;
      this.dirty = true;
    } else if (!this.drag && Math.hypot(...this.vel) > 0.0008) {
      this.center = [wrap(this.center[0] + this.vel[0] * dt), clamp(this.center[1] + this.vel[1] * dt, -88, 88)];
      const f = Math.exp(-dt / 320);
      this.vel = [this.vel[0] * f, this.vel[1] * f];
      this.dirty = true;
    } else if (this.spinning) {
      this.center = [wrap(this.center[0] + dt * 0.0045), this.center[1]];
      this.dirty = true;
    }
    const [tx, ty] = this.targetCenter();
    if (!this.targetSet) { this.cx = tx; this.cy = ty; this.targetSet = true; this.dirty = true; }
    else if (Math.abs(tx - this.cx) + Math.abs(ty - this.cy) > 0.3) {
      const k = this.reduce.matches ? 1 : 1 - Math.exp(-dt / 110);
      this.cx = lerp(this.cx, tx, k); this.cy = lerp(this.cy, ty, k);
      this.dirty = true;
    }
    if (Math.abs(this.left - this.leftTarget) > 0.004) {
      this.left = this.reduce.matches ? this.leftTarget : lerp(this.left, this.leftTarget, 1 - Math.exp(-dt / 120));
      this.dirty = true;
    } else this.left = this.leftTarget;
    for (const [i, r] of this.reveals) {
      const k = clamp((t - r.t0 - r.delay) / 850, 0, 1);
      this.state[i * 4 + 2] = k === 1 ? 10 : easeOut(k) * r.max;
      if (k === 1) this.reveals.delete(i);
      this.dirty = true;
    }
    if (this.stamp) { if (t - this.stamp.t0 > 700) this.stamp = null; this.dirty = true; }
    if (this.activeRoute && t - this.routeT0 < 2600) this.dirty = true;
  }

  /** One frame without the loop, for exports. */
  renderOnce() {
    [this.cx, this.cy] = this.targetCenter();
    this.left = this.leftTarget;
    this.draw(performance.now() + 1e6);
  }

  private draw(t: number) {
    const gl = this.gl;
    if (!gl || !this.progs || !this.vaos || gl.isContextLost()) return;
    const pal = PALETTE[this.theme], r = this.radius, { w, h, dpr } = this;
    this.drawUnder(pal, r);
    gl.viewport(0, 0, this.gpu.width, this.gpu.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.stateTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 2, gl.RGBA, gl.FLOAT, this.state);
    const D = Math.PI / 180;
    const common = (p: Program) => {
      gl.useProgram(p.p);
      gl.uniform2f(p.u("uCenter"), this.center[0] * D, this.center[1] * D);
      gl.uniform4f(p.u("uFrame"), (this.cx / w) * 2 - 1, 1 - (this.cy / h) * 2, (r / w) * 2, (r / h) * 2);
      gl.uniform1f(p.u("uPxPerDeg"), r * D);
      gl.uniform1f(p.u("uDpr"), dpr);
      gl.uniform2f(p.u("uTilt"), ...this.tilt);
      gl.uniform1f(p.u("uUv"), this.theme === "uv" ? 1 : 0);
      gl.uniform3f(p.u("uOcean"), ...hex(pal.ocean));
      gl.uniform3f(p.u("uLand"), ...hex(pal.land));
      gl.uniform3f(p.u("uLine"), ...hex(pal.line));
      gl.uniform3f(p.u("uWish"), ...hex(pal.wish));
      gl.uniform1i(p.u("uState"), 0);
    };
    const { ocean, land, line } = this.progs;
    common(ocean);
    gl.uniform1f(ocean.u("uPad"), this.theme === "uv" ? 1.3 : 1.02);
    gl.uniform1f(ocean.u("uRadius"), r * dpr);
    gl.bindVertexArray(this.vaos.disc);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    common(land);
    gl.uniform1f(land.u("uLeft"), this.left);
    gl.bindVertexArray(this.vaos.land);
    gl.drawElements(gl.TRIANGLES, this.counts.idx, gl.UNSIGNED_INT, 0);
    common(line);
    gl.uniform2f(line.u("uViewport"), this.gpu.width, this.gpu.height);
    gl.uniform1f(line.u("uZoomInk"), clamp(0.8 + this.zoom * 0.2, 0.9, 1.5) * clamp(r / 300, 0.8, 1.6));
    gl.uniform3f(line.u("uStroke"), ...hex(pal.line));
    gl.bindVertexArray(this.vaos.line);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.counts.seg);
    gl.bindVertexArray(null);
    this.drawOver(t, pal, r);
  }

  private drawUnder(pal: (typeof PALETTE)["paper"], r: number) {
    const key = [this.cx, this.cy, r, this.theme].map((v) => (typeof v === "number" ? v.toFixed(1) : v)).join();
    if (key === this.underKey) return;
    this.underKey = key;
    const x = this.under.getContext("2d")!;
    x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    x.clearRect(0, 0, this.w, this.h);
    if (r > Math.hypot(this.w, this.h)) return;
    drawRosette(x, this.cx, this.cy, r * 1.015, r * 1.145, this.rosette, pal.inks, clamp(r / 520, 0.5, 1));
  }

  private drawOver(t: number, pal: (typeof PALETTE)["paper"], r: number) {
    const x = this.over.getContext("2d")!;
    x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    x.clearRect(0, 0, this.w, this.h);
    const ui = clamp(r / 330, 0.85, 1.5);

    // Rings for countries too small to see
    for (const { c, v } of TINY) {
      const p = this.project(v);
      if (p.z < 0.12) continue;
      const s = this.status.get(c.code), on = c.code === this.hover || c.code === this.selected;
      if (r * Math.sin((c.radius * Math.PI) / 180) > 16 && !on) continue;
      x.globalAlpha = clamp((p.z - 0.12) * 5, 0, 1) * (s || on || this.zoom > 1.6 ? 1 : 0.55);
      x.beginPath();
      x.arc(p.x, p.y, (on ? 5.5 : 3.6) * ui, 0, 7);
      const left = this.leftTarget === 1;
      x.fillStyle = s === "wish" || (left && !s) ? pal.wish : s && !left ? (s === "lived" ? "#d9a63a" : this.theme === "uv" ? "#62f5cf" : "#4aa6c9") : pal.ocean;
      x.fill();
      x.lineWidth = on ? 2 : 1;
      x.strokeStyle = pal.line;
      x.stroke();
    }
    x.globalAlpha = 1;

    for (const route of this.routes) if (route.id !== this.activeRoute) this.drawRoute(x, route, pal, ui, 1, this.activeRoute ? 0.18 : 0.7);
    const active = this.routes.find((q) => q.id === this.activeRoute);
    if (active) this.drawRoute(x, active, pal, ui, this.reduce.matches ? 1 : easeInOut(clamp((t - this.routeT0 - 350) / 2100, 0, 1)), 1);

    if (this.zoom > 1.5 || this.selected) this.drawLabels(x, pal, r);

    if (this.pin) {
      const p = this.project(toVec(this.pin));
      if (!p.hidden) this.dot(x, p.x, p.y, 7 * ui, pal);
    }
    if (this.stamp) {
      const p = this.project(this.stamp.at), k = clamp((t - this.stamp.t0) / 700, 0, 1);
      if (p.z > 0) {
        x.globalAlpha = (1 - k) ** 1.5;
        x.strokeStyle = pal.accent;
        x.lineWidth = lerp(5, 1, k);
        x.beginPath();
        x.arc(p.x, p.y, lerp(8, 74, easeOut(k)), 0, 7);
        x.stroke();
        x.globalAlpha = 1;
      }
    }
  }

  private dot(x: CanvasRenderingContext2D, px: number, py: number, s: number, pal: (typeof PALETTE)["paper"]) {
    x.beginPath();
    x.arc(px, py, s, 0, 7);
    x.fillStyle = pal.accent;
    x.fill();
    x.lineWidth = Math.max(1, s * 0.4);
    x.strokeStyle = pal.halo;
    x.stroke();
  }

  private drawRoute(x: CanvasRenderingContext2D, route: Route, pal: (typeof PALETTE)["paper"], ui: number, progress: number, alpha: number) {
    const pts = route.path.map((p) => toVec([p.lon, p.lat]));
    const legs = pts.slice(1).map((b, i) => ({ a: pts[i], b, w: angle(pts[i], b) }));
    const total = legs.reduce((s, l) => s + l.w, 0);
    let budget = total * progress;
    const main = route.id === this.activeRoute;
    x.save();
    x.globalAlpha = alpha;
    x.strokeStyle = pal.accent;
    x.lineWidth = (main ? 2.2 : 1.3) * ui;
    x.lineCap = "round";
    x.lineJoin = "round";
    if (!main) x.setLineDash([2 * ui, 4 * ui]);
    let reached = 1;
    for (const l of legs) {
      if (budget <= 0) break;
      const upTo = l.w ? clamp(budget / l.w, 0, 1) : 1;
      budget -= l.w;
      if (upTo === 1) reached++;
      const lift = 0.02 + 0.16 * (l.w / Math.PI), n = Math.max(6, Math.ceil(l.w * 60));
      x.beginPath();
      let pen = false;
      for (let i = 0; i <= n; i++) {
        const k = (i / n) * upTo, p = this.project(slerp(l.a, l.b, k), 1 + lift * Math.sin(Math.PI * k));
        if (p.hidden) { pen = false; continue; }
        if (pen) x.lineTo(p.x, p.y);
        else x.moveTo(p.x, p.y);
        pen = true;
      }
      x.stroke();
    }
    x.setLineDash([]);
    pts.forEach((v, i) => {
      if (i >= reached && progress < 1) return;
      const p = this.project(v);
      if (p.z < 0.02) return;
      this.dot(x, p.x, p.y, (main ? 4.4 : 2.6) * ui, pal);
      if (main) this.label(x, route.path[i].name, p.x + 9 * ui, p.y + 4, 13, "left", pal, 600);
    });
    x.restore();
  }

  private label(x: CanvasRenderingContext2D, text: string, px: number, py: number, size: number, align: CanvasTextAlign, pal: (typeof PALETTE)["paper"], weight = 500, family = "Libre Franklin Variable, sans-serif") {
    x.font = `${weight} ${size}px ${family}`;
    x.textAlign = align;
    x.lineJoin = "round";
    x.lineWidth = 4;
    x.strokeStyle = pal.halo;
    x.strokeText(text, px, py);
    x.fillStyle = this.theme === "uv" ? "#e9e6ff" : pal.line;
    x.fillText(text, px, py);
  }

  private drawLabels(x: CanvasRenderingContext2D, pal: (typeof PALETTE)["paper"], r: number) {
    const family = "Bodoni Moda Variable, serif";
    const chosen = COUNTRIES.find((c) => c.code === this.selected);
    const taken: [x: number, y: number, half: number, size: number][] = [];
    for (const c of chosen ? [chosen, ...BY_SIZE.filter((c) => c !== chosen)] : BY_SIZE) {
      const sel = c === chosen;
      const span = 2 * r * Math.sin((Math.min(c.radius, 60) * Math.PI) / 180);
      if (!sel && (this.zoom <= 1.5 || span < 70 || this.activeRoute)) continue;
      const p = this.project(toVec(c.center));
      if (p.z < 0.3) continue;
      const size = clamp(span / 9, 12, 26), text = this.labels(c.code);
      x.font = `600 ${size}px ${family}`;
      if (!sel && x.measureText(text).width > span * 0.95) continue;
      // A selected country too small for its name wears it above, so the ink stays in view.
      const above = c.tiny ? 13 : sel && span < 80 ? span * 0.35 + 8 : 0;
      const half = x.measureText(text).width / 2 + 6, y = above ? p.y - above : p.y + size * 0.35;
      if (taken.some(([tx, ty, th, ts]) => Math.abs(y - ty) < (size + ts) * 0.55 && Math.abs(p.x - tx) < half + th)) continue;
      taken.push([p.x, y, sel ? half * (Math.max(size, 17) / size) * 1.05 : half, size]);
      x.globalAlpha = clamp((p.z - 0.3) * 4, 0, 1);
      this.label(x, text, p.x, y, sel ? Math.max(size, 17) : size, "center", pal, sel ? 700 : 600, family);
      x.globalAlpha = 1;
    }
  }
}
