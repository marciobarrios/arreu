/** Draws the icon: the globe as a guilloche seal in foil. `bun scripts/build-icon.ts` */
import { rosetteFor } from "../src/globe/rosette";
const p = { ...rosetteFor("arreu", 12), lines: 5, inner: 14, petals: 7 };
let paths = "";
for (let k = 0; k < p.lines; k++) {
  let d = "";
  for (let i = 0; i <= 240; i++) {
    const a = (i / 240) * Math.PI * 2, s = k * 1.256;
    const r = 176 + 26 * (Math.sin(a * p.inner + s) * 0.7 + Math.sin(a * p.petals - s) * 0.3);
    d += `${i ? "L" : "M"}${(256 + Math.cos(a) * r).toFixed(1)} ${(256 + Math.sin(a) * r).toFixed(1)}`;
  }
  paths += `<path d="${d}Z"/>`;
}
await Bun.write(`${import.meta.dir}/../public/icon.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f2dc9b"/><stop offset=".35" stop-color="#9fe6d6"/><stop offset=".65" stop-color="#b3c1ff"/><stop offset="1" stop-color="#f0b6dc"/></linearGradient></defs><rect width="512" height="512" fill="#123c4a"/><g fill="none" stroke="url(#f)" stroke-width="5">${paths}</g><g fill="none" stroke="url(#f)" stroke-width="13"><circle cx="256" cy="256" r="124"/><ellipse cx="256" cy="256" rx="52" ry="124"/><path d="M139 214h234M139 298h234"/></g></svg>`);
