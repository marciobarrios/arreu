import { afterAll, beforeAll, expect, test } from "bun:test";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { handle } from "../api/index";

const { publicKey, privateKey } = generateKeyPairSync("ed25519"), other = generateKeyPairSync("ed25519").privateKey;
const realFetch = globalThis.fetch, sent: { headers: Record<string, string>; body: any }[] = [];
let resend = 200;

beforeAll(() => {
  process.env.NEON_AUTH_BASE_URL = "https://auth.test/x";
  process.env.RESEND_API_KEY = "re_test";
  globalThis.fetch = (async (url: string, init: any) => {
    if (url === "https://auth.test/x/.well-known/jwks.json") return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1" }] });
    if (url !== "https://api.resend.com/emails") throw new Error(`Unexpected request to ${url}`);
    sent.push({ headers: init.headers, body: JSON.parse(init.body) });
    return Response.json({}, { status: resend });
  }) as unknown as typeof fetch;
});
afterAll(() => { globalThis.fetch = realFetch; delete process.env.RESEND_API_KEY; });

const event = (agent = "Arreu/es", type = "sign-in") => JSON.stringify({
  event_id: randomUUID(), event_type: "send.otp", user: { email: "a@example.com" },
  event_data: { otp_code: "482913", otp_type: type, expires_at: new Date(Date.now() + 600_000).toISOString(), user_agent: agent },
});
function post(raw: string, { key = privateKey, time = Date.now(), body = raw, kid = "k1" } = {}) {
  const b64 = (s: string) => Buffer.from(s).toString("base64url"), head = b64('{"alg":"EdDSA"}');
  const sig = sign(null, Buffer.from(`${head}.${b64(`${time}.${b64(raw)}`)}`), key).toString("base64url");
  return handle(new Request("https://arreu.test/api/webhook", {
    method: "POST", body,
    headers: { "neon-better-auth-signature": `${head}..${sig}`, "neon-better-auth-signature-kid": kid, "neon-better-auth-timestamp": String(time) },
  }));
}

test("sends the code in the language of the app, or in English", async () => {
  for (const [agent, subject] of [["Arreu/ca", "482913 és el teu codi d'Arreu"], ["Arreu/es", "482913 es tu código de Arreu"], ["Arreu/toString", "482913 is your Arreu code"], ["Mozilla/5.0", "482913 is your Arreu code"]]) {
    const raw = event(agent);
    expect((await post(raw)).status).toBe(200);
    const { headers, body } = sent.pop()!;
    expect(body).toMatchObject({ to: "a@example.com", subject });
    expect(body.text).toContain("10 min");
    expect(headers["idempotency-key"]).toBe(JSON.parse(raw).event_id);
  }
});

test("refuses events that Neon did not sign", async () => {
  const bad = [{ key: other }, { time: Date.now() - 600_000 }, { body: event("Arreu/ca") }, { kid: "nope" }];
  for (const b of bad) expect((await post(event(), b)).status).toBe(401);
  expect((await handle(new Request("https://arreu.test/api/webhook", { method: "POST", body: event() }))).status).toBe(401);
  expect(sent).toHaveLength(0);
});

test("ignores other codes and reports when Resend refuses", async () => {
  expect((await post(event("Arreu/es", "forget-password"))).status).toBe(200);
  expect(sent).toHaveLength(0);
  resend = 429;
  expect((await post(event())).status).toBe(502);
});
