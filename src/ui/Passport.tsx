import { useEffect, useRef, useState } from "react";
import { flag } from "../data/countries";
import { formatKm, useLang, useT } from "../i18n";
import { type PassportData, passportData } from "../passport/pages";
import { achievements } from "../store/derive";
import { getState, updateProfile, useStore } from "../store/store";
import type { Status } from "../store/types";
import { AutoText, Field, PlaceSearch } from "./fields";
import { Icon } from "./icons";
import { showToast } from "./toast";

type Job = { kind: "image" | "video"; progress: number } | null;

function ShareDialog({ file, d, onClose }: { file: File; d: PassportData; onClose: () => void }) {
  const t = useT(), ref = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState("");
  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    ref.current!.showModal();
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const video = file.type.startsWith("video");
  const text = `${t.shareText(d.stats.been.length, d.stats.percent)} ${location.origin}`;
  const canSend = !!navigator.canShare?.({ files: [file] });
  const canCopy = !video && typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;
  return (
    <dialog ref={ref} className="share" aria-label={t.share} onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className="share-body">
        {url && (video ? <video src={url} autoPlay loop muted playsInline controls /> : <img src={url} alt={t.shareText(d.stats.been.length, d.stats.percent)} />)}
        <div className="actions">
          {canSend && <button className="button" onClick={() => navigator.share({ files: [file], text }).catch((e) => { if (e.name !== "AbortError") showToast(t.shareError); })}>{t.send}</button>}
          {canCopy && <button className={canSend ? "button quiet" : "button"} onClick={() => navigator.clipboard.write([new ClipboardItem({ "image/png": file })]).then(() => showToast(t.copied), () => showToast(t.shareError))}>{t.copy}</button>}
          <a className="button quiet" href={url} download={file.name}>{t.download}</a>
          <button className="button quiet" onClick={() => ref.current!.close()}>{t.close}</button>
        </div>
      </div>
    </dialog>
  );
}

function Share() {
  const t = useT(), lang = useLang();
  const [job, setJob] = useState<Job>(null);
  const [file, setFile] = useState<{ file: File; d: PassportData } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const run = async (kind: "image" | "video") => {
    const ctl = (abort.current = new AbortController());
    setJob({ kind, progress: 0 });
    try {
      const s = getState(), d = passportData(s, lang, s.settings.theme === "uv");
      const statuses = new Map(Object.values(s.countries).filter((c) => !c.deleted).map((c) => [c.code, c.status] as [string, Status]));
      const { canMakeVideo, makeImage, makeVideo } = await import("../passport/share");
      if (kind === "video" && !(await canMakeVideo())) return showToast(t.videoUnsupported);
      const f = kind === "image" ? await makeImage(d, statuses) : await makeVideo(d, statuses, (progress) => setJob({ kind, progress }), ctl.signal);
      if (!ctl.signal.aborted) setFile({ file: f, d });
    } catch (e) {
      if (!ctl.signal.aborted) { console.error(e); showToast(t.shareError); }
    } finally {
      setJob(null);
    }
  };
  return (
    <section className="field">
      <h2 className="label">{t.share}</h2>
      <div className="pair">
        <button className="button" disabled={!!job} onClick={() => void run("image")}><Icon name="image" />{job?.kind === "image" ? t.making : t.shareImage}</button>
        <button className="button" disabled={!!job} onClick={() => void run("video")}><Icon name="video" />{job?.kind === "video" ? t.makingVideo(job.progress) : t.shareVideo}</button>
      </div>
      {file && <ShareDialog file={file.file} d={file.d} onClose={() => setFile(null)} />}
    </section>
  );
}

export function PassportPanel({ d }: { d: PassportData }) {
  const t = useT(), lang = useLang(), data = useStore((s) => s), s = d.stats, home = data.profile.home;
  return (
    <div className="passport-panel">
      <Field label={t.passportName}>{(id) => <AutoText id={id} value={data.profile.name} placeholder={t.passportNameHint} maxLength={60} autoComplete="name" onSave={(name) => updateProfile({ name })} />}</Field>
      <Share />
      <Field label={t.home}>
        {(id) => home ? (
          <div className="inline chosen"><b>{flag(home.cc)} {home.name}</b><button className="icon small" aria-label={t.remove(home.name)} onClick={() => updateProfile({ home: undefined })}><Icon name="close" size={16} /></button></div>
        ) : <PlaceSearch id={id} hint={t.homeHint} onPick={(p) => updateProfile({ home: p })} />}
      </Field>
      <section className="field">
        <h2 className="label">{t.continentsTitle}</h2>
        <dl className="continents">
          {s.byContinent.map((c) => (
            <div key={c.id}>
              <dt>{t.continents[c.id]}</dt><dd className="num">{c.been}/{c.total}</dd>
              <i className="bar" style={{ "--v": c.been / c.total } as React.CSSProperties} />
            </div>
          ))}
        </dl>
        {s.km > 0 && <p className="facts"><span>{t.tripCount(s.trips)}</span><span>{t.places(s.places)}</span><span>{formatKm(s.km, lang)}</span></p>}
      </section>
      <section className="field">
        <h2 className="label">{t.achievementsTitle}</h2>
        <ul className="achievements">
          {achievements(data, s).map((a) => (
            <li key={a.id} data-done={a.done || undefined}>
              <span className="seal" aria-hidden="true">{a.done && <Icon name="check" size={16} />}</span>
              <span><b>{t.achievements[a.id][0]}</b><small>{t.achievements[a.id][1]}</small></span>
              {!a.done && <span className="num">{a.id === "around" ? `${Math.floor((a.value / a.goal) * 100)}%` : `${a.value}/${a.goal}`}</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
