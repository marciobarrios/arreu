import { useEffect, useRef, useState } from "react";
import { type Country, capitalName, countryName, flag } from "../data/countries";
import { formatDate, useLang, useT } from "../i18n";
import { loadFonts, stampCanvas, stampDate } from "../passport/stamp";
import { liveTrips, visitDate } from "../store/derive";
import { getPhoto, setPhoto, setStatus, updateCountry, useStore } from "../store/store";
import type { Again, Status } from "../store/types";
import { AutoText, Field, NoteList } from "./fields";
import { Icon } from "./icons";
import { go } from "./nav";

function Stamp({ c, fresh }: { c: Country; fresh: boolean }) {
  const lang = useLang(), data = useStore((s) => s), ref = useRef<HTMLCanvasElement>(null);
  const uv = data.settings.theme === "uv", date = visitDate(c.code, data), seed = data.profile.seed;
  useEffect(() => {
    let live = true;
    void loadFonts().then(() => {
      const el = ref.current, x = el?.getContext("2d");
      if (!live || !el || !x) return;
      x.clearRect(0, 0, el.width, el.height);
      x.drawImage(stampCanvas({ country: c, lang, seed, date: stampDate(date) }, el.width, uv), 0, 0);
    });
    return () => { live = false; };
  }, [c, lang, uv, date, seed]);
  return <canvas ref={ref} width={300} height={300} className={fresh ? "stamp slam" : "stamp"} aria-hidden="true" />;
}

function Photo({ code, id }: { code: string; id?: string }) {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  const [away, setAway] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    setAway(false);
    if (!id) return setUrl(null);
    let made: string | null = null, live = true;
    void getPhoto(id).catch(() => undefined).then((b) => {
      if (!live) return;
      if (b) setUrl((made = URL.createObjectURL(b)));
      else setAway(true);
    });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  return (
    <div className="field photo">
      <span className="label">{t.photo}</span>
      {url && id ? (
        <figure>
          <img src={url} alt="" />
          <button className="icon" aria-label={t.removePhoto} onClick={() => void setPhoto(code, null)}><Icon name="trash" /></button>
        </figure>
      ) : id && !away ? null : (
        <label className="button quiet">
          <Icon name="image" />{t.addPhoto}
          <input type="file" accept="image/*" className="sr" onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) { setError(false); setPhoto(code, f).catch(() => setError(true)); }
          }} />
        </label>
      )}
      {away && <p className="hint">{t.photoAway}</p>}
      {error && <p className="error" role="alert">{t.photoError}</p>}
    </div>
  );
}

export function CountryDetail({ c, onMark }: { c: Country; onMark: (code: string) => void }) {
  const t = useT(), lang = useLang();
  const raw = useStore((s) => s.countries[c.code]), data = useStore((s) => s);
  const r = raw && !raw.deleted ? raw : undefined;
  const been = r?.status === "visited" || r?.status === "lived";
  const wasBeen = useRef(been), [fresh, setFresh] = useState(false);
  useEffect(() => { if (been !== wasBeen.current) { wasBeen.current = been; setFresh(been); } }, [been]);
  const trips = liveTrips(data).filter((x) => x.stops.some((s) => s.cc === c.code));
  const name = countryName(c, lang), capital = capitalName(c, lang);
  const sub = [c.native !== name && c.native, capital && `${t.capital}: ${capital}`].filter(Boolean);

  return (
    <article className="detail">
      <header className="country-head">
        <div>
          <span className="flag big" aria-hidden="true">{flag(c.code)}</span>
          <h1>{name}</h1>
          {sub.map((s) => <p key={s as string}>{s}</p>)}
        </div>
        {been && <Stamp c={c} fresh={fresh} />}
      </header>
      <div className="segments status" role="group" aria-label={name}>
        {(["visited", "lived", "wish"] as Status[]).map((s) => (
          <button key={s} data-s={s} aria-pressed={r?.status === s} onClick={() => { const on = r?.status !== s; setStatus(c.code, on ? s : null); if (on && s !== "wish") onMark(c.code); }}>{t.status[s]}</button>
        ))}
      </div>
      {r && (
        <>
          {been && (
            <div className="pair">
              <fieldset className="field">
                <legend>{t.rating}</legend>
                <div className="stars">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} aria-label={t.ratingOf(n)} aria-pressed={r.rating === n} data-on={(r.rating ?? 0) >= n || undefined} onClick={() => updateCountry(c.code, { rating: r.rating === n ? undefined : n })}>
                      <Icon name="star" size={24} fill={(r.rating ?? 0) >= n} />
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="field">
                <legend>{t.again}</legend>
                <div className="segments">
                  {(["yes", "maybe", "no"] as Again[]).map((a) => <button key={a} aria-pressed={r.again === a} onClick={() => updateCountry(c.code, { again: r.again === a ? undefined : a })}>{t.againOptions[a]}</button>)}
                </div>
              </fieldset>
            </div>
          )}
          <section className="field">
            <h2 className="label">{t.tripsHere}</h2>
            {trips.length > 0 && (
              <ul className="links">
                {trips.map((x) => <li key={x.id}><button onClick={() => go({ detail: { type: "trip", id: x.id } })}><b>{x.title || t.untitled}</b><small>{x.start ? formatDate(x.start, lang, { month: "short", year: "numeric" }) : t.noDate}</small></button></li>)}
              </ul>
            )}
            <button className="button quiet" onClick={() => go({ detail: { type: "edit", id: "new", with: c.code } })}><Icon name="plus" />{t.addTrip}</button>
          </section>
          <NoteList label={t.mustSee} hint={t.mustSeeHint} items={r.mustSee} onChange={(mustSee) => updateCountry(c.code, { mustSee })} />
          {been && <NoteList label={t.highlights} hint={t.highlightsHint} items={r.highlights} onChange={(highlights) => updateCountry(c.code, { highlights })} />}
          <Field label={t.notes}>{(id) => <AutoText id={id} multiline maxLength={20000} value={r.notes} onSave={(notes) => updateCountry(c.code, { notes })} />}</Field>
          {been && <Photo code={c.code} id={r.photo} />}
        </>
      )}
    </article>
  );
}
