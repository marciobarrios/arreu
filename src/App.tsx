import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { COUNTRIES, countryName, getCountry } from "./data/countries";
import { Globe, type Route as GlobeRoute } from "./globe/Globe";
import type { LonLat } from "./globe/math";
import { DICTS, useLang, useT } from "./i18n";
import { passportData } from "./passport/pages";
import { computeStats, liveTrips, tripPath } from "./store/derive";
import { load, setSettings, useStore } from "./store/store";
import { startSync } from "./store/sync";
import type { Place, Status } from "./store/types";
import { Booklet } from "./ui/Booklet";
import { Countries } from "./ui/Countries";
import { CountryDetail } from "./ui/CountryDetail";
import { Icon, type IconName } from "./ui/icons";
import { type View, go, useRoute, useWide } from "./ui/nav";
import { PassportPanel } from "./ui/Passport";
import { Settings } from "./ui/Settings";
import { Toaster } from "./ui/toast";
import { Tooltips } from "./ui/Tooltips";
import { TripDetail, TripEditor, Trips } from "./ui/Trips";

const PANEL = 404, NAV = 64;
const TABS: { view: View; icon: IconName }[] = [
  { view: "globe", icon: "globe" }, { view: "countries", icon: "list" }, { view: "trips", icon: "route" }, { view: "passport", icon: "passport" },
];

/** Bottom sheet on phones: drag the handle to expand, collapse or close. */
function Sheet({ id, onClose, children, hidden }: { id: string; onClose: () => void; children: React.ReactNode; hidden: boolean }) {
  const t = useT(), ref = useRef<HTMLElement>(null), wide = useWide();
  const [full, setFull] = useState(false);
  const drag = useRef<{ y: number; h: number; t: number; dy: number } | null>(null);
  useEffect(() => {
    setFull(false);
    const el = ref.current!;
    el.querySelector(".sheet-body")!.scrollTop = 0;
    el.focus({ preventScroll: true });
  }, [id]);
  return (
    <section ref={ref} className="sheet" data-full={full || undefined} hidden={hidden} tabIndex={-1} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <div className="grip"
        onPointerDown={(e) => { if (wide || (e.target as HTMLElement).closest("button")) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, h: ref.current!.offsetHeight, t: e.timeStamp, dy: 0 }; ref.current!.style.transition = "none"; }}
        onPointerMove={(e) => { const d = drag.current; if (d) { d.dy = e.clientY - d.y; ref.current!.style.height = `${d.h - d.dy}px`; } }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          ref.current!.style.cssText = "";
          if (!d) return;
          const v = d.dy / Math.max(1, e.timeStamp - d.t);
          if (Math.abs(d.dy) < 6) setFull(!full);
          else if (d.dy < -40 || v < -0.4) setFull(true);
          else if (d.dy > 40 || v > 0.4) { if (full && d.dy < d.h * 0.6) setFull(false); else onClose(); }
        }}
        onPointerCancel={() => { drag.current = null; ref.current!.style.cssText = ""; }}>
        <i />
        <button className="icon" aria-label={t.close} onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="sheet-body">{children}</div>
    </section>
  );
}

export function App() {
  const t = useT(), lang = useLang(), wide = useWide(), { view, detail } = useRoute();
  const data = useStore((s) => s), { countries, trips, profile, settings, ready, saveError } = data;
  const uv = settings.theme === "uv";
  const stats = useMemo(() => computeStats(data), [countries, trips, profile]);
  const passport = useMemo(() => passportData(data, lang, uv), [countries, trips, profile, lang, uv]);
  const [left, setLeft] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [globeError, setGlobeError] = useState(false);
  const [tip, setTip] = useState<{ code: string; x: number; y: number } | null>(null);
  const [placing, setPlacing] = useState<{ name: string; done: (p: Place | null) => void } | null>(null);
  const stage = useRef<HTMLDivElement>(null), globe = useRef<Globe | null>(null);
  const tapAt = useRef<{ code: string; at: LonLat } | null>(null);
  const placingRef = useRef(placing);
  placingRef.current = placing;
  const empty = ready && !stats.been.length && !stats.territories.length;

  useEffect(() => void load().then(startSync), []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dataset.theme = settings.theme;
    document.title = `Arreu: ${DICTS[lang].tagline.toLowerCase()}`;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", uv ? "#0a0726" : "#e2e6ee");
  }, [lang, settings.theme, uv]);

  // ------------------------------------------------------------ globe
  useEffect(() => {
    const g = new Globe(stage.current!, {
      onTap: (code, at) => {
        setTip(null);
        const p = placingRef.current;
        if (p) {
          p.done({ name: p.name, cc: code ?? "", lon: at[0], lat: at[1] });
          return setPlacing(null);
        }
        if (code) tapAt.current = { code, at };
        go({ detail: code ? { type: "country", id: code } : null });
      },
      onHover: (code, x, y) => setTip(code ? { code, x, y } : null),
    });
    globe.current = g;
    g.init().catch((e) => { console.error(e); setGlobeError(true); });
    return () => g.destroy();
  }, []);

  const firstStatuses = useRef(true);
  useEffect(() => {
    if (!ready) return;
    const map = new Map(Object.values(countries).filter((c) => !c.deleted).map((c) => [c.code, c.status] as [string, Status]));
    const from = tapAt.current && detail?.type === "country" && detail.id === tapAt.current.code ? tapAt.current.at : null;
    globe.current!.setStatuses(map, true, firstStatuses.current ? null : from);
    firstStatuses.current = false;
  }, [countries, ready]);
  useEffect(() => { if (empty) globe.current!.setSpin(true); }, [empty]);
  useEffect(() => globe.current!.setTheme(settings.theme), [settings.theme]);
  useEffect(() => globe.current!.setLeft(left), [left]);
  useEffect(() => globe.current!.setIdentity(profile.seed, stats.been.length), [profile.seed, stats.been.length]);
  useEffect(() => { globe.current!.labels = (code) => countryName(getCountry(code)!, lang); globe.current!.invalidate(); }, [lang]);

  const routes = useMemo<GlobeRoute[]>(
    () => liveTrips(data).map((x) => ({ id: x.id, home: !!profile.home, path: tripPath(x, profile.home) })).filter((r) => r.path.length),
    [trips, profile.home],
  );
  const tripId = detail?.type === "trip" ? detail.id : null;
  useEffect(() => globe.current!.setRoutes(routes, tripId), [routes, tripId]);
  const countryId = detail?.type === "country" ? detail.id : null;
  useEffect(() => {
    const g = globe.current!;
    g.setSelected(countryId);
    if (countryId && tapAt.current?.code !== countryId) g.flyToCountry(countryId);
    if (!countryId) tapAt.current = null;
  }, [countryId]);
  useEffect(() => {
    const r = routes.find((x) => x.id === tripId);
    if (r) globe.current!.flyToPoints(r.path.map((p) => [p.lon, p.lat]));
  }, [tripId, ready]);

  const sheet = !!detail && !placing;
  const covered = !wide && view !== "globe" && !detail && !placing;
  useEffect(() => {
    const set = () => globe.current!.setInsets(
      wide ? { left: PANEL, right: detail ? PANEL : 0, top: 8, bottom: 72 }
        : { left: 0, right: 0, top: 84, bottom: sheet ? innerHeight * 0.46 : empty ? 250 : NAV + 60 },
    );
    set();
    addEventListener("resize", set);
    return () => removeEventListener("resize", set);
  }, [wide, !!detail, sheet, empty]);

  // ------------------------------------------------------------ actions
  const onMark = useCallback((code: string) => {
    const g = globe.current!, c = getCountry(code)!, tap = tapAt.current?.code === code ? tapAt.current.at : null;
    if (!tap) g.flyToCountry(code);
    setTimeout(() => g.stampAt(tap ?? c.center), tap ? 0 : 500);
    navigator.vibrate?.(12);
  }, []);
  const askPlace = useCallback((name: string) => new Promise<Place | null>((done) => {
    if (!matchMedia("(min-width: 960px)").matches) globe.current!.flyTo(globe.current!.center, 1);
    setPlacing({ name, done });
  }), []);
  const surprise = () => {
    const pool = COUNTRIES.filter((c) => c.kind !== "territory" && !stats.been.includes(c.code) && c.code !== countryId);
    const c = pool[Math.floor(Math.random() * pool.length)];
    if (c) go({ view: "globe", detail: { type: "country", id: c.code } });
  };
  const close = () => go({ detail: null });

  const trip = detail && detail.type !== "country" ? trips[detail.id] : undefined;
  const country = countryId ? getCountry(countryId) : undefined;
  const missing = (detail?.type === "trip" && ready && (!trip || trip.deleted)) || (detail?.type === "country" && !country);
  useEffect(() => { if (missing) go({ detail: null }); }, [missing]);

  const panel = view === "globe" ? (wide ? "countries" : null) : view;
  const showBooklet = view === "passport" && (wide ? !detail : covered);

  return (
    <div className="app" data-view={view} data-detail={!!detail || undefined} data-covered={covered || undefined}>
      <main className="stage-wrap">
        <div ref={stage} className="stage" tabIndex={0} role="application" aria-label={t.globeLabel} data-placing={!!placing || undefined} data-off={(wide && showBooklet) || undefined} inert={wide && showBooklet} />
        {globeError && <p className="globe-error" role="alert">{t.globeError}</p>}
        {tip && wide && !placing && <div className="tip" style={{ transform: `translate(${tip.x + 14}px, ${tip.y + 16}px)` }}>{countryName(getCountry(tip.code)!, lang)}</div>}
        {wide && showBooklet && <div className="booklet-stage"><Booklet d={passport} single={false} /></div>}
        {placing && (
          <div className="placing" role="status">
            <span>{t.placing(placing.name)}</span>
            <button className="button quiet" onClick={() => { placing.done(null); setPlacing(null); }}>{t.cancel}</button>
          </div>
        )}
        {!(wide && showBooklet) && !placing && (
          <div className="controls">
            <div className="segments mode" role="group">
              <button aria-pressed={!left} onClick={() => setLeft(false)}>{t.modeBeen}</button>
              <button aria-pressed={left} onClick={() => setLeft(true)}>{t.modeLeft}</button>
            </div>
            <div className="tools">
              <button className="icon" aria-label={t.surprise} onClick={surprise}><Icon name="dice" /></button>
              <button className="icon" aria-label={uv ? t.uvOff : t.uvOn} aria-pressed={uv} onClick={() => setSettings({ theme: uv ? "paper" : "uv" })}><Icon name="lamp" /></button>
              {wide && <button className="icon" aria-label={t.zoomOut} onClick={() => globe.current!.zoomBy(1 / 1.6)}><Icon name="minus" /></button>}
              {wide && <button className="icon" aria-label={t.zoomIn} onClick={() => globe.current!.zoomBy(1.6)}><Icon name="plus" /></button>}
            </div>
          </div>
        )}
      </main>

      <header className="masthead">
        <a className="wordmark" href="#/globe">Arreu</a>
        <p className="count"><b key={stats.been.length}>{stats.been.length}</b><span>{t.countOf(0, stats.total).replace(/^0\s/, "")}{stats.territories.length > 0 && <small>{t.territories(stats.territories.length)}</small>}</span></p>
        <button className="icon gear" aria-label={t.settings} onClick={() => setSettingsOpen(true)}><Icon name="gear" /></button>
      </header>

      <nav className="tabs">
        {TABS.filter((x) => !wide || x.view !== "globe").map((x) => (
          <a key={x.view} href={`#/${x.view}`} aria-current={(wide && view === "globe" ? "countries" : view) === x.view ? "page" : undefined}><Icon name={x.icon} /><span>{t.tabs[x.view]}</span></a>
        ))}
      </nav>

      {panel && (
        <aside className="panel" hidden={!wide && !covered}>
          {saveError && <p className="warning" role="alert">{t.saveError}</p>}
          {panel === "countries" && empty && <div className="welcome"><h1>{t.welcomeTitle}</h1><p>{t.welcomeText}</p></div>}
          {panel === "countries" && <Countries onMark={onMark} />}
          {panel === "trips" && <Trips />}
          {panel === "passport" && !wide && covered && <div className="booklet-inline"><Booklet d={passport} single /></div>}
          {panel === "passport" && <PassportPanel d={passport} onAccount={() => setSettingsOpen(true)} />}
        </aside>
      )}

      {!wide && view === "globe" && !detail && empty && !placing && (
        <div className="welcome card"><h1>{t.welcomeTitle}</h1><p>{t.welcomeText}</p><a className="button" href="#/countries"><Icon name="search" />{t.search}</a></div>
      )}

      {detail && !missing && ready && (
        <Sheet id={`${detail.type}${detail.id}`} onClose={close} hidden={!!placing}>
          {country && <CountryDetail key={country.code} c={country} onMark={onMark} />}
          {detail.type === "trip" && trip && <TripDetail trip={trip} />}
          {detail.type === "edit" && <TripEditor key={detail.id} trip={trip} withCountry={detail.with} askPlace={askPlace} />}
        </Sheet>
      )}
      {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} />}
      <Toaster />
      <Tooltips />
    </div>
  );
}
