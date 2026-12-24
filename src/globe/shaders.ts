const PROJECT = /* glsl */ `
uniform vec2 uCenter;   // lon, lat of the view, radians
uniform vec4 uFrame;    // globe centre (clip space) and radius (clip space, x and y)
const float PI = 3.14159265359;
vec3 view(vec2 ll) {
  float dl = ll.x - uCenter.x, cp = cos(ll.y), sp = sin(ll.y), c0 = cos(uCenter.y), s0 = sin(uCenter.y);
  return vec3(cp * sin(dl), c0 * sp - s0 * cp * cos(dl), s0 * sp + c0 * cp * cos(dl));
}
vec2 ll(vec2 n) { return n * vec2(PI, PI * 0.5); }
`;

/** Shared by ocean and land: engraved line work and the security ink. */
const INK = /* glsl */ `
precision highp float;
uniform vec2 uCenter;
uniform float uPxPerDeg;   // CSS pixels per degree at the centre
uniform float uDpr;
uniform vec2 uTilt;
uniform float uUv;
uniform vec3 uOcean, uLand, uLine, uWish;
const float PI = 3.14159265359;

vec3 oklch(float L, float C, float h) {
  float a = C * cos(h), b = C * sin(h);
  float l = L + .3963377774 * a + .2158037573 * b, m = L - .1055613458 * a - .0638541728 * b, s = L - .0894841775 * a - 1.291485548 * b;
  l = l*l*l; m = m*m*m; s = s*s*s;
  vec3 c = vec3(4.0767416621*l - 3.3077115913*m + .2309699292*s, -1.2684380046*l + 2.6097574011*m - .3413193965*s, -.0041960863*l - .7034186147*m + 1.707614701*s);
  return mix(12.92 * c, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c));
}
vec2 lonLat(vec3 n) {
  float s0 = sin(uCenter.y), c0 = cos(uCenter.y);
  return vec2(uCenter.x + atan(n.x, n.z * c0 - n.y * s0), asin(clamp(n.z * s0 + n.y * c0, -1., 1.)));
}
// Coverage of parallel lines at s = integer. 'ink' is the share of the gap they fill.
float lines(float s, float ink) {
  float w = fwidth(s);
  float d = abs(fract(s - .5) - .5) / w;
  float gap = 1. / w;
  float cover = smoothstep(.55, -.55, d - ink * gap * .5);
  return mix(cover, ink, smoothstep(3.4, 1.8, gap));
}
// Lines keep their spacing on paper while zooming: every octave a new set grows between the old ones.
float hatch(float deg, float ink, float spacing) {
  float o = log2(max(uPxPerDeg / spacing, .01)), f = exp2(floor(o)), t = fract(o);
  return max(lines(deg * f, ink * (1. - .35 * t)), lines(deg * f + .5, ink * .65 * smoothstep(.15, 1., t)));
}
float shade(vec3 n) { return clamp(1. - dot(n, normalize(vec3(-.45, .55, .85))), 0., 1.); }
`;

export const DISC_VERT = /* glsl */ `#version 300 es
in vec2 aPos;
uniform vec4 uFrame;
uniform float uPad;
out vec2 vXy;
void main() { vXy = aPos * uPad; gl_Position = vec4(uFrame.xy + vXy * uFrame.zw, 0., 1.); }`;

export const OCEAN_FRAG = /* glsl */ `#version 300 es
${INK}
in vec2 vXy;
uniform float uRadius; // device pixels
out vec4 outColor;
void main() {
  float r = length(vXy), px = (r - 1.) * uRadius;
  float a = smoothstep(.75, -.75, px);
  float halo = uUv * exp(-max(px, 0.) / (uRadius * .07)) * .55 * step(0., px);
  if (a <= 0. && halo < .004) discard;
  vec2 xy = r > .9999 ? vXy / r * .9999 : vXy;
  vec3 n = vec3(xy, sqrt(max(0., 1. - dot(xy, xy))));
  vec2 g = degrees(lonLat(n));
  float tone = shade(n);
  vec3 c = uOcean;
  float step_ = uPxPerDeg > 26. ? 5. : 15.;
  float lat = g.y / step_;
  // Longitude jumps at the seam, so the line width comes from its cosine and sine instead.
  vec2 turn = vec2(cos(radians(g.x)), sin(radians(g.x)));
  float wl = length(vec2(length(dFdx(turn)), length(dFdy(turn)))) * 57.3 / step_;
  float gl = smoothstep(1.1, .2, abs(fract(g.x / step_ - .5) - .5) / max(wl, 1e-5)) * step(abs(g.y), 80.) * smoothstep(.0, .12, n.z);
  float gt = smoothstep(1.1, .2, abs(fract(lat - .5) - .5) / fwidth(lat));
  c = mix(c, uLine, max(gl, gt) * mix(.16, .3, uUv));
  float ripple = sin(radians(g.x) * 36.) * min(.35, 2.4 / uPxPerDeg);
  c = mix(c, uLine, hatch(g.y + ripple, smoothstep(.42, 1.05, tone) * .42, 3.4) * .55);
  float rim = smoothstep(-1.8 * uDpr, -.9 * uDpr, px);
  c = mix(c, uLine, rim);
  outColor = vec4(mix(uLine, c, a), max(a, halo));
  outColor.rgb *= outColor.a;
}`;

export const LAND_VERT = /* glsl */ `#version 300 es
${PROJECT}
in vec2 aLl;
in float aCountry;
out vec3 vPos;
flat out int vCountry;
void main() {
  vPos = view(ll(aLl));
  vCountry = int(aCountry + .5);
  gl_Position = vec4(uFrame.xy + vPos.xy * uFrame.zw, 0., 1.);
}`;

/**
 * uState, one column per country:
 *   row 0: status, previous status, reveal radius (radians), hover
 *   row 1: origin of the reveal (world vector), selected
 * Status: 0 none, 1 visited, 2 lived, 3 wish.
 */
export const LAND_FRAG = /* glsl */ `#version 300 es
${INK}
uniform sampler2D uState;
uniform float uLeft; // 0: highlight visited, 1: highlight what is left
in vec3 vPos;
flat in int vCountry;
out vec4 outColor;

float grain(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
float soft(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(grain(i), grain(i + vec2(1, 0)), f.x), mix(grain(i + vec2(0, 1)), grain(i + 1.), f.x), f.y);
}

vec3 paint(int status, vec3 n, vec2 g, float tone) {
  float ripple = sin(radians(g.x) * 40.) * min(.4, 2.8 / uPxPerDeg);
  float across = hatch(g.y + ripple, mix(.16, .62, tone), 3.1);
  if (status == 1 || status == 2) {
    float fade = uLeft;
    float h = dot(n.xy, vec2(1.5, 1.1)) + uCenter.x * 1.6 + uCenter.y * 1.2 + dot(uTilt, vec2(1.1, .8)) + float(vCountry) * .13 + sin(radians(g.x + g.y) * 6.) * .22;
    float L = mix(.735, .83, uUv), C = mix(.135, .19, uUv);
    vec3 ink = oklch(L, C, h * 2.2);
    float glint = pow(.5 + .5 * sin(h * 5. + g.y * .06), 10.);
    if (status == 2) {
      ink = oklch(mix(.76, .85, uUv) + glint * .12, .135, 1.45 + sin(h * 3.) * .16);
    }
    ink = mix(ink, vec3(1.), glint * (status == 2 ? .35 : .28));
    // Engraved over the foil: finer, crossing the other way.
    float cross_ = hatch(g.y * .72 + g.x * .5 + ripple, mix(.05, .34, tone), 4.2);
    ink = mix(ink, uUv > .5 ? ink * .45 : uLine, cross_ * .42);
    vec3 plain = mix(uOcean, uLand, .35);
    return mix(ink, plain, fade);
  }
  vec3 base = mix(uLand, uLine, across * mix(.46, .5, uUv));
  if (uLeft > 0.) {
    vec3 left = mix(mix(uLand, uWish, .82), uLine, across * .5);
    base = mix(base, left, uLeft);
  }
  if (status == 3) {
    vec3 w = mix(uOcean, uWish, .16);
    w = mix(w, uWish, max(hatch(g.y * .7 + g.x * .7, .3, 5.), hatch(g.y * .7 - g.x * .7, .3, 5.)) * .85);
    base = mix(w, base, uLeft * .5);
  }
  return base;
}

void main() {
  if (vPos.z < 0.) discard;
  float r = length(vPos.xy);
  vec2 xy = r > .9999 ? vPos.xy / r * .9999 : vPos.xy;
  vec3 n = vec3(xy, sqrt(1. - dot(xy, xy)));
  vec2 rad = lonLat(n), g = degrees(rad);
  vec4 st = texelFetch(uState, ivec2(vCountry, 0), 0), og = texelFetch(uState, ivec2(vCountry, 1), 0);
  float tone = shade(n);
  // Both hatches are evaluated before branching so their derivatives stay defined.
  vec3 now = paint(int(st.x + .5), n, g, tone);
  vec3 c = now;
  if (st.z < 9.) {
    vec3 w = vec3(cos(rad.y) * cos(rad.x), cos(rad.y) * sin(rad.x), sin(rad.y));
    float d = acos(clamp(dot(w, og.xyz), -1., 1.));
    float edge = st.z * (.86 + .28 * soft(g * uPxPerDeg * .11) ) - d;
    float wet = smoothstep(0., .004 + st.z * .03, edge);
    vec3 before = paint(int(st.y + .5), n, g, tone);
    c = mix(before, now, wet);
    c = mix(c, uLine, .35 * wet * (1. - smoothstep(0., .012 + st.z * .1, edge)));
  }
  c = mix(c, uUv > .5 ? vec3(1.) : uLine, st.w * .13);
  outColor = vec4(c, 1.);
}`;

export const LINE_VERT = /* glsl */ `#version 300 es
${PROJECT}
in vec2 aCorner;       // x: along 0..1, y: side -1..1
in vec4 aSeg;
in vec2 aOwners;
uniform vec2 uViewport; // device pixels
uniform float uDpr;
uniform float uZoomInk;
uniform sampler2D uState;
out float vSide;
out float vHalf;
out float vZ;
out float vAlpha;
void main() {
  vec3 a = view(ll(aSeg.xy)), b = view(ll(aSeg.zw));
  ivec2 o = ivec2(aOwners + .5);
  vec4 sa = texelFetch(uState, ivec2(o.x, 0), 0), sb = texelFetch(uState, ivec2(o.y, 0), 0);
  float selected = max(texelFetch(uState, ivec2(o.x, 1), 0).w, texelFetch(uState, ivec2(o.y, 1), 0).w);
  float marked = step(.5, max(sa.x, sb.x));
  float coast = step(aOwners.y, .5);
  float w = mix(mix(.55, .8, coast), 1.05, marked) * uZoomInk + selected * 1.3;
  vHalf = w * uDpr * .5;
  vAlpha = mix(mix(.5, .85, coast), 1., max(marked, selected));
  vec2 half_ = uViewport * .5;
  vec2 pa = (uFrame.xy + a.xy * uFrame.zw) * half_, pb = (uFrame.xy + b.xy * uFrame.zw) * half_;
  vec2 d = pb - pa; float len = max(length(d), 1e-4); d /= len;
  vSide = aCorner.y * (vHalf + 1.);
  vec2 p = mix(pa - d * .3, pb + d * .3, aCorner.x) + vec2(-d.y, d.x) * vSide;
  vZ = mix(a.z, b.z, aCorner.x);
  gl_Position = vec4(p / half_, 0., 1.);
  if (a.z < -.02 && b.z < -.02) gl_Position = vec4(2., 2., 2., 1.);
}`;

export const LINE_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform vec3 uStroke;
in float vSide; in float vHalf; in float vZ; in float vAlpha;
out vec4 outColor;
void main() {
  if (vZ < 0.) discard;
  float a = smoothstep(vHalf + .6, vHalf - .6, abs(vSide)) * vAlpha * smoothstep(0., .06, vZ);
  outColor = vec4(uStroke * a, a);
}`;
