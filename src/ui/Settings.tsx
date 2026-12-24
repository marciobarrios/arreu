import { useEffect, useRef, useState } from "react";
import type { Lang } from "../data/countries";
import { useT } from "../i18n";
import { eraseAll, exportBackup, importBackup, setSettings, useStore } from "../store/store";
import { parseBackup } from "../store/transfer";
import { Account } from "./Account";
import { Icon } from "./icons";
import { showToast } from "./toast";

const NAMES: Record<Lang, string> = { ca: "Català", es: "Castellano", en: "English" };

export function Settings({ onClose }: { onClose: () => void }) {
  const t = useT(), lang = useStore((s) => s.settings.lang), account = useStore((s) => s.account), ref = useRef<HTMLDialogElement>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => ref.current!.showModal(), []);
  const download = async () => {
    try {
      const url = URL.createObjectURL(await exportBackup()), a = document.createElement("a");
      a.href = url;
      a.download = `arreu-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) { console.error(e); showToast(t.shareError); }
  };
  return (
    <dialog ref={ref} className="settings" aria-label={t.settings} onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className="settings-body">
        <header><h1>{t.settings}</h1><button className="icon" aria-label={t.close} onClick={() => ref.current!.close()}><Icon name="close" /></button></header>
        <section className="field">
          <h2 className="label">{t.language}</h2>
          <div className="segments">{(Object.keys(NAMES) as Lang[]).map((l) => <button key={l} lang={l} aria-pressed={lang === l} onClick={() => setSettings({ lang: l })}>{NAMES[l]}</button>)}</div>
        </section>
        <Account />
        <section className="field">
          <h2 className="label">{t.data}</h2>
          <p>{account ? t.dataTextAccount : t.dataText}</p>
          <div className="actions">
            <button className="button" onClick={() => void download()}>{t.export}</button>
            <label className="button quiet">{t.import}
              <input type="file" accept="application/json,.json" className="sr" onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try { showToast(t.imported(await importBackup(parseBackup(await f.text())))); } catch (err) { console.error(err); showToast(t.importError); }
              }} />
            </label>
          </div>
        </section>
        {(!account || account.expired) && <section className="field">
          {confirm ? (
            <>
              <p>{t.eraseConfirm}</p>
              <div className="actions">
                <button className="button danger" onClick={() => void eraseAll().then(() => ref.current?.close())}>{t.eraseYes}</button>
                <button className="button quiet" autoFocus onClick={() => setConfirm(false)}>{t.cancel}</button>
              </div>
            </>
          ) : <button className="button quiet danger" onClick={() => setConfirm(true)}>{t.erase}</button>}
        </section>}
        <p className="hint">{t.credits}</p>
      </div>
    </dialog>
  );
}
