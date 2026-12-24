import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Account, CountryRecord, Photo, Profile, Trip } from "./types";

interface Schema extends DBSchema {
  countries: { key: string; value: CountryRecord };
  trips: { key: string; value: Trip };
  photos: { key: string; value: Photo };
  meta: { key: string; value: Profile | Account };
}

let db: Promise<IDBPDatabase<Schema>> | null = null;

/** The two things kept in `meta`. */
export const PROFILE = "profile", ACCOUNT = "account";

export const open = () =>
  (db ??= openDB<Schema>("arreu", 1, {
    upgrade(d) {
      d.createObjectStore("countries", { keyPath: "code" });
      d.createObjectStore("trips", { keyPath: "id" });
      d.createObjectStore("photos", { keyPath: "id" });
      d.createObjectStore("meta");
    },
  }).catch((e) => {
    db = null;
    throw e;
  }));
