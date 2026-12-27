/** The public page of a shared passport. Plain HTML, so chats and social networks can read its preview. */
import type { EmailLang as Lang } from "./_email.js";

const TEXTS = {
  ca: { title: (n: string) => (n ? `El passaport de ${n}` : "Un passaport d'Arreu"), count: (b: number) => `${b} de 195 països`, make: "Fes el teu", gone: "Aquest passaport ja no es comparteix", goneText: "Qui el va publicar n'ha retirat l'enllaç, o l'adreça no és correcta." },
  es: { title: (n: string) => (n ? `El pasaporte de ${n}` : "Un pasaporte de Arreu"), count: (b: number) => `${b} de 195 países`, make: "Haz el tuyo", gone: "Este pasaporte ya no se comparte", goneText: "Quien lo publicó ha retirado el enlace, o la dirección no es correcta." },
  en: { title: (n: string) => (n ? `${n}'s passport` : "An Arreu passport"), count: (b: number) => `${b} of 195 countries`, make: "Make yours", gone: "This passport is no longer shared", goneText: "The person who published it has removed the link, or the address is wrong." },
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (lang: Lang, title: string, head: string, body: string) => `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<meta name="robots" content="noindex"><link rel="icon" href="/icon.svg" type="image/svg+xml">${head}
<style>:root{color-scheme:light dark;--bg:#e2e6ee;--ink:#123c4a;--on:#eff3f5}@media (prefers-color-scheme:dark){:root{--bg:#0a0726;--ink:#e9e7ff;--on:#120d3a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.5 system-ui,sans-serif}
header,main{max-width:900px;margin:auto;padding:16px}header{display:flex;justify-content:space-between;align-items:center;gap:16px}
.mark,h1{font-family:"Bodoni 72",Didot,Georgia,serif;font-weight:600}.mark{font-size:30px;color:inherit;text-decoration:none}h1{font-size:28px;line-height:1.2;margin:0 0 4px;overflow-wrap:anywhere}p{margin:0 0 18px}
.button{display:inline-flex;align-items:center;min-height:46px;padding:8px 18px;border-radius:6px;background:var(--ink);color:var(--on);font-weight:600;text-decoration:none}
a:focus-visible{outline:2px solid #5b4a9e;outline-offset:3px}img{display:block;width:100%;height:auto;border-radius:8px}</style></head>
<body><header><a class="mark" href="/">Arreu</a><a class="button" href="/">${TEXTS[lang].make}</a></header><main>${body}</main></body></html>`;

export function sharePage(origin: string, token: string, s: { name: string; been: number; lang: Lang; version: number }) {
  const t = TEXTS[s.lang], title = t.title(s.name), count = t.count(s.been), url = `${origin}/p/${token}`, cover = `${url}/cover.jpg?v=${s.version}`;
  const meta = (key: string, name: string, value: string) => `<meta ${key}="${name}" content="${esc(value)}">`;
  return page(s.lang, title, [
    meta("name", "description", count), meta("property", "og:type", "website"), meta("property", "og:site_name", "Arreu"), meta("property", "og:title", title), meta("property", "og:description", count),
    meta("property", "og:url", url), meta("property", "og:image", cover), meta("property", "og:image:width", "1200"), meta("property", "og:image:height", "630"), meta("name", "twitter:card", "summary_large_image"),
  ].join(""), `<h1>${esc(title)}</h1><p>${count}</p><img src="/p/${token}/passport.jpg?v=${s.version}" alt="${esc(`${title}: ${count}`)}">`);
}

export const gonePage = (lang: Lang) => page(lang, TEXTS[lang].gone, "", `<h1>${TEXTS[lang].gone}</h1><p>${TEXTS[lang].goneText}</p>`);
