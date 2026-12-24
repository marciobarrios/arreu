import { useSyncExternalStore } from "react";

export type View = "globe" | "countries" | "trips" | "passport";
export type Detail = { type: "country"; id: string } | { type: "trip"; id: string } | { type: "edit"; id: string; with?: string } | null;
export interface Route { view: View; detail: Detail }

const VIEWS: View[] = ["globe", "countries", "trips", "passport"];

export function parse(hash: string): Route {
  const [view, type, id, extra] = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const v = VIEWS.includes(view as View) ? (view as View) : "globe";
  if (type === "country" && id) return { view: v, detail: { type, id } };
  if (type === "trip" && id) return { view: v, detail: { type, id } };
  if (type === "edit" && id) return { view: v, detail: { type, id, ...(extra && { with: extra }) } };
  return { view: v, detail: null };
}

const format = (r: Route) =>
  `#/${[r.view, r.detail?.type, r.detail?.id, r.detail?.type === "edit" ? r.detail.with : undefined].filter(Boolean).map((s) => encodeURIComponent(s!)).join("/")}`;

let current = parse(location.hash);
const listeners = new Set<() => void>();
const sync = () => {
  current = parse(location.hash);
  for (const l of listeners) l();
};
addEventListener("popstate", sync);
addEventListener("hashchange", sync);

/** Swapping one detail for another, or closing it, replaces the entry so Back leaves in one step. */
export function go(patch: Partial<Route>) {
  const next = { ...current, ...patch }, url = format(next);
  if (url === format(current)) return;
  const replace = !!current.detail && ("detail" in patch);
  history[replace ? "replaceState" : "pushState"](null, "", url);
  sync();
}
export const useRoute = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => current);

const wide = matchMedia("(min-width: 960px)");
export const useWide = () => useSyncExternalStore((l) => (wide.addEventListener("change", l), () => wide.removeEventListener("change", l)), () => wide.matches);
