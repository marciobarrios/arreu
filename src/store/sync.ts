import { useSyncExternalStore } from "react";
import { open } from "./db";
import { eraseAll, getState, receive, saveAccount, whenSaved } from "./store";
import { parseCountry, parseProfile, parseTrip } from "./transfer";
import type { Account, CountryRecord, Data, Trip } from "./types";

export type SyncStatus = "idle" | "busy" | "offline" | "error";
export class ApiError extends Error {
  constructor(readonly code: string, readonly status = 0) { super(code); }
}

interface Change { kind: "country" | "trip" | "profile"; id: string; data: { updatedAt: string } }
interface Reply { rev: number; more: boolean; email: string; records: { kind: string; id: string; data: unknown }[] }

let status: SyncStatus = "idle";
const listeners = new Set<() => void>();
const setStatus = (s: SyncStatus) => { status = s; for (const l of listeners) l(); };
export const useSyncStatus = () => useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l); }, () => status);

async function api(method: string, path: string, body?: unknown): Promise<any> {
  const raw = body instanceof Blob || body instanceof FormData;
  let r: Response;
  try {
    r = await fetch(`/api/${path}`, {
      method, ...(method !== "GET" && { body: raw ? body : JSON.stringify(body ?? {}) }),
      // The browser writes the type of a form itself, with its boundary.
      headers: body instanceof FormData ? {} : { "content-type": body instanceof Blob ? body.type : "application/json" },
    });
  } catch {
    throw new ApiError("offline");
  }
  const reply = await r.json().catch(() => null);
  if (!r.ok || !reply) throw new ApiError(reply?.error ?? "failed", r.status);
  return reply;
}

// ------------------------------------------------------------ what to send

/** Everything the server doesn't have in its current version. */
export function pending(data: Data, known: Account["known"]): Change[] {
  const all: Change[] = [
    ...Object.values(data.countries).map((c) => ({ kind: "country" as const, id: c.code, data: c })),
    ...Object.values(data.trips).map((t) => ({ kind: "trip" as const, id: t.id, data: t })),
    { kind: "profile", id: "me", data: data.profile },
  ];
  return all.filter((c) => known[`${c.kind}:${c.id}`] !== c.data.updatedAt);
}

/** Cuts the changes into requests the server accepts. */
export function batches(changes: Change[], maxBytes = 2_000_000, maxCount = 400): Change[][] {
  const out: Change[][] = [[]];
  let size = 0;
  for (const c of changes) {
    const n = new Blob([JSON.stringify(c)]).size;
    if (out.at(-1)!.length && (size + n > maxBytes || out.at(-1)!.length >= maxCount)) { out.push([]); size = 0; }
    out.at(-1)!.push(c);
    size += n;
  }
  return out;
}

async function sendPhotos(account: Account) {
  const db = await open(), sent = new Set(account.photos);
  for (const c of Object.values(getState().countries)) {
    if (!c.photo || c.deleted || sent.has(c.photo)) continue;
    const photo = await db.get("photos", c.photo);
    if (!photo) continue;
    try {
      await api("PUT", `photo?id=${encodeURIComponent(c.photo)}`, photo.blob);
      sent.add(c.photo);
    } catch (e) {
      // One bad photo must not hold back the rest; no session or no network does.
      if (!(e instanceof ApiError) || ![409, 413, 415].includes(e.status)) throw e;
      console.error("Photo not synced", c.code, e.code);
    }
  }
  return [...sent];
}

// ------------------------------------------------------------ sync

async function run() {
  const start = getState().account;
  if (!start || start.expired) return;
  let account: Account = { ...start, photos: await sendPhotos(start) };
  const queue = batches(pending(getState(), account.known));
  for (let more = true; more || queue.length; ) {
    const reply: Reply = await api("POST", "sync", { since: account.since, changes: queue.shift() ?? [] });
    const known = { ...account.known };
    const countries: CountryRecord[] = [], trips: Trip[] = [];
    let profile = null;
    for (const r of reply.records) {
      const x = r.kind === "country" ? parseCountry(r.data) : r.kind === "trip" ? parseTrip(r.data) : parseProfile(r.data);
      if (!x) continue;
      known[`${r.kind}:${r.id}`] = x.updatedAt;
      if (r.kind === "country") countries.push(x as CountryRecord);
      else if (r.kind === "trip") trips.push(x as Trip);
      else profile = parseProfile(r.data);
    }
    more = reply.more;
    account = { ...account, known, since: reply.rev, email: reply.email, syncedAt: new Date().toISOString() };
    if (getState().account?.id !== account.id) return; // signed out meanwhile, in this tab or another
    await receive({ countries, trips, profile }, account);
  }
}

let running: Promise<void> | null = null, again = false;
/** Resolves when this browser and the account hold the same data; rejects with an `ApiError` if that was not possible. */
export function sync(): Promise<void> {
  if (running) { again = true; return running; }
  setStatus("busy");
  // The lock keeps two tabs from syncing at once.
  running = (async () => {
    do {
      again = false;
      await (navigator.locks ? navigator.locks.request("arreu-sync", run) : run());
    } while (again);
  })().then(() => setStatus("idle"), async (e) => {
    const account = getState().account;
    if (e instanceof ApiError && e.status === 401 && account) await saveAccount({ ...account, expired: true });
    else console.error("Sync failed", e);
    setStatus(e instanceof ApiError && e.code === "offline" ? "offline" : "error");
    throw e;
  }).finally(() => (running = null));
  return running;
}

let timer: ReturnType<typeof setTimeout> | undefined;
const syncSoon = (ms: number) => {
  if (!getState().account || getState().account!.expired) return;
  clearTimeout(timer);
  timer = setTimeout(() => void sync().catch(() => {}), ms);
};

/** Syncs on opening, after each change, on coming back to the tab and on getting the network back. */
export function startSync() {
  whenSaved(() => syncSoon(2000));
  const wake = () => { if (document.visibilityState === "visible") syncSoon(300); };
  document.addEventListener("visibilitychange", wake);
  addEventListener("online", wake);
  syncSoon(0);
}

// ------------------------------------------------------------ account

export const sendCode = (email: string) => api("POST", "code", { email, lang: getState().settings.lang });

export async function signIn(email: string, code: string) {
  const user: { id: string; email: string } = await api("POST", "verify", { email, code });
  const old = getState().account;
  if (old && old.id !== user.id) {
    // The data here belongs to someone else: mixing it into this account can't be undone.
    await api("POST", "sign-out").catch(() => {});
    throw new ApiError("other-account");
  }
  await saveAccount(old ? { ...old, email: user.email, expired: false } : { ...user, since: 0, known: {}, photos: [] });
  await sync().catch(() => {}); // the status line tells
}

/** Sends what is left and then removes the data from this browser. It stays in the account. */
export async function signOut() {
  await sync();
  await api("POST", "sign-out");
  await eraseAll();
}

/** Deletes the account and its copy of the data. This browser keeps its own. */
export async function deleteAccount() {
  await api("DELETE", "account");
  await saveAccount(null);
}

// ------------------------------------------------------------ shared passport

export interface Shared { token: string; updatedAt: string }

async function shareApi(method: string, body?: FormData): Promise<Shared | null> {
  try {
    return (await api(method, "share", body)).share ?? null;
  } catch (e) {
    // Syncing notices that the session has ended and asks to sign in again.
    if (e instanceof ApiError && e.status === 401) await sync().catch(() => {});
    throw e;
  }
}
export const getShared = () => shareApi("GET");
export const unpublish = () => shareApi("DELETE");
export function publish(p: { name: string; been: number; lang: string; cover: Blob; passport: Blob }) {
  const f = new FormData();
  for (const [k, v] of Object.entries(p)) f.set(k, v instanceof Blob ? v : String(v));
  return shareApi("PUT", f);
}
