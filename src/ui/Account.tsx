import { type FormEvent, useEffect, useState } from "react";
import { useLang, useT } from "../i18n";
import { useStore } from "../store/store";
import { ApiError, deleteAccount, sendCode, signIn, signOut, sync, useSyncStatus } from "../store/sync";
import { Field } from "./fields";
import { showToast } from "./toast";

/** Optional: signing in with an email code keeps the data in sync between devices. */
export function Account() {
  const t = useT(), account = useStore((s) => s.account);
  return (
    <section className="field account">
      <h2 className="label">{t.account.title}</h2>
      {account && !account.expired ? <SignedIn /> : <SignIn />}
    </section>
  );
}

/** Runs something that calls the server and turns a failure into a message. */
export function useAction() {
  const t = useT();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      if (!(e instanceof ApiError)) console.error(e);
      const code = e instanceof ApiError ? e.code : "";
      setError((t.account.errors as Record<string, string>)[code] ?? t.account.errors.failed);
    }
    setBusy(false);
  };
  return { busy, error, act };
}

function SignIn() {
  const t = useT(), account = useStore((s) => s.account), { busy, error, act } = useAction();
  const [email, setEmail] = useState(account?.email ?? ""), [code, setCode] = useState("");
  const [sent, setSent] = useState(false), [wait, setWait] = useState(0);
  useEffect(() => {
    if (!wait) return;
    const id = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);
  const send = () => act(async () => { await sendCode(email.trim()); setSent(true); setCode(""); setWait(30); });
  const enter = (value: string) => act(async () => { await signIn(email.trim(), value); showToast(t.account.welcome); });
  const submit = (e: FormEvent) => { e.preventDefault(); if (!busy) void (sent ? enter(code) : send()); };

  if (!sent) return (
    <form className="field" onSubmit={submit}>
      <p>{account ? t.account.expired : t.account.text}</p>
      <Field label={t.account.email} error={error}>
        {(id) => <input id={id} type="email" required autoComplete="email" inputMode="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <div className="actions"><button className="button" disabled={busy}>{busy ? t.account.sending : t.account.send}</button></div>
      <p className="hint">{t.account.privacy}</p>
    </form>
  );
  return (
    <form className="field" onSubmit={submit}>
      <Field label={t.account.code} error={error}>
        {(id) => (
          <>
            <p className="hint">{t.account.sent(email.trim())}</p>
            <input
              id={id} className="code" type="text" required autoFocus autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                setCode(v);
                if (v.length === 6 && code.length < 6 && !busy) void enter(v);
              }}
            />
          </>
        )}
      </Field>
      <div className="actions">
        <button className="button" disabled={busy}>{busy ? t.account.checking : t.account.enter}</button>
        <button type="button" className="button quiet" disabled={busy || wait > 0} onClick={() => void send()}>{t.account.resend}{wait > 0 && ` (${wait})`}</button>
        <button type="button" className="button quiet" onClick={() => setSent(false)}>{t.account.otherEmail}</button>
      </div>
    </form>
  );
}

function SignedIn() {
  const t = useT(), lang = useLang(), account = useStore((s) => s.account)!, status = useSyncStatus(), { busy, error, act } = useAction();
  const [confirm, setConfirm] = useState<"out" | "delete" | null>(null);
  const time = account.syncedAt && new Date(account.syncedAt).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" });
  const line = { busy: t.account.busy, offline: t.account.offline, error: t.account.syncError, idle: time ? t.account.synced(time) : t.account.busy }[status];
  return (
    <>
      <p><b>{account.email}</b><br /><span className={status === "error" ? "error" : "hint"} role="status">{line}</span></p>
      {error && <p className="error" role="alert">{error}</p>}
      {confirm ? (
        <>
          <p>{confirm === "out" ? t.account.outConfirm : t.account.deleteConfirm}</p>
          <div className="actions">
            <button
              className={`button ${confirm === "delete" ? "danger" : ""}`} disabled={busy}
              onClick={() => void act(confirm === "out" ? signOut : deleteAccount).then(() => setConfirm(null))}
            >{confirm === "out" ? t.account.out : t.account.deleteYes}</button>
            <button className="button quiet" autoFocus disabled={busy} onClick={() => setConfirm(null)}>{t.cancel}</button>
          </div>
        </>
      ) : (
        <div className="actions">
          <button className="button quiet" disabled={status === "busy"} onClick={() => void sync().catch(() => {})}>{t.account.now}</button>
          <button className="button quiet" onClick={() => setConfirm("out")}>{t.account.out}</button>
          <button className="button quiet danger" onClick={() => setConfirm("delete")}>{t.account.delete}</button>
        </div>
      )}
    </>
  );
}
