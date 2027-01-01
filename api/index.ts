/**
 * The whole backend: sign in with an email code, sync, photos and shared passports.
 * Neon Auth makes and checks the codes, and hands them to our webhook to send them with Resend. After that we keep our own session, because Neon's lasts a week
 * and people open a travel app a few times a year.
 */
import { createPublicKey, type KeyObject, verify } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { AwsClient } from "aws4fetch";
import { codeEmail, readLang } from "./_email.js";
import { gonePage, sharePage } from "./_page.js";

const COOKIE = "__Host-arreu";
const MAX_BODY = 4_000_000, MAX_RECORD = 300_000, MAX_PHOTO = 3_000_000;
const ID = /^[\w-]{1,100}$/;
const EMAIL = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[^\s@<>"]{2,}$/;

const env = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Problem(503, "not-configured");
  return v;
};
class Problem extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

const query = (text: string, params: unknown[]) => neon(env("DATABASE_URL")).query(text, params) as Promise<Record<string, any>[]>;
const call = async (fn: string, ...params: unknown[]) =>
  (await query(`select arreu.${fn}(${params.map((_, i) => `$${i + 1}`).join(",")}) as v`, params))[0].v;

const hex = (b: ArrayBuffer) => `\\x${Buffer.from(b).toString("hex")}`;
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const cookie = (value: string, maxAge: number) => ({ "set-cookie": `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax` });

async function session(req: Request) {
  const token = req.headers.get("cookie")?.match(new RegExp(`(?:^|; )${COOKIE}=([\\w-]{43})(?:;|$)`))?.[1];
  if (!token) throw new Problem(401, "signed-out");
  return sha256(token);
}

async function body(req: Request, max: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(req.headers.get("content-length")) > max) throw new Problem(413, "too-big");
  const b = new Uint8Array(await req.arrayBuffer());
  if (b.length > max) throw new Problem(413, "too-big");
  return b;
}
async function fields(req: Request, max = 2000): Promise<any> {
  try {
    // Postgres can't store the null character.
    const v = JSON.parse(new TextDecoder().decode(await body(req, max)).replaceAll("\\u0000", ""));
    if (v && typeof v === "object") return v;
  } catch (e) {
    if (e instanceof Problem) throw e;
  }
  throw new Problem(400, "bad-request");
}

// ------------------------------------------------------------ sign in

/** Only two of Neon Auth's endpoints are reachable, and only through here. */
async function auth(path: string, payload: unknown, agent = "Arreu") {
  const base = env("NEON_AUTH_BASE_URL");
  return fetch(`${base}/${path}`, {
    method: "POST", body: JSON.stringify(payload),
    headers: { "content-type": "application/json", origin: new URL(base).origin, "user-agent": agent },
    signal: AbortSignal.timeout(20000),
  });
}

const readEmail = (v: unknown) => {
  const email = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!EMAIL.test(email)) throw new Problem(400, "bad-email");
  return email;
};
async function throttle(req: Request, what: string, email: string, perIp: number, perEmail: number) {
  const ip = req.headers.get("x-real-ip") ?? "local";
  const ok = await Promise.all([
    call("allow", await sha256(`${what} ip ${ip}`), perIp, 3600),
    call("allow", await sha256(`${what} email ${email}`), perEmail, 3600),
  ]);
  if (ok.includes(false)) throw new Problem(429, "too-many");
}

async function sendCode(req: Request) {
  const f = await fields(req), email = readEmail(f.email);
  await throttle(req, "send", email, 15, 5);
  // Neon repeats the user agent to the webhook: it is how the webhook learns the language and which request this is.
  const id = crypto.randomUUID();
  const r = await auth("email-otp/send-verification-otp", { email, type: "sign-in" }, `Arreu/${readLang(f.lang)} ${id}`);
  if (!r.ok) {
    console.error("send code", r.status, (await r.text()).slice(0, 300));
    throw new Problem(r.status === 429 ? 429 : 502, r.status === 429 ? "too-many" : "send-failed");
  }
  // Neon answers 200 even when the webhook fails, so we ask whether the email really left.
  if (process.env.RESEND_API_KEY && (await markSent(id))) throw new Problem(502, "send-failed");
  return json({ ok: true });
}
/** True the first time: the webhook marks the request when Resend takes the email. */
const markSent = async (id: string) => (await call("allow", await sha256(`sent ${id}`), 1, 600)) as boolean;

const keys = new Map<string, KeyObject>();
/** Checks that a webhook comes from our Neon Auth. https://neon.com/docs/auth/guides/webhooks */
async function signed(req: Request, raw: Uint8Array) {
  const [signature, kid, time] = ["signature", "signature-kid", "timestamp"].map((h) => req.headers.get(`neon-better-auth-${h}`) ?? "");
  const [head, empty, sig] = signature.split(".");
  if (!head || empty !== "" || !sig || !kid || !(Math.abs(Date.now() - Number(time)) < 300_000)) return false;
  if (!keys.has(kid)) {
    const r = await fetch(`${env("NEON_AUTH_BASE_URL")}/.well-known/jwks.json`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`JWKS ${r.status}`);
    for (const k of ((await r.json()) as { keys: (JsonWebKey & { kid: string })[] }).keys) keys.set(k.kid, createPublicKey({ key: k as any, format: "jwk" }));
  }
  const key = keys.get(kid), b64 = (v: string | Uint8Array) => Buffer.from(v as string).toString("base64url");
  return key?.asymmetricKeyType === "ed25519" && verify(null, Buffer.from(`${head}.${b64(`${time}.${b64(raw)}`)}`), key, Buffer.from(sig, "base64url"));
}

async function webhook(req: Request) {
  const raw = await body(req, 50_000);
  if (!(await signed(req, raw))) throw new Problem(401, "bad-signature");
  const { event_id, event_type, user, event_data: d } = JSON.parse(new TextDecoder().decode(raw));
  if (event_type !== "send.otp" || d.otp_type !== "sign-in") return json({ ok: true });
  const [, lang, id] = /^Arreu\/(\w+)(?: ([\w-]{36}))?$/.exec(d.user_agent ?? "") ?? [];
  const minutes = Math.max(1, Math.round((Date.parse(d.expires_at) - Date.now()) / 60_000));
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    // Neon repeats the event if we are slow. The key keeps that from sending two emails.
    headers: { authorization: `Bearer ${env("RESEND_API_KEY")}`, "content-type": "application/json", "idempotency-key": event_id, "user-agent": "arreu" },
    body: JSON.stringify({ from: "Arreu <no-reply@arreu.app>", to: user.email, ...codeEmail(readLang(lang), d.otp_code, minutes) }),
    signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) {
    console.error("resend", r.status, (await r.text()).slice(0, 300));
    throw new Problem(502, "send-failed");
  }
  if (id) await markSent(id);
  return json({ ok: true });
}

async function verifyCode(req: Request) {
  const f = await fields(req), email = readEmail(f.email);
  if (typeof f.code !== "string" || !/^\d{6}$/.test(f.code)) throw new Problem(400, "bad-code");
  await throttle(req, "verify", email, 40, 15);
  const r = await auth("sign-in/email-otp", { email, otp: f.code });
  if (!r.ok) {
    console.error("verify code", r.status, (await r.text()).slice(0, 300));
    if (r.status >= 500) throw new Problem(502, "verify-failed");
    throw new Problem(r.status === 429 ? 429 : 400, r.status === 429 ? "too-many" : "bad-code");
  }
  const { user } = (await r.json()) as { user: { id: string; email: string } };
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  await call("sign_in", await sha256(token), user.id);
  return json({ id: user.id, email: user.email }, 200, cookie(token, 180 * 86400));
}

async function signOut(req: Request) {
  await call("sign_out", await session(req));
  return json({ ok: true }, 200, cookie("", 0));
}

// ------------------------------------------------------------ sync

const KINDS = ["country", "trip", "profile"];
function readChange(c: any) {
  const time = Date.parse(c?.data?.updatedAt), year = new Date(time).getUTCFullYear();
  if (!KINDS.includes(c?.kind) || typeof c.id !== "string" || !ID.test(c.id) || !(year >= 1970 && year < 3000)) throw new Problem(400, "bad-request");
  if (JSON.stringify(c.data).length > MAX_RECORD) throw new Problem(413, "too-big");
  return { kind: c.kind, id: c.id, data: { ...c.data, updatedAt: new Date(time).toISOString() } };
}

async function sync(req: Request) {
  const hash = await session(req), f = await fields(req, MAX_BODY);
  if (!Number.isSafeInteger(f.since) || f.since < 0 || !Array.isArray(f.changes) || f.changes.length > 500) throw new Problem(400, "bad-request");
  const result = await call("sync", hash, f.since, JSON.stringify(f.changes.map(readChange)));
  if (!result) throw new Problem(401, "signed-out");
  const { orphans, ...rest } = result;
  if (orphans.length) {
    try { await dropPhotos(hash, result.user, orphans.slice(0, 50)); } catch (e) { console.error("orphan photos", e); }
  }
  return json(rest);
}

// ------------------------------------------------------------ photos

const storage = (key: string, init: RequestInit = {}) =>
  new AwsClient({ accessKeyId: env("STORAGE_KEY_ID"), secretAccessKey: env("STORAGE_SECRET"), region: env("STORAGE_REGION"), service: "s3", retries: 2 })
    .fetch(`${env("STORAGE_ENDPOINT")}/photos/${key}`, { ...init, signal: AbortSignal.timeout(20000) });

async function dropPhotos(hash: string, user: string, ids: string[]) {
  const gone = await Promise.all(ids.map(async (id) => {
    const r = await storage(`${user}/${id}`, { method: "DELETE" });
    return r.ok || r.status === 404 ? id : null;
  }));
  const done = gone.filter((id) => id !== null);
  await call("photo_drop", hash, done);
  if (done.length < ids.length) throw new Problem(502, "storage-failed");
}

const photoId = (url: URL) => {
  const id = url.searchParams.get("id") ?? "";
  if (!ID.test(id)) throw new Problem(400, "bad-request");
  return id;
};

async function putPhoto(req: Request, url: URL) {
  const hash = await session(req), id = photoId(url), data = await body(req, MAX_PHOTO);
  if (!isJpeg(data)) throw new Problem(415, "not-a-jpeg");
  const user = await call("photo_add", hash, id);
  if (!user) throw new Problem(401, "signed-out");
  if (user === "full") throw new Problem(409, "full");
  const r = await storage(`${user}/${id}`, { method: "PUT", body: data, headers: { "content-type": "image/jpeg" } });
  if (!r.ok) {
    console.error("put photo", r.status, (await r.text()).slice(0, 300));
    throw new Problem(502, "storage-failed");
  }
  return json({ ok: true });
}

async function getPhoto(req: Request, url: URL) {
  const user = await call("whoami", await session(req));
  if (!user) throw new Problem(401, "signed-out");
  const r = await storage(`${user}/${photoId(url)}`);
  if (r.status === 404) throw new Problem(404, "not-found");
  if (!r.ok) throw new Problem(502, "storage-failed");
  return new Response(r.body, { headers: { "content-type": "image/jpeg", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}

async function deleteAccount(req: Request) {
  const hash = await session(req), user = await call("whoami", hash);
  if (!user) throw new Problem(401, "signed-out");
  const ids: string[] = await call("photo_ids", hash);
  for (let i = 0; i < ids.length; i += 25) await dropPhotos(hash, user, ids.slice(i, i + 25));
  await call("delete_account", hash);
  return json({ ok: true }, 200, cookie("", 0));
}

// ------------------------------------------------------------ shared passport

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

async function getShare(req: Request) {
  const hash = await session(req);
  if (!(await call("whoami", hash))) throw new Problem(401, "signed-out");
  return json({ share: await call("share_mine", hash) });
}

/** Publishes the passport or replaces the published one, which keeps its address. */
async function putShare(req: Request) {
  const hash = await session(req), user = await call("whoami", hash);
  if (!user) throw new Problem(401, "signed-out");
  if (!(await call("allow", await sha256(`share ${user}`), 30, 3600))) throw new Problem(429, "too-many");
  const raw = await body(req, MAX_BODY);
  const f = await new Response(raw, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData().catch(() => { throw new Problem(400, "bad-request"); });
  const file = async (key: string) => {
    const v = f.get(key);
    if (!v || typeof v === "string") throw new Problem(400, "bad-request");
    const b = new Uint8Array(await v.arrayBuffer());
    if (!isJpeg(b)) throw new Problem(415, "not-a-jpeg");
    return hex(b.buffer);
  };
  const been = Number(f.get("been")), name = String(f.get("name") ?? "").replaceAll("\0", "").trim().slice(0, 80);
  if (!Number.isInteger(been) || been < 0 || been > 195) throw new Problem(400, "bad-request");
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString("base64url");
  const share = await call("share_put", hash, token, name, been, readLang(f.get("lang")), await file("cover"), await file("passport"));
  if (!share) throw new Problem(401, "signed-out");
  return json({ share });
}

async function deleteShare(req: Request) {
  const hash = await session(req);
  if (!(await call("whoami", hash))) throw new Problem(401, "signed-out");
  await call("share_drop", hash);
  return json({ ok: true });
}

/** What anyone with the link can open: the page and its two images. */
async function publicShare(req: Request, url: URL) {
  const [, token, image] = /^\/p\/([\w-]{16})(?:\/(cover|passport)\.jpg)?\/?$/.exec(url.pathname) ?? [];
  if (token && image) {
    const data: string | null = await call("share_image", token, image);
    if (!data) throw new Problem(404, "not-found");
    // Short, so a removed passport disappears soon.
    return new Response(Buffer.from(data, "base64"), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=60, s-maxage=60", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" } });
  }
  const share = token ? await call("share_page", token) : null;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const origin = `${/^localhost(:|$)/.test(host) ? "http" : "https"}://${/^[\w.:-]+$/.test(host) ? host : url.host}`;
  const html = share ? sharePage(origin, token, { ...share, lang: readLang(share.lang) }) : gonePage(readLang(req.headers.get("accept-language")?.slice(0, 2)));
  return new Response(html, { status: share ? 200 : 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

// ------------------------------------------------------------ routes

const routes: Record<string, (req: Request, url: URL) => Promise<Response>> = {
  "POST /api/code": sendCode,
  "POST /api/verify": verifyCode,
  "POST /api/webhook": webhook,
  "POST /api/sign-out": signOut,
  "POST /api/sync": sync,
  "PUT /api/photo": putPhoto,
  "GET /api/photo": getPhoto,
  "DELETE /api/account": deleteAccount,
  "GET /api/share": getShare,
  "PUT /api/share": putShare,
  "DELETE /api/share": deleteShare,
};

export async function handle(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url), route = /^(GET|HEAD)$/.test(req.method) && url.pathname.startsWith("/p/") ? publicShare : routes[`${req.method} ${url.pathname}`];
    if (!route) throw new Problem(404, "not-found");
    if (req.method !== "GET" && route !== webhook && route !== publicShare) {
      // The cookie travels by itself, so only our own pages may change anything.
      const origin = req.headers.get("origin"), host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
      if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) throw new Problem(403, "bad-origin");
    }
    return await route(req, url);
  } catch (e) {
    if (e instanceof Problem) return json({ error: e.code }, e.status);
    console.error(e);
    return json({ error: "failed" }, 500);
  }
}

export default { fetch: handle };
