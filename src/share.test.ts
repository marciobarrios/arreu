import { expect, test } from "bun:test";
import { sharePage } from "../api/_page";
import { handle } from "../api/index";

test("the public page has a preview and never trusts the name", () => {
  const html = sharePage("https://arreu.test", "abcdefghijklmnop", { name: `<script>"x"</script>`, been: 12, lang: "es", version: 7 });
  expect(html).not.toContain("<script");
  expect(html).toContain(`property="og:image" content="https://arreu.test/p/abcdefghijklmnop/cover.jpg?v=7"`);
  expect(html).toContain("12 de 195 países");
  expect(html).toContain(`name="robots" content="noindex"`);
});

test("publishing needs a session and our own origin", async () => {
  for (const method of ["PUT", "DELETE"]) {
    const send = (origin: string) => handle(new Request("https://arreu.test/api/share", { method, headers: { origin, host: "arreu.test" } }));
    expect((await send("https://evil.test")).status).toBe(403);
    expect((await send("https://arreu.test")).status).toBe(401);
  }
  expect((await handle(new Request("https://arreu.test/api/share"))).status).toBe(401);
});

test("a malformed address gets a page, in the visitor's language", async () => {
  const r = await handle(new Request("https://arreu.test/p/nope", { headers: { "accept-language": "ca-ES,ca" } }));
  expect(r.status).toBe(404);
  expect(await r.text()).toContain("Aquest passaport ja no es comparteix");
});
