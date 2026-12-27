import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { type Plugin, defineConfig, loadEnv } from "vite";

const SITE_URL = process.env.SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:4173");

/** Fills absolute URLs in the HTML and writes the service worker with the list of files to keep offline. */
function site(): Plugin {
  return {
    name: "arreu-site",
    transformIndexHtml: (html) => html.replaceAll("%SITE_URL%", SITE_URL),
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f) || /latin(-ext)?-.*\.woff2$/.test(f)).map((f) => `/${f}`);
      const assets = ["/", "/geo/world.geo", "/geo/cities.tsv", "/icon.svg", "/manifest.webmanifest", ...files];
      const hash = createHash("sha256").update(JSON.stringify(assets));
      for (const f of ["geo/world.geo", "geo/cities.tsv", "icon.svg"]) hash.update(readFileSync(`public/${f}`));
      const version = hash.digest("hex").slice(0, 12);
      this.emitFile({
        type: "asset", fileName: "sw.js",
        source: `const V="arreu-${version}",A=${JSON.stringify(assets)};
addEventListener("install",e=>e.waitUntil(caches.open(V).then(c=>c.addAll(A.map(u=>new Request(u,{cache:"reload"})))).then(()=>skipWaiting())));
addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith("arreu-")&&n!==V).map(n=>caches.delete(n)))).then(()=>clients.claim())));
addEventListener("fetch",e=>{const r=e.request,u=new URL(r.url);if(r.method!=="GET"||u.origin!==location.origin)return;
if(r.mode==="navigate")return e.respondWith(fetch(r).catch(()=>caches.match("/")));
e.respondWith(caches.match(r,{ignoreSearch:true}).then(h=>h||fetch(r)))});`,
      });
      this.emitFile({ type: "asset", fileName: "robots.txt", source: `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n` });
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${SITE_URL}/</loc></url></urlset>\n` });
    },
  };
}

/** Serves api/index.ts in development, with the variables from .env.local. */
function api(): Plugin {
  return {
    name: "arreu-api",
    configureServer(server) {
      Object.assign(process.env, { ...loadEnv("development", process.cwd(), ""), ...process.env });
      server.middlewares.use(async (req, res, next) => {
        if (!/^\/(api|p)\//.test(req.url ?? "")) return next();
        const { handle } = await server.ssrLoadModule("/api/index.ts");
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c);
        const reply: Response = await handle(new Request(`http://${req.headers.host}${req.url}`, {
          method: req.method, headers: req.headers as Record<string, string>, ...(chunks.length && { body: Buffer.concat(chunks) }),
        }));
        res.writeHead(reply.status, Object.fromEntries(reply.headers));
        res.end(Buffer.from(await reply.arrayBuffer()));
      });
    },
  };
}

export default defineConfig({ plugins: [react(), site(), api()], build: { target: "es2023" } });
