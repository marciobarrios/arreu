/** The email with the sign-in code, in the three languages of the app. */
const TEXTS = {
  ca: {
    subject: (code: string) => `${code} és el teu codi d'Arreu`, title: "El teu codi per entrar",
    valid: (min: number) => `Escriu-lo a Arreu. Caduca d'aquí a ${min} minuts.`, ignore: "Si no l'has demanat, pots ignorar aquest correu. Ningú pot entrar sense el codi.",
  },
  es: {
    subject: (code: string) => `${code} es tu código de Arreu`, title: "Tu código para entrar",
    valid: (min: number) => `Escríbelo en Arreu. Caduca en ${min} minutos.`, ignore: "Si no lo has pedido, puedes ignorar este correo. Nadie puede entrar sin el código.",
  },
  en: {
    subject: (code: string) => `${code} is your Arreu code`, title: "Your sign-in code",
    valid: (min: number) => `Type it in Arreu. It expires in ${min} minutes.`, ignore: "If you didn't ask for it, you can ignore this email. Nobody can sign in without the code.",
  },
};
export type EmailLang = keyof typeof TEXTS;
export const readLang = (v: unknown): EmailLang => (typeof v === "string" && Object.hasOwn(TEXTS, v) ? (v as EmailLang) : "en");

const SANS = "'Libre Franklin',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif", SERIF = "'Bodoni Moda',Didot,'Bodoni MT',Georgia,serif";

export function codeEmail(lang: EmailLang, code: string, minutes: number) {
  if (!/^\d{4,10}$/.test(code)) throw new Error("Unexpected code format");
  const t = TEXTS[lang], valid = t.valid(minutes);
  return {
    subject: t.subject(code),
    text: `${t.title}: ${code}\n\n${valid}\n\n${t.ignore}\n\nArreu · https://arreu.app\n`,
    html: `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${t.title}</title>
<style>:root{color-scheme:light dark}@media (prefers-color-scheme:dark){.paper{background:#0a0726!important}.sheet{background:#120d3a!important}.ink{color:#e9e7ff!important}.soft{color:#a9a6dc!important}.code{background:#1a144c!important;border-color:#3e3787!important;color:#60ffd6!important}}</style></head>
<body class="paper" style="margin:0;padding:0;background:#e2e6ee">
<table role="presentation" class="paper" width="100%" cellpadding="0" cellspacing="0" style="background:#e2e6ee"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" class="sheet" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#eff3f5;border-radius:10px;overflow:hidden">
<tr><td height="6" style="height:6px;line-height:6px;font-size:0;background:#5d7fe0;background-image:linear-gradient(90deg,#35a99a,#5d7fe0,#b764b4)">&nbsp;</td></tr>
<tr><td style="padding:28px 28px 32px">
<p class="ink" style="margin:0 0 28px;font:700 28px/1 ${SERIF};letter-spacing:-.02em;color:#123c4a">Arreu</p>
<h1 class="ink" style="margin:0 0 14px;font:600 19px/1.3 ${SANS};color:#123c4a">${t.title}</h1>
<p class="code ink" style="margin:0 0 14px;padding:18px 12px;background:#fafcfc;border:1px solid #b7c7ce;border-radius:6px;font:600 34px/1.1 'Share Tech Mono',Menlo,Consolas,monospace;letter-spacing:.2em;text-indent:.2em;text-align:center;color:#123c4a">${code}</p>
<p class="ink" style="margin:0 0 20px;font:400 16px/1.5 ${SANS};color:#123c4a">${valid}</p>
<p class="soft" style="margin:0;font:400 14px/1.5 ${SANS};color:#4a6874">${t.ignore}</p>
</td></tr></table>
<p style="margin:18px 0 0;font:400 14px/1.5 ${SANS}"><a class="soft" href="https://arreu.app" style="color:#4a6874">arreu.app</a></p>
</td></tr></table></body></html>`,
  };
}
