import { expect, test } from "bun:test";
import { handle } from "../../api/index";
import { after } from "./store";
import { batches, pending } from "./sync";
import type { Data } from "./types";

const at = "2026-01-01T00:00:00.000Z";
const data: Data = {
  countries: { IT: { code: "IT", status: "visited", since: at, updatedAt: at, mustSee: [], highlights: [], notes: "" } },
  trips: { a: { id: "a", title: "", start: "", end: "", companions: "", notes: "", stops: [], updatedAt: at, deleted: true } },
  profile: { name: "", seed: "s", updatedAt: at },
};

test("only what the server lacks is sent, deletions included", () => {
  expect(pending(data, {}).map((c) => `${c.kind}:${c.id}`)).toEqual(["country:IT", "trip:a", "profile:me"]);
  expect(pending(data, { "country:IT": at, "trip:a": "2025-01-01T00:00:00.000Z", "profile:me": at }).map((c) => c.id)).toEqual(["a"]);
});

test("changes are cut by size and count without losing any", () => {
  const all = Array.from({ length: 25 }, (_, i) => ({ kind: "trip" as const, id: `${i}`, data: { updatedAt: at, notes: "ñ".repeat(100) } }));
  expect(batches(all, 1e6, 10).map((b) => b.length)).toEqual([10, 10, 5]);
  expect(batches(all, 700).flat()).toEqual(all);
  expect(batches(all, 1).every((b) => b.length === 1)).toBe(true);
  expect(batches([])).toEqual([[]]);
});

test("an edit is later than the version it replaces, even from a fast clock", () => {
  expect(after({ updatedAt: "2999-01-01T00:00:00.000Z" })).toBe("2999-01-01T00:00:00.001Z");
  expect(Date.parse(after()) - Date.now()).toBeLessThan(50);
});

test("the API refuses other sites, unknown routes and missing sessions", async () => {
  const call = async (method: string, path: string, headers: Record<string, string> = {}) =>
    (await handle(new Request(`https://arreu.test/api/${path}`, { method, headers: { host: "arreu.test", ...headers }, ...(method !== "GET" && { body: "{}" }) }))).status;
  expect(await call("POST", "sync")).toBe(403);
  expect(await call("POST", "sync", { origin: "https://evil.test" })).toBe(403);
  expect(await call("POST", "sync", { origin: "https://arreu.test" })).toBe(401);
  expect(await call("GET", "photo?id=x")).toBe(401);
  expect(await call("GET", "nope")).toBe(404);
});
