import { getCountry } from "../data/countries";
import { Globe } from "../globe/Globe";
import { type LonLat, type Vec3, clamp, easeInOut, easeOut, lerp, toVec } from "../globe/math";
import { DICTS } from "../i18n";
import type { Status, Trip } from "../store/types";
import { PAGE_H, PAGE_W, PER_PAGE, type PassportData, drawIdPage, foil, paper, stampSlots } from "./pages";
import { PAGE_SHEET_W, drawCard, drawSheet } from "./sheet";
import { DISPLAY, MONO, SANS, fit, loadFonts, stampCanvas } from "./stamp";

export const STORY_W = 1080;
export const STORY_H = 1920;
export const VIDEO_SECONDS = 8.4;
const FPS = 30;
const GLOBE = 1080, GLOBE_Y = 610;
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a), 0, 1);

/** Where to look so most of the visited countries are in view. */
export function bestView(codes: string[]): LonLat {
  const vs = codes.map((c) => toVec(getCountry(c)!.center));
  if (!vs.length) return [6, 30];
  // The visited country with the most company nearby, then the middle of that company.
  let best: Vec3[] = [];
  for (const v of vs) {
    const near = vs.filter((o) => v[0] * o[0] + v[1] * o[1] + v[2] * o[2] > 0.45);
    if (near.length > best.length) best = near;
  }
  const m = best.reduce<Vec3>((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
  return [(Math.atan2(m[1], m[0]) * 180) / Math.PI, clamp((Math.atan2(m[2], Math.hypot(m[0], m[1])) * 180) / Math.PI, -35, 42)];
}

/** Draws the shareable story at a moment in time. The still image is its last frame. */
export class Story {
  readonly canvas = document.createElement("canvas");
  private x: CanvasRenderingContext2D;
  private globe = new Globe(null);
  private view: LonLat;
  private codes: string[];
  private idPage: HTMLCanvasElement | null = null;
  private spread = document.createElement("canvas");
  private picks: PassportData["stamps"];

  private constructor(private d: PassportData, statuses: Map<string, Status>) {
    this.canvas.width = STORY_W;
    this.canvas.height = STORY_H;
    this.x = this.canvas.getContext("2d")!;
    this.spread.width = PAGE_W * 2;
    this.spread.height = PAGE_H;
    this.codes = d.stamps.map((s) => s.code);
    this.view = bestView(this.codes);
    // The latest trips tell more than undated marks, so those only fill the gaps.
    const dated = d.stamps.filter((s) => s.dated).slice(-PER_PAGE * 2);
    this.picks = [...dated, ...d.stamps.filter((s) => !s.dated).slice(0, PER_PAGE * 2 - dated.length)];
    this.globe.setTheme(d.uv ? "uv" : "paper");
    this.globe.setIdentity(d.seed, d.stats.been.length);
    this.globe.setStatuses(new Map([...statuses].filter(([, s]) => s !== "wish")), false);
    for (const s of this.picks) this.stamp(s); // drawn before the first frame
    if (d.stamps.length <= PER_PAGE) {
      this.idPage = document.createElement("canvas");
      this.idPage.width = PAGE_W;
      this.idPage.height = PAGE_H;
      drawIdPage(this.idPage.getContext("2d")!, d);
    }
  }

  static async create(d: PassportData, statuses: Map<string, Status>) {
    await loadFonts();
    const s = new Story(d, statuses);
    await s.globe.init();
    s.globe.resize(GLOBE, GLOBE, 1);
    return s;
  }

  private stamp(s: PassportData["stamps"][number]) {
    const { lang, seed, uv } = this.d;
    return stampCanvas({ country: getCountry(s.code)!, date: s.date, lang, seed }, 260, uv);
  }

  destroy() { this.globe.destroy(); }

  draw(t: number) {
    const { x, d } = this, T = DICTS[d.lang], uv = d.uv;
    const ink = uv ? "#e3e2ff" : "#123c4a";
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalCompositeOperation = "source-over";
    x.globalAlpha = 1;
    x.drawImage(paper(STORY_W, STORY_H, d.seed, d.stats.been.length, uv, 0, null), 0, 0);

    // Globe, spinning into place while the ink arrives
    const spin = easeOut(seg(t, 0, 4.2));
    this.globe.center = [this.view[0] - 220 * (1 - spin), lerp(12, this.view[1], spin)];
    const n = this.codes.length, gap = Math.min(0.28, 2.6 / Math.max(1, n));
    let shown = 0;
    this.codes.forEach((c, i) => {
      const k = seg(t, 0.5 + i * gap, 1.3 + i * gap);
      if (k > 0.15 && d.stats.been.includes(c)) shown++;
      this.globe.setReveal(c, k);
    });
    this.globe.renderOnce();
    const s = 0.94;
    for (const layer of [this.globe.under, this.globe.gpu, this.globe.over])
      x.drawImage(layer, (STORY_W - GLOBE * s) / 2, GLOBE_Y - (GLOBE * s) / 2, GLOBE * s, GLOBE * s);

    // Header
    x.fillStyle = ink;
    x.textBaseline = "alphabetic";
    x.textAlign = "left";
    x.font = `600 54px ${DISPLAY}`;
    x.fillText("Arreu", 64, 110);
    if (d.name) {
      x.textAlign = "right";
      fit(x, d.name, 640, 54, (z) => `500 ${z}px ${DISPLAY}`);
      x.fillText(d.name, STORY_W - 64, 110);
    }

    // Count
    x.textAlign = "left";
    x.font = `600 270px ${DISPLAY}`;
    const num = String(shown), w = x.measureText(num).width;
    x.lineJoin = "round";
    x.lineWidth = 26;
    x.strokeStyle = uv ? "#150f44" : "#e3e9f1";
    x.strokeText(num, 56, 1246);
    x.fillText(num, 56, 1246);
    x.lineWidth = 14;
    const line = (text: string, y: number, size: number, weight: number) => {
      fit(x, text, STORY_W - 64 - (84 + w), size, (z) => `${weight} ${z}px ${SANS}`);
      x.strokeText(text, 84 + w, y);
      x.fillText(text, 84 + w, y);
    };
    line(T.countOf(shown, d.stats.total).replace(/^\d+\s/, ""), 1188, 46, 600);
    line(T.percent(Math.round((shown / d.stats.total) * 100)) + (d.stats.territories.length ? `, ${T.territories(d.stats.territories.length)}` : ""), 1244, 38, 450);

    // Passport
    const rise = easeOut(seg(t, 3.7, 4.6));
    if (rise > 0) this.drawBooklet(t, lerp(STORY_H + 460, 1574, rise), lerp(-0.12, -0.035, rise));
    const more = d.stamps.length - this.picks.length;
    x.fillStyle = ink;
    x.font = `27px ${MONO}`;
    x.textAlign = "right";
    if (more > 0 && rise === 1) x.fillText(T.doc.more(more), STORY_W - 64, 1896);
    x.textAlign = "left";
    x.fillText(location.host, 64, 1896);
  }

  private drawBooklet(t: number, cy: number, rot: number) {
    const { x } = this, s = 0.62, w = PAGE_W * s, h = PAGE_H * s;
    x.save();
    x.translate(STORY_W / 2, cy);
    x.rotate(rot);
    x.save();
    x.shadowColor = "rgba(8,24,40,.38)";
    x.shadowBlur = 46;
    x.shadowOffsetY = 22;
    x.fillStyle = "#0f3341";
    x.beginPath();
    x.roundRect(-w - 10, -h / 2 - 10, w * 2 + 20, h + 20, 18);
    x.fill();
    x.restore();
    this.drawSpread(t);
    x.beginPath();
    x.roundRect(-w, -h / 2, w * 2, h, 10);
    x.clip();
    x.drawImage(this.spread, -w, -h / 2, w * 2, h);
    x.restore();
  }

  /**
   * The open pages, flat on their own canvas. Blending the stamps straight onto the tilted, clipped booklet
   * makes Chromium drop some of them on certain GPUs.
   */
  private drawSpread(t: number) {
    const d = this.d, x = this.spread.getContext("2d")!;
    const left = this.idPage ? [] : this.picks.slice(0, PER_PAGE), right = this.idPage ? this.picks : this.picks.slice(PER_PAGE);
    [left, right].forEach((items, side) => {
      const x0 = side * PAGE_W;
      x.drawImage(!side && this.idPage ? this.idPage : paper(PAGE_W, PAGE_H, d.seed, d.stats.been.length, d.uv, side, [0.5, 0.5, 0.5]), x0, 0);
      const slots = stampSlots(d.seed, 40 + side);
      x.globalCompositeOperation = d.uv ? "screen" : "multiply";
      items.forEach((it, i) => {
        const order = side * left.length + i, k = seg(t, 4.5 + order * 0.2, 4.72 + order * 0.2);
        if (k <= 0) return;
        const p = slots[i], z = lerp(2.1, 1, easeOut(k));
        x.save();
        x.globalAlpha = k;
        x.translate(x0 + p.x, p.y);
        x.rotate(p.rot);
        x.scale(z, z);
        x.drawImage(this.stamp(it), -p.size / 2, -p.size / 2, p.size, p.size);
        x.restore();
      });
      x.globalCompositeOperation = "source-over";
    });
    const g = x.createLinearGradient(PAGE_W - 90, 0, PAGE_W + 90, 0);
    g.addColorStop(0, "rgba(10,30,50,0)");
    g.addColorStop(0.5, "rgba(10,30,50,.3)");
    g.addColorStop(1, "rgba(10,30,50,0)");
    x.fillStyle = g;
    x.fillRect(PAGE_W - 90, 0, 180, PAGE_H);
    // Foil sweep
    x.save();
    x.globalCompositeOperation = "soft-light";
    x.globalAlpha = 0.55;
    x.fillStyle = foil(x, PAGE_W * 2, PAGE_H, easeInOut(seg(t, 4.4, VIDEO_SECONDS)) * 0.8 - 0.4);
    x.fillRect(0, 0, PAGE_W * 2, PAGE_H);
    x.restore();
  }
}

const blobOf = (c: HTMLCanvasElement, type: string, quality = 0.92) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error(type))), type, quality));

export async function makeImage(d: PassportData, statuses: Map<string, Status>): Promise<File> {
  const story = await Story.create(d, statuses);
  try {
    story.draw(VIDEO_SECONDS);
    return new File([await blobOf(story.canvas, "image/png")], "arreu.png", { type: "image/png" });
  } finally {
    story.destroy();
  }
}

/** The whole passport on one sheet, with every stamp and every trip. */
export async function makeSheet(d: PassportData, trips: Trip[]): Promise<File> {
  await loadFonts();
  const canvas = document.createElement("canvas");
  drawSheet(canvas, d, trips);
  // As a PNG it would go over the 5 MB that X takes.
  return new File([await blobOf(canvas, "image/jpeg")], "arreu-passport.jpg", { type: "image/jpeg" });
}

/** The two images of the public page: the passport itself and the preview for chats. */
export async function makePublic(d: PassportData, trips: Trip[]) {
  await loadFonts();
  const card = document.createElement("canvas"), sheet = document.createElement("canvas");
  drawCard(card, d);
  drawSheet(sheet, d, trips, PAGE_SHEET_W);
  // WhatsApp skips heavy previews, and the server takes 4 MB in all.
  const cover = await blobOf(card, "image/jpeg", 0.8);
  let passport = await blobOf(sheet, "image/jpeg", 0.88);
  for (const q of [0.7, 0.5, 0.3]) if (passport.size > 3_400_000) passport = await blobOf(sheet, "image/jpeg", q);
  return { cover, passport };
}

const loadEncoder = () => import("mediabunny");

/** WhatsApp only plays H.264 in MP4, so nothing else counts as supported. */
export async function canMakeVideo() {
  if (!("VideoEncoder" in globalThis)) return false;
  try {
    const { canEncodeVideo } = await loadEncoder();
    return await canEncodeVideo("avc", { width: STORY_W, height: STORY_H });
  } catch {
    return false;
  }
}

export async function makeVideo(d: PassportData, statuses: Map<string, Status>, onProgress: (p: number) => void, signal: AbortSignal): Promise<File> {
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output } = await loadEncoder();
  const story = await Story.create(d, statuses);
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  try {
    const source = new CanvasSource(story.canvas, { codec: "avc", bitrate: 7_000_000 });
    output.addVideoTrack(source, { frameRate: FPS });
    await output.start();
    const frames = Math.round(VIDEO_SECONDS * FPS);
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      story.draw((i + 1) / FPS);
      await source.add(i / FPS, 1 / FPS);
      if (i % 6 === 0) {
        onProgress(Math.round((i / frames) * 100));
        await new Promise((r) => setTimeout(r)); // let the page breathe
      }
    }
    await output.finalize();
    return new File([target.buffer!], "arreu.mp4", { type: "video/mp4" });
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally {
    story.destroy();
  }
}
