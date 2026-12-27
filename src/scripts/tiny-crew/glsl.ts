/**
 * GLSL and light shared by the still pictures (looks/, bake.ts) and by everything that moves in front of
 * them (play/): what is one color in a picture must be the same color when it is drawn live.
 */
import type { Room } from './studio';

/** What is left of the day: a wide soft light from the upper left. */
export const SKY: [number, number, number] = [-0.5, 0.74, 0.42];

/** The evening around the set, as polished parts mirror it. */
export const dusk: Room = {
  above: [0.075, 0.125, 0.25],
  horizon: [0.2, 0.27, 0.4],
  below: [0.015, 0.022, 0.034],
  front: [0.02, 0.028, 0.044],
  panels: [
    { at: [-0.35, 1, 0.3], size: [0.8, 0.45], color: [0.85, 1.15, 1.8], soft: 0.2 },
    { at: [-1, 0.42, 0.45], size: [0.22, 0.4], color: [1.3, 1.6, 2.2], soft: 0.05 },
    { at: [1, 0.3, 0.5], size: [0.12, 0.3], color: [0.7, 0.9, 1.3], soft: 0.05 },
    { at: [0, 0.07, -1], size: [1.5, 0.12], color: [1.3, 0.86, 0.5], soft: 0.04 },
  ],
}; // prettier-ignore

export const noise = /* glsl */ `
float hash1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash1(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec2 hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
// Turned, so that the cells never line up with an object's edges.
const mat3 SPIN = mat3(.36, .48, -.8, -.8, .6, 0., .48, .64, .6);
float vnoise(vec3 p){
  p = SPIN * p;
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash1(i), hash1(i + vec3(1,0,0)), f.x), mix(hash1(i + vec3(0,1,0)), hash1(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash1(i + vec3(0,0,1)), hash1(i + vec3(1,0,1)), f.x), mix(hash1(i + vec3(0,1,1)), hash1(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = SPIN * p * 2.03 + 17.1; a *= .5; } return s; }
// Round grains: how deep a point is inside one, 0 outside. \`few\` leaves some cells empty.
float grains(vec3 p, float few, float seed){
  vec3 i = floor(p); float best = 0.;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 c = i + vec3(x, y, z); float k = hash1(c + seed);
    if (k < few) continue;
    vec3 m = c + .5 + .7 * (vec3(hash1(c + seed + 3.1), hash1(c + seed + 5.7), hash1(c + seed + 9.3)) - .5);
    vec3 d = (p - m) * vec3(1., 1. + .5 * k, 1.); float r = mix(.16, .5, hash1(c + seed + 1.7));
    best = max(best, 1. - length(d) / r);
  }
  return best;
}
vec3 viewDir(vec3 world){ return normalize((viewMatrix * vec4(world, 0.)).xyz); }
`;

// Storeys, in ems: four to the height of an x, five and a parapet to a capital. A stroke is one room wide.
export const interior = /* glsl */ `
  const float TALL = .1525, SLAB = .0095, DEEP = .17, WIDE = .1374, FIRST = .0431;
  vec3 gInside; float gBar;
  vec2 crate(vec3 o, vec3 d, vec3 c, vec3 h) {
    vec3 m = 1. / d, n = m * (o - c), k = abs(m) * h, a = -n - k, b = -n + k;
    return vec2(max(a.x, max(a.y, a.z)), min(b.x, min(b.y, b.z)));
  }
  // Every room is the same: pale walls, a wooden floor, one line of light along the ceiling. A sheer
  // curtain is drawn in some, a sideboard stands in a few, and here and there somebody has gone home.
  vec3 roomAt(vec3 p, vec3 d, vec3 at) {
    float storey = floor(p.y / TALL), cell = floor((p.x - FIRST) / WIDE);
    vec3 id = vec3(cell, storey, floor(at.x * 7.3) + floor(at.y * 3.1 + .5) * 17.);
    float a = hash1(id + .5), b = hash1(id + 7.7), c = hash1(id + 13.1);
    vec3 lo = vec3(FIRST + cell * WIDE, storey * TALL, -.02 - DEEP), hi = lo + vec3(WIDE, TALL - SLAB * .5, DEEP);
    vec3 t = (mix(lo, hi, step(0., d)) - p) / d;
    float k = min(t.x, min(t.y, t.z));
    vec3 n = k == t.x ? vec3(-sign(d.x), 0., 0.) : k == t.y ? vec3(0., -sign(d.y), 0.) : vec3(0., 0., 1.);
    vec3 q = p + d * k;
    vec3 albedo = n.y > .5 ? vec3(.36, .245, .16) : n.y < -.5 ? vec3(.84, .8, .74) : vec3(.78, .72, .63) * (n.z > .5 ? 1. : .84);
    if (b > .7) {
      vec3 h = vec3(.034, .011, .012), m = vec3(mix(lo.x + h.x, hi.x - h.x, step(.5, a)), lo.y + h.y, lo.z + .014);
      vec2 hit = crate(p, d, m, h);
      if (hit.x > 0. && hit.x < hit.y && hit.x < k) {
        k = hit.x; q = p + d * k; vec3 l = (q - m) / h, g = abs(l);
        n = g.y > max(g.x, g.z) ? vec3(0., sign(l.y), 0.) : g.z > g.x ? vec3(0., 0., sign(l.z)) : vec3(sign(l.x), 0., 0.);
        albedo = vec3(.3, .2, .13);
      }
    }
    vec3 lampAt = vec3(clamp(q.x, lo.x + .02, hi.x - .02), hi.y - .014, -.02 - DEEP * .62);
    vec3 L = lampAt - q; float r2 = dot(L, L) + .0011;
    float light = .0075 * max(dot(n, L), 0.) / (r2 * sqrt(r2)) + .3 + .5 * exp(-length(L) * 26.);
    float level = c < .03 ? .05 : mix(.72, 1.06, vnoise(vec3(at.xy * .9 + vec2(cell * .55, storey * .5), 4.)));
    vec3 tone = vec3(1., .665, .375);
    vec3 col = albedo * light * tone * 1.42 * level + albedo * (c < .03 ? vec3(.04, .06, .1) : vec3(.018, .028, .05));
    // Linen: it takes the light of the room and lets nothing else through.
    if (a > .56) {
      float fold = .5 + .5 * sin(p.x * 760. + 1.3 * sin(p.x * 190. + b * 6.));
      vec3 sheer = tone * (.50 + .42 * smoothstep(lo.y, hi.y, p.y)) * (.9 + .1 * fold) * level;
      col = mix(col, sheer, .8);
    }
    return col;
  }
  // A bar every so often, filtered to the width of a pixel.
  float bars(float x, float every, float wide, float px) {
    float d = abs(fract(x / every + .5) - .5) * every;
    return clamp((max(wide, px) * .5 - d) / px + .5, 0., 1.) * min(1., wide / px);
  }`;
