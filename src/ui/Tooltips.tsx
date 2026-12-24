import { useEffect, useRef } from "react";

const DELAY = 400, WARM = 400, REACH = 8, EDGE = 8;

/**
 * Shows the `aria-label` of every icon button as a tooltip. The first one waits a moment; while one is showing,
 * or just after, the others appear at once. It is a popover so that panels don't cut it and dialogs don't cover it.
 */
export function Tooltips() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = ref.current!, stop = new AbortController();
    let current: HTMLElement | null = null, timer: ReturnType<typeof setTimeout> | undefined, warmUntil = 0, tabbed = false;

    const place = (button: HTMLElement) => {
      const b = button.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, above = b.top - h - EDGE;
      tip.style.left = `${Math.max(EDGE, Math.min(b.left + (b.width - w) / 2, document.documentElement.clientWidth - w - EDGE))}px`;
      tip.style.top = `${above < EDGE ? b.bottom + EDGE : above}px`;
    };
    const show = (button: HTMLElement, instant: boolean) => {
      if (!button.isConnected) return;
      tip.textContent = button.getAttribute("aria-label");
      tip.toggleAttribute("data-instant", instant);
      tip.hidePopover();
      tip.showPopover();
      place(button);
      warmUntil = Infinity;
    };
    const hide = () => {
      clearTimeout(timer);
      if (warmUntil === Infinity) warmUntil = performance.now() + WARM;
      tip.hidePopover();
    };
    const leave = () => { if (current) { current = null; hide(); } };
    const enter = (button: HTMLElement, now: boolean) => {
      if (button === current) return;
      current = button;
      clearTimeout(timer);
      const warm = performance.now() < warmUntil;
      if (warm || now) show(button, warm);
      else timer = setTimeout(show, DELAY, button, false);
    };
    const near = (e: PointerEvent) => {
      const r = current!.getBoundingClientRect();
      return e.clientX > r.left - REACH && e.clientX < r.right + REACH && e.clientY > r.top - REACH && e.clientY < r.bottom + REACH;
    };
    const find = (e: Event) => (e.target as Element).closest?.<HTMLElement>("button[aria-label]");

    const on = <K extends keyof DocumentEventMap>(type: K, run: (e: DocumentEventMap[K]) => void) =>
      document.addEventListener(type, run, { capture: true, passive: true, signal: stop.signal });
    on("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      const button = !e.buttons && find(e);
      if (button) enter(button, false);
      else if (current && !near(e)) leave(); // the small gap between two buttons keeps the tooltip
    });
    document.documentElement.addEventListener("pointerleave", leave, { signal: stop.signal });
    on("keydown", (e) => { tabbed = e.key === "Tab"; if (e.key === "Escape") hide(); });
    // Only when moving with the keyboard: a dialog that opens or closes also moves the focus.
    on("focusin", (e) => { const button = tabbed && find(e); if (button) enter(button, true); });
    on("focusout", leave);
    on("pointerdown", () => { tabbed = false; hide(); });
    on("click", hide);
    on("input", hide); // typing can disable the button under the pointer
    on("scroll", () => { if (tabbed && current) place(current); else hide(); }); // Tab scrolls the button into view
    return () => { stop.abort(); clearTimeout(timer); };
  }, []);
  return <div ref={ref} className="tip floating" popover="manual" aria-hidden="true" />;
}
