import { useSyncExternalStore } from "react";
import { getCountry } from "../data/countries";
import { ACCOUNT, PROFILE, open } from "./db";
import { isPast } from "./derive";
import { type Backup, detectLang, mergeBackup } from "./transfer";
import type { Account, CountryRecord, Data, Photo, Profile, Settings, Status, Trip } from "./types";

export interface State extends Data {
  settings: Settings;
  ready: boolean;
  /** Set when the browser refuses to save (private mode, full disk). */
  saveError: boolean;
  account: Account | null;
}

const SETTINGS_KEY = "arreu:settings";
const now = () => new Date().toISOString();
/** Always later than the version it replaces, so an edit wins even if that one came from a device with a fast clock. */
export const after = (prev?: { updatedAt: string }) => new Date(Math.max(Date.now(), prev ? Date.parse(prev.updatedAt) + 1 : 0)).toISOString();

function loadSettings(): Settings {
  const fallback: Settings = { lang: detectLang(navigator.languages ?? [navigator.language]), theme: "paper" };
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
    return {
      lang: ["ca", "es", "en"].includes(saved.lang) ? saved.lang : fallback.lang,
      theme: saved.theme === "uv" ? "uv" : "paper",
    };
  } catch {
    return fallback;
  }
}

let state: State = {
  countries: {}, trips: {},
  profile: { name: "", seed: crypto.randomUUID(), updatedAt: new Date(0).toISOString() },
  settings: loadSettings(), ready: false, saveError: false, account: null,
};
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
export const getState = () => state;
export const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** Selectors must return a stable reference for unchanged state. */
export const useStore = <T,>(select: (s: State) => T): T => useSyncExternalStore(subscribe, () => select(state));

// ------------------------------------------------------------ persistence

const channel = "BroadcastChannel" in globalThis ? new BroadcastChannel("arreu") : null;
if (channel) channel.onmessage = () => void load();

let persisted = false;
let onSave = () => {};
/** Called after each change made in this browser. */
export const whenSaved = (f: () => void) => void (onSave = f);

async function save(write: (db: Awaited<ReturnType<typeof open>>) => Promise<unknown>) {
  try {
    await write(await open());
    if (state.saveError) set({ saveError: false });
    channel?.postMessage("changed");
    onSave();
    if (!persisted) {
      persisted = true;
      void navigator.storage?.persist?.();
    }
  } catch (e) {
    console.error("Could not save", e);
    set({ saveError: true });
  }
}

export async function load() {
  try {
    const db = await open();
    const [countries, trips, profile, account] = await Promise.all([db.getAll("countries"), db.getAll("trips"), db.get("meta", PROFILE) as Promise<Profile | undefined>, db.get("meta", ACCOUNT) as Promise<Account | undefined>]);
    set({
      countries: Object.fromEntries(countries.map((c) => [c.code, c])),
      trips: Object.fromEntries(trips.map((t) => [t.id, t])),
      profile: profile ?? state.profile,
      account: account ?? null,
      ready: true,
    });
    if (!profile) await db.put("meta", state.profile, PROFILE);
  } catch (e) {
    console.error("Could not open the database", e);
    set({ ready: true, saveError: true });
  }
}

// ------------------------------------------------------------ actions

export function setSettings(patch: Partial<Settings>) {
  const settings = { ...state.settings, ...patch };
  set({ settings });
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch { /* the choice still applies to this visit */ }
}

function putCountry(record: CountryRecord) {
  set({ countries: { ...state.countries, [record.code]: record } });
  void save((db) => db.put("countries", record));
}

export const liveRecord = (code: string): CountryRecord | undefined => {
  const r = state.countries[code];
  return r && !r.deleted ? r : undefined;
};

/** Sets a status, or clears the country with `null`. Details survive a clear, so an accidental tap is reversible. */
export function setStatus(code: string, status: Status | null) {
  if (!getCountry(code)) return;
  const prev = state.countries[code];
  const t = after(prev);
  if (!status) {
    if (prev && !prev.deleted) putCountry({ ...prev, deleted: true, updatedAt: t });
    return;
  }
  const fresh = !prev || prev.deleted || prev.status === "wish";
  const { deleted: _, ...base } = prev ?? { code, mustSee: [], highlights: [], notes: "", since: t, status };
  putCountry({ ...base, code, status, since: fresh ? t : base.since, updatedAt: t });
}

export function updateCountry(code: string, patch: Partial<CountryRecord>) {
  const prev = liveRecord(code);
  if (prev) putCountry({ ...prev, ...patch, updatedAt: after(prev) });
}

export function saveTrip(trip: Omit<Trip, "updatedAt">) {
  const t: Trip = { ...trip, updatedAt: after(state.trips[trip.id]) };
  set({ trips: { ...state.trips, [t.id]: t } });
  void save((db) => db.put("trips", t));
  // A past trip means you have been there; a future one, that you want to.
  for (const code of new Set(t.stops.map((s) => s.cc))) {
    const r = liveRecord(code);
    if (isPast(t)) {
      if (!r || r.status === "wish") setStatus(code, "visited");
    } else if (!r) setStatus(code, "wish");
  }
}

export function setTripDeleted(id: string, deleted: boolean) {
  const prev = state.trips[id];
  if (!prev) return;
  const { deleted: _, ...rest } = prev;
  const t: Trip = { ...rest, ...(deleted && { deleted: true }), updatedAt: after(prev) };
  set({ trips: { ...state.trips, [id]: t } });
  void save((db) => db.put("trips", t));
}

export function updateProfile(patch: Partial<Profile>) {
  const profile = { ...state.profile, ...patch, updatedAt: after(state.profile) };
  set({ profile });
  void save((db) => db.put("meta", profile, PROFILE));
}

export async function setPhoto(code: string, file: Blob | null) {
  const old = liveRecord(code)?.photo;
  if (!file) {
    updateCountry(code, { photo: undefined });
    if (old) await save((db) => db.delete("photos", old));
    return;
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  // Re-encoding also drops EXIF data such as the GPS position.
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  if (!blob) throw new Error("Could not encode the photo");
  const photo: Photo = { id: crypto.randomUUID(), blob, updatedAt: now() };
  await save(async (db) => {
    await db.put("photos", photo);
    if (old) await db.delete("photos", old);
  });
  updateCountry(code, { photo: photo.id });
}

/** The photo in this browser, or the account's copy, which is kept here from then on. */
export async function getPhoto(id: string) {
  const db = await open(), mine = (await db.get("photos", id))?.blob;
  if (mine || !state.account || state.account.expired) return mine;
  const r = await fetch(`/api/photo?id=${encodeURIComponent(id)}`);
  if (!r.ok) return undefined;
  const blob = await r.blob();
  await db.put("photos", { id, blob, updatedAt: now() });
  return blob;
}

// ------------------------------------------------------------ backup

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

export async function exportBackup(): Promise<Blob> {
  if (state.account) await Promise.allSettled(Object.values(state.countries).map((c) => c.photo && getPhoto(c.photo)));
  const stored = await (await open()).getAll("photos");
  const photos = await Promise.all(stored.map(async ({ blob, ...rest }) => ({ ...rest, data: await toDataUrl(blob) })));
  const backup: Backup = {
    app: "arreu", version: 1, exportedAt: now(),
    countries: Object.values(state.countries), trips: Object.values(state.trips), profile: state.profile, photos,
  };
  return new Blob([JSON.stringify(backup)], { type: "application/json" });
}

export async function importBackup(backup: Backup) {
  const { data, changed } = mergeBackup(state, backup);
  const photos: Photo[] = await Promise.all(
    backup.photos.map(async ({ data: url, ...rest }) => ({ ...rest, blob: await (await fetch(url)).blob() })),
  );
  set(data);
  await save(async (db) => {
    const tx = db.transaction(["countries", "trips", "photos", "meta"], "readwrite");
    for (const c of changed.countries) void tx.objectStore("countries").put(c);
    for (const t of changed.trips) void tx.objectStore("trips").put(t);
    for (const p of photos) void tx.objectStore("photos").put(p);
    if (changed.profile) void tx.objectStore("meta").put(changed.profile, PROFILE);
    await tx.done;
  });
  return changed.countries.length + changed.trips.length;
}

export async function eraseAll() {
  const profile: Profile = { name: "", seed: crypto.randomUUID(), updatedAt: new Date(0).toISOString() };
  set({ countries: {}, trips: {}, profile, account: null });
  await save(async (db) => {
    const tx = db.transaction(["countries", "trips", "photos", "meta"], "readwrite");
    void tx.objectStore("meta").delete(ACCOUNT);
    void tx.objectStore("countries").clear();
    void tx.objectStore("trips").clear();
    void tx.objectStore("photos").clear();
    void tx.objectStore("meta").put(profile, PROFILE);
    await tx.done;
  });
}

// ------------------------------------------------------------ account

export async function saveAccount(account: Account | null) {
  set({ account });
  const db = await open();
  if (account) await db.put("meta", account, ACCOUNT);
  else await db.delete("meta", ACCOUNT);
  channel?.postMessage("changed");
}

export interface Incoming { countries: CountryRecord[]; trips: Trip[]; profile: Profile | null }

/** Stores what the server sent together with the new account state. On a tie the server's version stays, so every device agrees. */
export async function receive({ countries, trips, profile }: Incoming, account: Account) {
  const wins = (theirs: { updatedAt: string }, mine?: { updatedAt: string }) => !mine || theirs.updatedAt >= mine.updatedAt;
  const db = await open(), tx = db.transaction(["countries", "trips", "photos", "meta"], "readwrite");
  for (const c of countries) {
    const mine = await tx.objectStore("countries").get(c.code);
    if (!wins(c, mine)) continue;
    if (mine?.photo && mine.photo !== c.photo) void tx.objectStore("photos").delete(mine.photo);
    void tx.objectStore("countries").put(c);
  }
  for (const t of trips) if (wins(t, await tx.objectStore("trips").get(t.id))) void tx.objectStore("trips").put(t);
  if (profile?.seed && wins(profile, (await tx.objectStore("meta").get(PROFILE)) as Profile | undefined)) void tx.objectStore("meta").put(profile, PROFILE);
  void tx.objectStore("meta").put(account, ACCOUNT);
  await tx.done;
  // Merged against what is on screen now, which may be newer than what we just read.
  set({
    countries: { ...state.countries, ...Object.fromEntries(countries.filter((c) => wins(c, state.countries[c.code])).map((c) => [c.code, c])) },
    trips: { ...state.trips, ...Object.fromEntries(trips.filter((t) => wins(t, state.trips[t.id])).map((t) => [t.id, t])) },
    profile: profile?.seed && wins(profile, state.profile) ? profile : state.profile,
    account,
  });
  channel?.postMessage("changed");
}
