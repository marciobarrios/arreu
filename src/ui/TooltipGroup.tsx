import { type ReactNode, type SyntheticEvent, useEffect, useRef, useState } from "react";

const DELAY = 400, WARM = 400;

/**
 * Shows the `aria-label` of the buttons inside as a tooltip. The first one waits a moment; while one is showing,
 * or just after, the others appear at once.
 */
export function TooltipGroup({ className, children }: { className: string; children: ReactNode }) {
  const [tip, setTip] = useState<{ label: string; x: number; width: number; instant: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), current = useRef<Element | null>(null), warmUntil = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const show = (button: HTMLElement, group: HTMLElement, instant: boolean) => {
    warmUntil.current = Infinity;
    setTip({ label: button.getAttribute("aria-label")!, x: button.offsetLeft + button.offsetWidth / 2, width: group.offsetWidth, instant });
  };
  const hide = () => {
    clearTimeout(timer.current);
    if (warmUntil.current === Infinity) warmUntil.current = performance.now() + WARM;
    setTip(null);
  };
  const enter = (e: SyntheticEvent<HTMLElement>, now: boolean) => {
    const button = (e.target as Element).closest<HTMLElement>("button[aria-label]"), group = e.currentTarget;
    if (!button || button === current.current) return; // the gaps between buttons keep the tooltip that was showing
    current.current = button;
    clearTimeout(timer.current);
    const warm = performance.now() < warmUntil.current;
    if (warm || now) show(button, group, warm);
    else timer.current = setTimeout(() => show(button, group, false), DELAY);
  };
  const leave = () => { current.current = null; hide(); };

  return (
    <div
      className={className}
      onPointerOver={(e) => { if (e.pointerType !== "touch") enter(e, false); }} onPointerLeave={leave}
      onFocus={(e) => { if (e.target.matches(":focus-visible")) enter(e, true); }} onBlur={leave}
      onPointerDown={hide} onClick={hide} onKeyDown={(e) => { if (e.key === "Escape") hide(); }}
    >
      {children}
      {tip && <span className="tip" aria-hidden data-instant={tip.instant || undefined} style={{ "--x": `${tip.x}px`, "--w": `${tip.width}px` } as React.CSSProperties}>{tip.label}</span>}
    </div>
  );
}
