import { useEffect, useMemo, useRef, useState } from "react";
import { useLang, useT } from "../i18n";
import { PAGE_H, PAGE_W, type PassportData, type PageKind, describePage, drawPage, pageList } from "../passport/pages";
import { loadFonts } from "../passport/stamp";
import { Icon } from "./icons";

function Face({ d, page, width, near, back }: { d: PassportData; page: PageKind; width: number; near: boolean; back?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!near || !width) return;
    let live = true;
    const canvas = ref.current!;
    const draw = () => void loadFonts().then(() => {
      const c = ref.current;
      if (!live || !c) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      c.width = Math.round(width * dpr);
      c.height = Math.round((width * dpr * PAGE_H) / PAGE_W);
      drawPage(c.getContext("2d")!, d, page);
    });
    draw();
    // The browser can drop canvases when the graphics driver resets
    canvas.addEventListener("contextrestored", draw);
    return () => { live = false; canvas.removeEventListener("contextrestored", draw); };
  }, [d, page, width, near]);
  return (
    <div className={`face ${back ? "is-back" : ""} is-${page.kind}`}>
      <canvas ref={ref} role="img" aria-label={describePage(d, page)} />
      {(page.kind === "cover" || page.kind === "id") && <i className="foil" />}
    </div>
  );
}

/** The passport as an object: leaves that turn, foil that follows the pointer. */
export function Booklet({ d, single }: { d: PassportData; single: boolean }) {
  const t = useT(), lang = useLang(), host = useRef<HTMLDivElement>(null);
  const pages = useMemo(() => pageList(d), [d]);
  const leaves = pages.length / 2;
  // In single mode the cursor counts pages; otherwise it counts turned leaves.
  const last = single ? pages.length - 1 : leaves;
  const [cursor, setCursor] = useState(0);
  const [width, setWidth] = useState(0);
  const at = Math.min(cursor, last);
  const turned = single ? Math.ceil(at / 2) : at;
  const shift = single ? (at % 2 ? 0.5 : -0.5) : at === 0 ? -0.5 : at === leaves ? 0.5 : 0;
  const step = (by: number) => setCursor((c) => Math.max(0, Math.min(last, Math.min(c, last) + by)));
  const down = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => setCursor(0), [single]);
  useEffect(() => {
    // Opens itself once, to show what it is.
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return void setCursor((c) => c || 1);
    const timer = setTimeout(() => setCursor((c) => c || 1), 900);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    const el = host.current!;
    const o = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight - 84;
      setWidth(Math.floor(Math.max(120, Math.min((h * PAGE_W) / PAGE_H, single ? w * 0.84 : w * 0.45, 620))));
    });
    o.observe(el);
    return () => o.disconnect();
  }, [single]);

  return (
    <div className="booklet" ref={host} lang={lang} tabIndex={0} role="group" aria-label={t.tabs.passport}
      onKeyDown={(e) => { if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); }}
      onPointerMove={(e) => {
        const b = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--mx", String((e.clientX - b.left) / b.width - 0.5));
        e.currentTarget.style.setProperty("--my", String((e.clientY - b.top) / b.height - 0.5));
      }}>
      <div className="book" style={{ width: width * 2, height: (width * PAGE_H) / PAGE_W, "--shift": `${shift * width}px` } as React.CSSProperties}
        onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY }; }}
        onPointerUp={(e) => {
          const s = down.current;
          down.current = null;
          if (!s) return;
          const dx = e.clientX - s.x;
          if (Math.abs(dx) > 40) return step(dx < 0 ? 1 : -1);
          if (Math.hypot(dx, e.clientY - s.y) > 8) return;
          const b = host.current!.getBoundingClientRect();
          step(e.clientX > b.left + b.width / 2 || at === 0 ? 1 : -1);
        }}>
        {Array.from({ length: leaves }, (_, i) => {
          const near = Math.abs(i - turned) <= 2;
          return (
            <div key={i} className="leaf" data-turned={i < turned || undefined} style={{ zIndex: i < turned ? i + 1 : leaves - i }} aria-hidden={i !== turned && i !== turned - 1}>
              <Face d={d} page={pages[i * 2]} width={width} near={near} />
              <Face d={d} page={pages[i * 2 + 1]} width={width} near={near} back />
            </div>
          );
        })}
      </div>
      <div className="pager">
        <button className="icon" aria-label={t.prev} disabled={at === 0} onClick={() => step(-1)}><Icon name="left" /></button>
        <button className="icon" aria-label={at === 0 ? t.open : t.next} disabled={at === last} onClick={() => step(1)}><Icon name="right" /></button>
      </div>
    </div>
  );
}
