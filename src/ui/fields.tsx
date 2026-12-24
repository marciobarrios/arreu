import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { type City, cityName, loadCities, searchCities } from "../data/cities";
import { countryName, flag, getCountry } from "../data/countries";
import { useLang, useT } from "../i18n";
import type { Place } from "../store/types";
import { Icon } from "./icons";

export function Field({ label, children, error }: { label: string; children: (id: string) => ReactNode; error?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

/** Text that saves when you pause or leave, so typing doesn't write on every key. */
export function AutoText({ value, onSave, multiline, ...rest }: { id: string; value: string; onSave: (v: string) => void; placeholder?: string; multiline?: boolean; maxLength?: number; autoComplete?: string }) {
  const [draft, setDraft] = useState(value);
  const saved = useRef(value), save = useRef(onSave), latest = useRef(value);
  save.current = onSave;
  latest.current = draft;
  useEffect(() => { if (value !== saved.current) { saved.current = value; setDraft(value); } }, [value]);
  const flush = () => { if (latest.current !== saved.current) { saved.current = latest.current; save.current(latest.current); } };
  useEffect(() => { const t = setTimeout(flush, 500); return () => clearTimeout(t); }, [draft]);
  useEffect(() => flush, []);
  const props = { ...rest, value: draft, onBlur: flush, onChange: (e: { target: { value: string } }) => setDraft(e.target.value) };
  return multiline ? <textarea rows={3} {...props} /> : <input type="text" {...props} />;
}

export function NoteList({ label, hint, items, onChange }: { label: string; hint: string; items: string[]; onChange: (v: string[]) => void }) {
  const t = useT();
  const [text, setText] = useState("");
  const add = (e: FormEvent) => {
    e.preventDefault();
    const v = text.trim();
    if (v && !items.includes(v)) onChange([...items, v]);
    setText("");
  };
  return (
    <Field label={label}>
      {(id) => (
        <>
          {items.length > 0 && (
            <ul className="notes">
              {items.map((x) => (
                <li key={x}>
                  <span>{x}</span>
                  <button className="icon small" aria-label={t.remove(x)} onClick={() => onChange(items.filter((y) => y !== x))}><Icon name="close" size={14} /></button>
                </li>
              ))}
            </ul>
          )}
          <form className="inline" onSubmit={add}>
            <input id={id} type="text" value={text} placeholder={hint} maxLength={200} onChange={(e) => setText(e.target.value)} />
            <button className="icon" aria-label={t.add} disabled={!text.trim()}><Icon name="plus" /></button>
          </form>
        </>
      )}
    </Field>
  );
}

/** City combobox. `onPlace` offers the globe for anything the list doesn't have. */
export function PlaceSearch({ id, hint, onPick, onPlace, clearOnPick = true, initial = "" }: {
  id: string; hint: string; initial?: string; clearOnPick?: boolean; onPick: (p: Place) => void; onPlace?: (name: string) => void;
}) {
  const t = useT(), lang = useLang(), listId = useId();
  const [text, setText] = useState(initial);
  const [cities, setCities] = useState<City[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => setText(initial), [initial]);
  const load = () => loadCities().then((c) => { setCities(c); setFailed(false); }, () => setFailed(true));
  const hits = open && cities ? searchCities(cities, text) : [];
  const name = text.trim();
  const canPlace = !!onPlace && open && name.length > 1;
  const count = hits.length + (canPlace ? 1 : 0);
  const choose = (i: number) => {
    setOpen(false);
    if (i < hits.length) {
      const c = hits[i], label = cityName(c, lang);
      onPick({ name: label, cc: c.cc, lon: c.lon, lat: c.lat });
      setText(clearOnPick ? "" : label);
    } else if (canPlace) {
      onPlace!(name);
      setText("");
    }
  };
  return (
    <div className="combo">
      <input
        id={id} type="text" role="combobox" aria-expanded={count > 0} aria-controls={listId} aria-autocomplete="list" autoComplete="off"
        aria-activedescendant={count ? `${listId}-${active}` : undefined}
        value={text} placeholder={hint} onFocus={load} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setText(e.target.value); setActive(0); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); if (count) choose(Math.min(active, count - 1)); }
          else if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); }
          else if (e.key === "ArrowDown" && count) { e.preventDefault(); setActive((active + 1) % count); }
          else if (e.key === "ArrowUp" && count) { e.preventDefault(); setActive((active - 1 + count) % count); }
        }}
      />
      {failed && open && <p className="error">{t.citiesError}</p>}
      {count > 0 && (
        <ul className="options" id={listId} role="listbox">
          {hits.map((c, i) => (
            <li key={`${c.name}${c.cc}`} id={`${listId}-${i}`} role="option" aria-selected={i === active} onPointerDown={(e) => e.preventDefault()} onClick={() => choose(i)}>
              <span>{flag(c.cc)}</span><b>{cityName(c, lang)}</b><small>{countryName(getCountry(c.cc)!, lang)}</small>
            </li>
          ))}
          {canPlace && (
            <li id={`${listId}-${hits.length}`} role="option" aria-selected={active === hits.length} onPointerDown={(e) => e.preventDefault()} onClick={() => choose(hits.length)}>
              <Icon name="globe" size={18} /><b>{t.placeOnGlobe(name)}</b>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
