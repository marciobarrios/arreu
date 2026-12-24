import { useEffect, useMemo, useRef, useState } from "react";
import { CONTINENTS, COUNTRIES, type Country, countryName, flag, searchCountries } from "../data/countries";
import { useLang, useT } from "../i18n";
import { isBeen } from "../store/derive";
import { liveRecord, setStatus, useStore } from "../store/store";
import type { Status } from "../store/types";
import { Icon } from "./icons";
import { go } from "./nav";
import { showToast } from "./toast";

type Filter = "all" | "been" | "left" | "wish";

/** One tap marks; another clears it, with undo. */
export function useToggle(onMark: (code: string) => void) {
  const t = useT(), lang = useLang();
  return (c: Country) => {
    const before = liveRecord(c.code)?.status ?? null, been = before === "visited" || before === "lived";
    const name = countryName(c, lang);
    setStatus(c.code, been ? null : "visited");
    if (!been) onMark(c.code);
    showToast(been ? t.unmarked(name) : t.marked(name), { label: t.undo, run: () => setStatus(c.code, before as Status | null) });
  };
}

function Row({ c, status, onToggle, active }: { c: Country; status?: Status; onToggle: (c: Country) => void; active?: boolean }) {
  const t = useT(), lang = useLang(), name = countryName(c, lang), been = status === "visited" || status === "lived";
  return (
    <li className="row" data-status={status} data-active={active || undefined}>
      <button className="row-name" onClick={() => go({ detail: { type: "country", id: c.code } })}>
        <span className="flag" aria-hidden="true">{flag(c.code)}</span>
        <span>{name}</span>
        {(status === "lived" || status === "wish") && <small>{t.status[status]}</small>}
      </button>
      <button className="tick" role="checkbox" aria-checked={been} aria-label={been ? t.unmark(name) : t.mark(name)} onClick={() => onToggle(c)}>
        <Icon name="check" size={16} />
      </button>
    </li>
  );
}

export function Countries({ onMark }: { onMark: (code: string) => void }) {
  const t = useT(), lang = useLang();
  const records = useStore((s) => s.countries);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const input = useRef<HTMLInputElement>(null);
  const toggle = useToggle(onMark);
  const statusOf = (code: string) => { const r = records[code]; return r && !r.deleted ? r.status : undefined; };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target as HTMLElement).closest("input, textarea")) { e.preventDefault(); input.current?.focus(); }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  const groups = useMemo(() => {
    const collator = new Intl.Collator(lang);
    const by = (list: Country[]) => list.sort((a, b) => collator.compare(countryName(a, lang), countryName(b, lang)));
    return [
      ...CONTINENTS.filter((k) => k !== "antarctica").map((id) => ({ id, title: t.continents[id], list: by(COUNTRIES.filter((c) => c.continent === id && c.kind !== "territory")) })),
      { id: "territories", title: t.territoriesTitle, list: by(COUNTRIES.filter((c) => c.kind === "territory")) },
    ];
  }, [lang, t]);

  const keep = (c: Country) => {
    const s = statusOf(c.code);
    return filter === "all" || (filter === "been" ? isBeen(records[c.code]) : filter === "wish" ? s === "wish" : !isBeen(records[c.code]));
  };
  const results = query.trim() ? searchCountries(query, 12) : null;
  const shown = groups.map((g) => ({ ...g, visible: g.list.filter(keep) })).filter((g) => g.visible.length && !(filter === "left" && g.id === "territories"));

  return (
    <div className="countries">
      <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); if (results?.[0]) { toggle(results[0]); setQuery(""); } }}>
        <Icon name="search" />
        <input ref={input} type="search" value={query} placeholder={t.search} aria-label={t.search} autoComplete="off" enterKeyHint="done" onChange={(e) => setQuery(e.target.value)} />
      </form>
      {results ? (
        results.length ? <ul className="rows">{results.map((c, i) => <Row key={c.code} c={c} status={statusOf(c.code)} onToggle={(x) => { toggle(x); setQuery(""); input.current?.focus(); }} active={i === 0} />)}</ul>
          : <p className="empty">{t.noResults}</p>
      ) : (
        <>
          <div className="segments" role="group">
            {(Object.keys(t.filters) as Filter[]).map((f) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{t.filters[f]}</button>)}
          </div>
          {!shown.length && <p className="empty">{t.filterEmpty[filter]}</p>}
          {shown.map((g) => {
            const been = g.list.filter((c) => isBeen(records[c.code])).length;
            return (
              <section key={g.id} className="group">
                <header>
                  <h2>{g.title}</h2>
                  <span className="num">{g.id === "territories" ? been : `${been}/${g.list.length}`}</span>
                  {g.id !== "territories" && <i className="bar" style={{ "--v": been / g.list.length } as React.CSSProperties} />}
                </header>
                {g.id === "territories" && <p className="hint">{t.territoriesNote}</p>}
                <ul className="rows">{g.visible.map((c) => <Row key={c.code} c={c} status={statusOf(c.code)} onToggle={toggle} />)}</ul>
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
