import { useEffect, useSyncExternalStore } from "react";

interface Toast { id: number; text: string; action?: { label: string; run: () => void } }
let toast: Toast | null = null;
let n = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showToast(text: string, action?: Toast["action"]) {
  toast = { id: ++n, text, action };
  emit();
}

export function Toaster() {
  const t = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => toast);
  useEffect(() => {
    if (!t) return;
    const timer = setTimeout(() => { if (toast === t) { toast = null; emit(); } }, t.action ? 6000 : 3500);
    return () => clearTimeout(timer);
  }, [t]);
  return (
    <div className="toaster" role="status">
      {t && (
        <div className="toast" key={t.id}>
          <span>{t.text}</span>
          {t.action && <button onClick={() => { t.action!.run(); toast = null; emit(); }}>{t.action.label}</button>}
        </div>
      )}
    </div>
  );
}
