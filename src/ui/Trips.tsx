import { useState } from "react";
import { countryName, flag, getCountry } from "../data/countries";
import { formatDate, formatKm, useLang, useT } from "../i18n";
import { distanceKm, liveTrips, tripPath } from "../store/derive";
import { saveTrip, setTripDeleted, useStore } from "../store/store";
import type { Place, Trip } from "../store/types";
import { Field, PlaceSearch } from "./fields";
import { Icon } from "./icons";
import { go } from "./nav";
import { showToast } from "./toast";

export function Trips() {
  const t = useT(), lang = useLang(), data = useStore((s) => s), trips = liveTrips(data);
  const years = Map.groupBy(trips, (x) => x.start.slice(0, 4) || t.noDate);
  return (
    <div className="trips">
      <button className="button" onClick={() => go({ detail: { type: "edit", id: "new" } })}><Icon name="plus" />{t.newTrip}</button>
      {!trips.length && <p className="empty">{t.tripsEmpty}</p>}
      {[...years].map(([year, list]) => (
        <section key={year} className="year">
          <h2>{year}</h2>
          <ul className="links">
            {list.map((x) => (
              <li key={x.id}>
                <button onClick={() => go({ detail: { type: "trip", id: x.id } })}>
                  <b>{x.title || t.untitled}</b>
                  <small>{[...new Set(x.stops.map((s) => s.cc))].map(flag).join(" ")} {t.places(x.stops.length)}{x.start && `, ${formatDate(x.start, lang, { day: "numeric", month: "short" })}`}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function TripDetail({ trip }: { trip: Trip }) {
  const t = useT(), lang = useLang(), home = useStore((s) => s.profile.home);
  const path = tripPath(trip, home);
  const km = path.slice(1).reduce((s, p, i) => s + distanceKm(path[i], p), 0);
  const days = trip.start && trip.end ? Math.round((Date.parse(trip.end) - Date.parse(trip.start)) / 864e5) + 1 : 0;
  return (
    <article className="detail">
      <header>
        <h1>{trip.title || t.untitled}</h1>
        <p>{trip.start ? formatDate(trip.start, lang) : t.noDate}{trip.end && trip.end !== trip.start && ` – ${formatDate(trip.end, lang)}`}</p>
      </header>
      <p className="facts">{[t.places(trip.stops.length), km >= 1 && formatKm(km, lang), days > 0 && t.days(days)].filter(Boolean).map((x) => <span key={x as string}>{x}</span>)}</p>
      <ol className="stops">
        {trip.stops.map((s, i) => <li key={i}><b>{s.name}</b>{getCountry(s.cc) && <button onClick={() => go({ detail: { type: "country", id: s.cc } })}>{flag(s.cc)} {countryName(getCountry(s.cc)!, lang)}</button>}</li>)}
      </ol>
      {trip.companions && <div className="field"><h2 className="label">{t.companions}</h2><p>{trip.companions}</p></div>}
      {trip.notes && <div className="field"><h2 className="label">{t.notes}</h2><p className="pre">{trip.notes}</p></div>}
      <button className="button quiet" onClick={() => go({ detail: { type: "edit", id: trip.id } })}>{t.edit}</button>
    </article>
  );
}

export type AskPlace = (name: string) => Promise<Place | null>;

export function TripEditor({ trip, withCountry, askPlace }: { trip?: Trip; withCountry?: string; askPlace: AskPlace }) {
  const t = useT(), lang = useLang(), preset = withCountry ? getCountry(withCountry) : undefined;
  const [f, setF] = useState(() => ({
    title: trip?.title ?? (preset ? countryName(preset, lang) : ""), start: trip?.start ?? "", end: trip?.end ?? "",
    companions: trip?.companions ?? "", notes: trip?.notes ?? "", stops: trip?.stops ?? ([] as Place[]),
  }));
  const [tried, setTried] = useState(false);
  const put = (patch: Partial<typeof f>) => setF((v) => ({ ...v, ...patch }));
  const badDates = !!f.start && !!f.end && f.end < f.start, noStops = !f.stops.length;
  const move = (i: number, by: number) => { const s = [...f.stops]; [s[i], s[i + by]] = [s[i + by], s[i]]; put({ stops: s }); };
  const save = () => {
    setTried(true);
    if (badDates || noStops) return;
    const id = trip?.id ?? crypto.randomUUID();
    saveTrip({ id, ...f, title: f.title.trim(), companions: f.companions.trim() });
    go({ detail: { type: "trip", id } });
  };
  return (
    <article className="detail">
      <h1>{trip ? t.editTrip : t.newTrip}</h1>
      <Field label={t.tripTitle}>{(id) => <input id={id} type="text" value={f.title} maxLength={120} placeholder={t.tripTitleHint} onChange={(e) => put({ title: e.target.value })} />}</Field>
      <Field label={t.stops} error={tried && noStops ? t.needStop : undefined}>
        {(id) => (
          <>
            {f.stops.length ? (
              <ol className="stops edit">
                {f.stops.map((s, i) => (
                  <li key={`${i}${s.name}`}>
                    <b>{flag(s.cc || "UN")} {s.name}</b>
                    <button className="icon small" disabled={!i} aria-label={t.moveUp(s.name)} onClick={() => move(i, -1)}><Icon name="up" size={16} /></button>
                    <button className="icon small" disabled={i === f.stops.length - 1} aria-label={t.moveDown(s.name)} onClick={() => move(i, 1)}><Icon name="down" size={16} /></button>
                    <button className="icon small" aria-label={t.remove(s.name)} onClick={() => put({ stops: f.stops.filter((_, k) => k !== i) })}><Icon name="close" size={16} /></button>
                  </li>
                ))}
              </ol>
            ) : <p className="hint">{t.stopsEmpty}</p>}
            <PlaceSearch id={id} hint={t.stopsHint}
              onPick={(p) => setF((v) => ({ ...v, stops: [...v.stops, p] }))}
              onPlace={(name) => void askPlace(name).then((p) => p && setF((v) => ({ ...v, stops: [...v.stops, p] })))} />
          </>
        )}
      </Field>
      <div className="pair">
        <Field label={t.start}>{(id) => <input id={id} type="date" value={f.start} onChange={(e) => put({ start: e.target.value })} />}</Field>
        <Field label={t.end} error={badDates ? t.endBeforeStart : undefined}>{(id) => <input id={id} type="date" value={f.end} min={f.start || undefined} onChange={(e) => put({ end: e.target.value })} />}</Field>
      </div>
      <Field label={t.companions}>{(id) => <input id={id} type="text" value={f.companions} maxLength={200} placeholder={t.companionsHint} onChange={(e) => put({ companions: e.target.value })} />}</Field>
      <Field label={t.notes}>{(id) => <textarea id={id} rows={3} maxLength={20000} value={f.notes} onChange={(e) => put({ notes: e.target.value })} />}</Field>
      <div className="actions">
        <button className="button" onClick={save}>{t.save}</button>
        {trip && <button className="button quiet danger" onClick={() => { setTripDeleted(trip.id, true); go({ detail: null }); showToast(t.tripDeleted, { label: t.undo, run: () => setTripDeleted(trip.id, false) }); }}>{t.deleteTrip}</button>}
      </div>
    </article>
  );
}
