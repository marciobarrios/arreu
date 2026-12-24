import type { Lang } from "../data/countries";

export type Status = "visited" | "lived" | "wish";
export type Again = "yes" | "maybe" | "no";

/**
 * Every record carries `updatedAt`, and deletions stay as tombstones (`deleted`),
 * so two copies can be merged by "last write wins". Import uses it today; a sync backend can use it later.
 */
export interface Synced { updatedAt: string; deleted?: boolean }

export interface CountryRecord extends Synced {
  code: string;
  status: Status;
  /** When the country was marked; used for the stamp if there is no dated trip. */
  since: string;
  rating?: number;
  again?: Again;
  mustSee: string[];
  highlights: string[];
  notes: string;
  photo?: string;
}

export interface Place { name: string; cc: string; lon: number; lat: number }

export interface Trip extends Synced {
  id: string;
  title: string;
  /** YYYY-MM-DD, or empty. */
  start: string;
  end: string;
  companions: string;
  notes: string;
  stops: Place[];
}

export interface Profile extends Synced {
  name: string;
  home?: Place;
  /** Seeds the passport number and the guilloche. */
  seed: string;
}

export interface Photo extends Synced { id: string; blob: Blob }

export interface Settings { lang: Lang; theme: "paper" | "uv" }

export interface Data {
  countries: Record<string, CountryRecord>;
  trips: Record<string, Trip>;
  profile: Profile;
}
