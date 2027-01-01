import { useEffect, useRef, useState } from "react";
import { flag } from "../data/countries";
import { formatDate, formatKm, useLang, useT } from "../i18n";
import { type PassportData, passportData } from "../passport/pages";
import { achievements, isPast, liveTrips } from "../store/derive";
import { getState, updateProfile, useStore } from "../store/store";
import type { Status } from "../store/types";
import { type Shared, getShared, publish, unpublish } from "../store/sync";
import { useAction } from "./Account";
import { AutoText, Field, PlaceSearch } from "./fields";
import { Icon } from "./icons";
import { showToast } from "./toast";

type Kind = "sheet" | "image" | "video";
type Job = { kind: Kind; progress: number } | null;

/** These open with the text written, but a link can't carry a file: the person pastes or attaches it. */
const APPS = [
  { name: "WhatsApp", link: (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}` },
  { name: "X", link: (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}` },
];

/** The clipboard only takes PNG. Very large images are reduced, so the copy stays under the 5 MB that X takes. */
async function clipboardPng(file: File): Promise<Blob> {
  if (file.type === "image/png") return file;
  const img = await createImageBitmap(file), k = Math.min(1, Math.sqrt(2_500_000 / (img.width * img.height)));
  const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("png"))), "image/png"));
}

function ShareDialog({ file, d, onClose }: { file: File; d: PassportData; onClose: () => void }) {
  const t = useT(), ref = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState("");
  const [copyFailed, setCopyFailed] = useState(false);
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
  // On a phone the system's share sheet already lists these apps, and gives them the file.
  const showApps = !canSend || !matchMedia("(pointer: coarse)").matches;
  const paste = canCopy && !copyFailed;
  const copy = () => navigator.clipboard.write([new ClipboardItem({ "image/png": clipboardPng(file) })]);
  const download = () => Object.assign(document.createElement("a"), { href: url, download: file.name }).click();
  const openApp = async (link: string) => {
    // Copy before opening: the browser refuses once this tab loses focus.
    if (paste) await copy().catch(() => { setCopyFailed(true); download(); });
    else download();
    window.open(link, "_blank", "noopener");
  };
  return (
    <dialog ref={ref} className="share" aria-label={t.share} onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className="share-body">
        {url && (video ? <video src={url} autoPlay loop muted playsInline controls /> : <img src={url} alt={t.shareText(d.stats.been.length, d.stats.percent)} />)}
        <div className="actions">
          {canSend && <button className="button" onClick={() => navigator.share({ files: [file], text }).catch((e) => { if (e.name !== "AbortError") showToast(t.shareError); })}>{t.send}</button>}
          {canCopy && <button className={canSend ? "button quiet" : "button"} onClick={() => copy().then(() => showToast(t.copied), () => showToast(t.shareError))}>{t.copy}</button>}
          <a className="button quiet" href={url} download={file.name}>{t.download}</a>
          <button className="button quiet" onClick={() => ref.current!.close()}>{t.close}</button>
        </div>
        {showApps && (
          <div className="share-apps">
            <div className="actions">
              {APPS.map((a) => <button key={a.name} className="button quiet" onClick={() => void openApp(a.link(text))}>{a.name}</button>)}
            </div>
            <p>{paste ? t.shareAppsPaste : t.shareAppsAttach}</p>
          </div>
        )}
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
  const run = async (kind: Kind) => {
    const ctl = (abort.current = new AbortController());
    setJob({ kind, progress: 0 });
    try {
      const s = getState(), d = passportData(s, lang, s.settings.theme === "uv");
      const statuses = new Map(Object.values(s.countries).filter((c) => !c.deleted).map((c) => [c.code, c.status] as [string, Status]));
      const { canMakeVideo, makeImage, makeSheet, makeVideo } = await import("../passport/share");
      if (kind === "video" && !(await canMakeVideo())) return showToast(t.videoUnsupported);
      const f = kind === "sheet" ? await makeSheet(d, liveTrips(s).filter((x) => isPast(x)))
        : kind === "image" ? await makeImage(d, statuses)
        : await makeVideo(d, statuses, (progress) => setJob({ kind, progress }), ctl.signal);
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
      <button className="button share-sheet" disabled={!!job} onClick={() => void run("sheet")}><Icon name="passport" />{job?.kind === "sheet" ? t.making : t.shareSheet}</button>
      <p className="hint">{t.shareSheetHint}</p>
      <div className="pair">
        <button className="button" disabled={!!job} onClick={() => void run("image")}><Icon name="image" />{job?.kind === "image" ? t.making : t.shareImage}</button>
        <button className="button" disabled={!!job} onClick={() => void run("video")}><Icon name="video" />{job?.kind === "video" ? t.makingVideo(job.progress) : t.shareVideo}</button>
      </div>
      {file && <ShareDialog file={file.file} d={file.d} onClose={() => setFile(null)} />}
    </section>
  );
}

/** A page anyone with the link can open. It is a copy: it changes only when the person asks. */
function PublicLink({ onAccount }: { onAccount: () => void }) {
  const t = useT(), lang = useLang(), signedIn = useStore((s) => !!s.account && !s.account.expired), { busy, error, act } = useAction();
  const [shared, setShared] = useState<Shared | null>(), [confirm, setConfirm] = useState(false);
  const load = () => act(async () => setShared(await getShared()));
  useEffect(() => { setShared(undefined); if (signedIn) void load(); }, [signedIn]);
  const save = () => act(async () => {
    const s = getState(), d = passportData(s, lang, s.settings.theme === "uv");
    const { makePublic } = await import("../passport/share");
    const images = await makePublic(d, liveTrips(s).filter((x) => isPast(x)));
    setShared(await publish({ name: d.name, been: d.stats.been.length, lang, ...images }));
    showToast(shared ? t.link.updated : t.link.created);
  });
  const url = shared ? `${location.origin}/p/${shared.token}` : "";
  const send = (link: (text: string) => string) => link(`${t.link.text} ${url}`);
  return (
    <section className="field">
      <h2 className="label">{t.link.title}</h2>
      <p className="hint">{t.link.hint}</p>
      {!signedIn ? (
        <>
          <p>{t.link.needAccount}</p>
          <div className="actions"><button className="button quiet" onClick={onAccount}>{t.account.enter}</button></div>
        </>
      ) : shared ? (
        <>
          <p className="share-link"><a href={url} target="_blank" rel="noopener">{url.replace(/^https?:\/\//, "")}</a><br /><span className="hint">{t.link.date(formatDate(shared.updatedAt, lang))}</span></p>
          {confirm ? (
            <>
              <p>{t.link.removeConfirm}</p>
              <div className="actions">
                <button className="button danger" disabled={busy} onClick={() => void act(async () => { await unpublish(); setShared(null); }).then(() => setConfirm(false))}>{t.link.remove}</button>
                <button className="button quiet" autoFocus disabled={busy} onClick={() => setConfirm(false)}>{t.cancel}</button>
              </div>
            </>
          ) : (
            <div className="actions">
              <button className="button" onClick={() => navigator.clipboard.writeText(url).then(() => showToast(t.link.copied), () => showToast(t.link.copyError))}>{t.link.copy}</button>
              {APPS.map((a) => <a key={a.name} className="button quiet" href={send(a.link)} target="_blank" rel="noopener">{a.name}</a>)}
              <button className="button quiet" disabled={busy} onClick={() => void save()}>{busy ? t.making : t.link.update}</button>
              <button className="button quiet danger" disabled={busy} onClick={() => setConfirm(true)}>{t.link.remove}</button>
            </div>
          )}
        </>
      ) : (
        // Undefined: we could not ask yet whether there is one.
        <div className="actions">
          {shared === null ? <button className="button" disabled={busy} onClick={() => void save()}>{busy ? t.making : t.link.create}</button>
            : <button className="button quiet" disabled={busy} onClick={() => void load()}>{busy ? t.link.loading : t.link.retry}</button>}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

export function PassportPanel({ d, onAccount }: { d: PassportData; onAccount: () => void }) {
  const t = useT(), lang = useLang(), data = useStore((s) => s), s = d.stats, home = data.profile.home;
  return (
    <div className="passport-panel">
      <Field label={t.passportName}>{(id) => <AutoText id={id} value={data.profile.name} placeholder={t.passportNameHint} maxLength={60} autoComplete="name" onSave={(name) => updateProfile({ name })} />}</Field>
      <Share />
      <PublicLink onAccount={onAccount} />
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
