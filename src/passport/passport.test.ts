import { expect, test } from "bun:test";
import { rotate, toVec, unproject } from "../globe/math";
import { computeStats } from "../store/derive";
import { PAGE_H, PAGE_W, type PassportData, mrz, pageList, stampSlots } from "./pages";
import { PAGE_SHEET_W, SHEET_W, routeText, sheetLayout } from "./sheet";
import { stampDate } from "./stamp";

const stats = computeStats({ countries: {}, trips: {}, profile: { name: "", seed: "s", updatedAt: "" } });
const passport = (n: number): PassportData => ({ seed: "s", name: "", number: "AR000001", home: "", issued: "", lang: "ca", uv: false, stats, stamps: Array.from({ length: n }, () => ({ code: "ES", date: "", dated: false })) });

test("the machine readable zone is always two lines of 36", () => {
  for (const name of ["", "Júlia Serra i Puig", "X".repeat(80), "李小龙", "O'Brien-Åse"])
    for (const line of mrz({ name, number: "AR000001", stats })) expect(line).toMatch(/^[A-Z0-9<]{36}$/);
  expect(mrz({ name: "Júlia Serra", number: "AR000001", stats })[0]).toStartWith("P<ARRSERRA<<JULIA<");
});

test("the booklet closes: an even number of pages with room for every stamp", () => {
  for (const n of [0, 1, 6, 7, 13, 40, 195]) {
    const pages = pageList(passport(n));
    expect(pages.length % 2).toBe(0);
    expect(pages.filter((p) => p.kind === "stamps").length * 6).toBeGreaterThanOrEqual(n);
    expect(pages.at(-1)!.kind).toBe("back");
  }
});

test("stamps stay on the paper and in the same place", () => {
  for (let page = 0; page < 40; page++)
    for (const s of stampSlots("seed", page)) {
      expect(s.x > 100 && s.x < PAGE_W - 100 && s.y > 100 && s.y < PAGE_H - 100).toBe(true);
    }
  expect(stampSlots("a", 1)).toEqual(stampSlots("a", 1));
});

test("stamp dates put the day first", () => {
  expect(stampDate("2025-04-05")).toBe("05.04.2025");
  expect(stampDate(null)).toBe("ARREU");
});

test("tapping the globe gives back the point that was drawn there", () => {
  for (const at of [[2, 41], [-70, -33], [179, 10]] as [number, number][]) {
    const view: [number, number] = [at[0] - 30, at[1] / 2];
    const [x, y] = rotate(toVec(at), view), back = unproject(x, y, view)!;
    expect(back[0]).toBeCloseTo(at[0], 5);
    expect(back[1]).toBeCloseTo(at[1], 5);
  }
  expect(unproject(1, 1, [0, 0])).toBeNull();
});

test("the full passport has room for every stamp and trip, within what an iPhone can draw", () => {
  for (const [n, width] of [0, 1, 4, 30, 90, 250].flatMap((n) => [[n, SHEET_W], [n, PAGE_SHEET_W]]))
    for (const trips of [0, 1, 6, 40, 600]) {
      const l = sheetLayout(n, trips, width);
      expect(l.tripsY).toBeGreaterThanOrEqual(Math.ceil(n / l.cols) * l.cell);
      expect(l.tripCols * l.tripRows).toBeGreaterThanOrEqual(trips);
      expect(width * l.scale * l.height * l.scale).toBeLessThanOrEqual(16_000_001);
    }
});

test("a route names each place once in a row", () => {
  const stops = ["Oslo", "Oslo", "Bergen", "Oslo"].map((name) => ({ name, cc: "NO", lon: 0, lat: 0 }));
  expect(routeText({ stops })).toBe("Oslo – Bergen – Oslo");
});
