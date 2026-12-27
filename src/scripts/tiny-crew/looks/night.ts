/**
 * Night: the headline as lit buildings on two quays at blue hour, every letter a stack of rooms. Its full
 * stop is one finished room. It waits on a barge at the closed gate of a lock until the visitor lets it
 * through; until then its plot at the end of the sentence is empty.
 */
import {
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  MathUtils,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Scene,
  Shape,
  TubeGeometry,
  Vector3,
  Vector4,
  type Material,
  type Object3D,
} from 'three';
import lettersUrl from '../../../assets/lab/tiny-crew/models/night-letters.bin?url';
import crewUrl from '../../../assets/lab/tiny-crew/models/night.bin?url';
import { finish, type Finish } from '../finish';
import { Kit, type Paint } from '../kit';
import { ShiftLens } from '../lens';
import { facing, part, reach, wind } from '../pose';
import { stand } from '../set';
import { Mirror, Stage, type Grade } from '../stage';
import { studio } from '../studio';
import type { Draw } from './look';

const DEG = Math.PI / 180;
/** What is left of the day: a wide soft light from the upper left. */
const SKY: [number, number, number] = [-0.5, 0.74, 0.42];

const room = studio({
  above: [0.075, 0.125, 0.25],
  horizon: [0.2, 0.27, 0.4],
  below: [0.015, 0.022, 0.034],
  front: [0.02, 0.028, 0.044],
  panels: [
    { at: [-0.35, 1, 0.3], size: [0.8, 0.45], color: [0.85, 1.15, 1.8], soft: 0.2 },
    { at: [-1, 0.42, 0.45], size: [0.22, 0.4], color: [1.3, 1.6, 2.2], soft: 0.05 },
    { at: [1, 0.3, 0.5], size: [0.12, 0.3], color: [0.7, 0.9, 1.3], soft: 0.05 },
    { at: [0, 0.07, -1], size: [1.5, 0.12], color: [2.2, 1.25, 0.5], soft: 0.04 },
  ],
}); // prettier-ignore

/** Light from the headline's windows: every word is a glowing rectangle that lights what is before it. */
const words = { value: Array.from({ length: 8 }, () => new Vector4()) };
const rows = { value: new Array<number>(8).fill(99) };
const spill = /* glsl */ `
  uniform vec4 uWords[8]; uniform float uRows[8];
  float side(vec3 a, vec3 b, vec3 n) {
    vec3 c = cross(a, b); float l = length(c);
    return l < 1e-6 ? 0. : dot(c / l, n) * acos(clamp(dot(normalize(a), normalize(b)), -1., 1.));
  }
  vec3 windowLight(vec3 p, vec3 n) {
    float e = 0.;
    for (int i = 0; i < 8; i++) {
      vec4 w = uWords[i]; float z = uRows[i] - p.z;
      if (z > -.004) continue;
      vec3 a = vec3(w.x - p.x, w.z - p.y, z), b = vec3(w.y - p.x, w.z - p.y, z), c = vec3(w.y - p.x, w.w - p.y, z), d = vec3(w.x - p.x, w.w - p.y, z);
      e += max(-(side(a, b, n) + side(b, c, n) + side(c, d, n) + side(d, a, n)), 0.) * .5;
    }
    return vec3(1., .58, .27) * e * .62;
  }`;
const warm = /* glsl */ `
  { vec3 worldN = normalize((vec4(normal, 0.) * viewMatrix).xyz);
    float open = uMirror > .5 ? 1. : texture2D(uOcclusion, gl_FragCoord.xy / uSize).r;
    reflectedLight.directDiffuse += BRDF_Lambert(material.diffuseContribution) * windowLight(vWorld, worldN) * open; }`;

/** Everything that stands outside takes light from the windows. */
function outside(options: Finish): Material {
  return finish({
    ...options,
    pars: `${spill}\n${options.pars ?? ''}`,
    light: `${warm}\n${options.light ?? ''}`,
    uniforms: { uWords: words, uRows: rows, ...options.uniforms },
  });
}

/** Paint that has worked outside: chipped on its edges, streaked down its sides, dusty on top, dirty in corners. */
const worn = /* glsl */ `
  float gWear, gDust;
  vec3 weather(vec3 color, vec3 under, float amount) {
    vec3 n = normalize(vFrame * vObjN);
    float px = length(fwidth(vObj)), near = 1. - smoothstep(.0025, .008, px);
    float curve = length(fwidth(normalize(vObjN))) / max(px, 1e-5);
    float seen = uMirror > .5 ? 1. : texture2D(uOcclusion, gl_FragCoord.xy / uSize).r;
    float run = smoothstep(.48, .8, vnoise(vec3(vWorld.x * 58., vWorld.y * 4., vWorld.z * 58.))) * smoothstep(.36, .66, fbm(vWorld * 3.1 + 9.)) * (1. - abs(n.y));
    gDust = smoothstep(.55, .95, n.y) * (.3 + .7 * fbm(vObj * 8.));
    gWear = clamp(smoothstep(45., 125., curve) * smoothstep(.44, .56, fbm(vObj * 29.)) + smoothstep(.69, .72, fbm(vObj * 15. + 5.)), 0., 1.) * near * amount;
    color *= .8 + .42 * fbm(vObj * 4.3);
    color = mix(color, vec3(.045, .032, .027), .5 * run * near);
    color = mix(color, vec3(.2, .185, .17), .32 * gDust);
    color = mix(color, vec3(.022, .019, .018), .85 * (1. - seen));
    return mix(color, under, gWear);
  }`;

// Storeys, in ems: four to the height of an x, five and a parapet to a capital.
const interior = /* glsl */ `
  const float TALL = .1525, SLAB = .0125, DEEP = .17, WIDE = .1374, FIRST = .0431;
  vec3 gInside; float gBar;
  vec2 crate(vec3 o, vec3 d, vec3 c, vec3 h) {
    vec3 m = 1. / d, n = m * (o - c), k = abs(m) * h, a = -n - k, b = -n + k;
    return vec2(max(a.x, max(a.y, a.z)), min(b.x, min(b.y, b.z)));
  }
  vec3 roomAt(vec3 p, vec3 d, vec3 at) {
    float storey = floor(p.y / TALL), cell = floor((p.x - FIRST) / WIDE);
    vec3 id = vec3(cell, storey, floor(at.x * 7.3) + floor(at.y * 3.1 + .5) * 17.);
    float a = hash1(id + .5), b = hash1(id + 7.7), c = hash1(id + 13.1), e = hash1(id + 29.3);
    vec3 lo = vec3(FIRST + cell * WIDE, storey * TALL, -.02 - DEEP), hi = lo + vec3(WIDE, TALL - SLAB * .5, DEEP);
    vec3 t = (mix(lo, hi, step(0., d)) - p) / d;
    float k = min(t.x, min(t.y, t.z));
    vec3 n = k == t.x ? vec3(-sign(d.x), 0., 0.) : k == t.y ? vec3(0., -sign(d.y), 0.) : vec3(0., 0., 1.);
    vec3 q = p + d * k;
    vec3 wall = b > .74 ? vec3(.50, .31, .18) : mix(vec3(.80, .74, .64), vec3(.62, .64, .62), step(.45, b));
    vec3 albedo = n.z > .5 ? wall : n.y > .5 ? vec3(.34, .21, .12) : n.y < -.5 ? vec3(.8) : wall * .82;
    // A picture or a shelf on the back wall.
    if (n.z > .5) {
      vec2 f = vec2(q.x - mix(lo.x + .04, hi.x - .04, c), q.y - lo.y - .085);
      if (e < .5 && abs(f.x) < .02 && abs(f.y) < .016) albedo *= .45;
      else if (e > .62 && abs(f.x) < .042 && abs(fract(f.y * 46.) - .5) > .36 && abs(f.y) < .034) albedo *= .4;
    }
    for (int i = 0; i < 2; i++) {
      float r = hash1(id + 41. + float(i) * 5.3), s = hash1(id + 61. + float(i) * 3.1);
      vec3 h = vec3(mix(.011, .034, r), mix(.011, .034, s * s), .013);
      vec3 m = vec3(mix(lo.x + h.x, hi.x - h.x, hash1(id + 83. + float(i))), lo.y + h.y, -.02 - DEEP * mix(.3, .88, s));
      vec2 hit = crate(p, d, m, h);
      if (hit.x > 0. && hit.x < hit.y && hit.x < k) {
        k = hit.x; q = p + d * k; vec3 l = (q - m) / h, g = abs(l);
        n = g.y > max(g.x, g.z) ? vec3(0., sign(l.y), 0.) : g.z > g.x ? vec3(0., 0., sign(l.z)) : vec3(sign(l.x), 0., 0.);
        albedo = mix(vec3(.07, .06, .06), vec3(.42, .26, .15), r);
      }
    }
    vec3 lampAt = vec3(mix(lo.x, hi.x, mix(.38, .62, c)), hi.y - .03, -.02 - DEEP * .46);
    vec3 L = lampAt - q; float r2 = dot(L, L) + .0008;
    float light = .0125 * max(dot(n, L), 0.) / (r2 * sqrt(r2)) + .16 + .3 * smoothstep(.1, .0, length(L));
    vec3 tone = mix(vec3(1., .56, .235), vec3(1., .74, .46), a * a);
    float lit = step(.09, c) * (.78 + .5 * b);
    vec3 col = albedo * light * tone * 1.55 * lit + albedo * vec3(.018, .028, .05);
    vec2 bulb = crate(p, d, lampAt, vec3(.021, .0028, .006));
    if (lit > 0. && bulb.x > 0. && bulb.x < bulb.y && bulb.x < k) col = tone * vec3(5.4, 5.8, 6.4);
    // A blind drawn part of the way.
    if (e > .84 && p.y > hi.y - TALL * mix(.35, .8, a)) col = tone * (.34 + .5 * lit * exp(-abs(p.y - lampAt.y) * 14.)) * (.9 + .1 * step(.5, fract(p.y * 170.))) * max(lit, .1);
    return col;
  }
  // A bar every so often, filtered to the width of a pixel.
  float bars(float x, float every, float wide, float px) {
    float d = abs(fract(x / every + .5) - .5) * every;
    return clamp((max(wide, px) * .5 - d) / px + .5, 0., 1.) * min(1., wide / px);
  }`;

function facade(): Material {
  return outside({
    color: 0x000000,
    roughness: 0.06,
    ior: 1.52,
    pars: interior,
    paint: /* glsl */ `
      {
        vec3 at = vWorld - vFrame * vObj, d = normalize(vWorld - cameraPosition);
        d = normalize(d * vFrame); d += vec3(1e-5);
        vec3 ex = dFdx(vObj), ey = dFdy(vObj);
        gInside = vec3(0.);
        for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
          gInside += min(roomAt(vObj + (ex * float(i) + ey * float(j)) / 3., d, at), vec3(4.));
        gInside /= 9.;
        float px = max(length(ey), 1e-5);
        gBar = max(bars(vObj.y, TALL, SLAB, px), max(bars(vObj.x - FIRST, WIDE, .0052, px), .85 * bars(vObj.x - FIRST, WIDE / 3., .0024, px)));
        diffuseColor.rgb = vec3(.30, .33, .38) * gBar;
      }`,
    rough: 'roughnessFactor = mix(roughnessFactor, .5, gBar);',
    glow: 'totalEmissiveRadiance += gInside * (1. - gBar);',
  });
}

/** Steel deck: rolled plate, blotched and scuffed. */
function plates(): Finish {
  return {
    color: new Color(0.15, 0.165, 0.19),
    roughness: 0.62,
    paint: /* glsl */ `
      diffuseColor.rgb *= .7 + .34 * fbm(vObj * vec3(7., 7., 5.)) + .2 * vnoise(vObj * 210.);
      { float seen = uMirror > .5 ? 1. : texture2D(uOcclusion, gl_FragCoord.xy / uSize).r; diffuseColor.rgb *= mix(.45, 1., seen); }`,
    rough: 'roughnessFactor += .25 * (fbm(vObj * 11.) - .45);',
    bump: '{ vec3 q = vObj * 240.; normal = normalize(normal + (vec3(vnoise(q), vnoise(q + 7.), vnoise(q + 13.)) - .5) * .14); }',
  };
}

function paints(): Paint {
  const steel = { color: new Color(0.42, 0.44, 0.47), metalness: 1 };
  return {
    glass: facade(),
    frame: outside({ color: new Color(0.5, 0.53, 0.58), roughness: 0.42 }),
    // Flanks: a strip of windows to every storey. Roofs: gravel.
    side: outside({
      color: new Color(0.42, 0.45, 0.5),
      roughness: 0.6,
      pars: 'float gFlank;',
      paint: /* glsl */ `
        { vec3 n = normalize(vObjN); vec3 at = vWorld - vFrame * vObj;
          float px = max(fwidth(vObj.y), 1e-5), pz = max(fwidth(vObj.z), 1e-5);
          float v = fract(vObj.y / .1525) * .1525, wall = step(abs(n.y), .6);
          float w = clamp((v - .03) / px, 0., 1.) * clamp((.137 - v) / px, 0., 1.);
          float s = (-vObj.z - .035) / .0425; float cell = floor(s);
          w *= step(0., s) * step(s, 4.) * clamp((.5 - abs(fract(s) - .5) - .07) * .0425 / pz, 0., 1.);
          w *= wall;
          float k = hash1(vec3(floor(vObj.y / .1525), cell, floor(at.x * 5.) + floor(vObj.x * 9.)));
          gFlank = w * step(.42, k) * (.35 + .65 * smoothstep(.03, .137, v)) * (.7 + .6 * k);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012, .016, .024), w);
          float roof = smoothstep(.6, .75, n.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.11, .12, .135) * (.7 + .6 * vnoise(vWorld * 90.)), roof); }`,
      glow: 'totalEmissiveRadiance += gFlank * vec3(1.15, .66, .3);',
    }),
    paint: outside({
      color: new Color(0.62, 0.135, 0.042),
      roughness: 0.42,
      clearcoat: 0.3,
      clearcoatRoughness: 0.3,
      pars: worn,
      paint:
        'diffuseColor.rgb = weather(diffuseColor.rgb, mix(vec3(.2, .195, .19), vec3(.13, .05, .022), smoothstep(.35, .65, vnoise(vObj * 70.))), 1.);',
      rough:
        'roughnessFactor = mix(roughnessFactor + .3 * (fbm(vObj * 12.) - .5) + .3 * gDust, .6, gWear);',
    }),
    graphite: outside({
      color: new Color(0.038, 0.042, 0.049),
      roughness: 0.48,
      pars: worn,
      paint:
        'diffuseColor.rgb = weather(diffuseColor.rgb, vec3(.13, .135, .14), .75);',
      rough:
        'roughnessFactor = mix(roughnessFactor + .3 * (fbm(vObj * 14.) - .5) + .25 * gDust, .38, gWear);',
    }),
    tyre: outside({
      color: new Color(0.021, 0.022, 0.024),
      roughness: 0.78,
      pars: worn,
      paint:
        'diffuseColor.rgb = weather(diffuseColor.rgb, vec3(.05, .046, .042), .8);',
    }),
    steel: outside({
      ...steel,
      roughness: 0.32,
      paint: 'diffuseColor.rgb *= .75 + .4 * fbm(vObj * 26.);',
    }),
    chrome: outside({
      color: new Color(0.62, 0.64, 0.67),
      metalness: 1,
      roughness: 0.17,
      rough:
        'roughnessFactor += .16 * vnoise(vec3(vObj.x * 300., vObj.y * 7., vObj.z * 300.));',
    }),
    stripe: outside({
      color: new Color(0.6, 0.3, 0.02),
      roughness: 0.5,
      pars: worn,
      paint: /* glsl */ `
        { float s = (vObj.x + vObj.y) * 27., k = clamp((abs(fract(s) - .5) - .25) / (fwidth(s) + 1e-4) + .5, 0., 1.);
          diffuseColor.rgb = weather(mix(diffuseColor.rgb, vec3(.016), k), vec3(.16, .155, .15), 1.); }`,
      rough: 'roughnessFactor = mix(roughnessFactor, .6, gWear);',
    }),
    marking: outside({
      color: new Color(0.42, 0.425, 0.41),
      roughness: 0.7,
      paint:
        'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.085, .095, .11), smoothstep(.55, .66, fbm(vObj * 46.)));',
    }),
    rope: outside({
      color: new Color(0.4, 0.31, 0.2),
      roughness: 0.95,
      paint: 'diffuseColor.rgb *= .45 + .8 * vnoise(vObj * 230.);',
    }),
    light: lamp([3, 2.7, 2.2]),
    screen: lamp([0.5, 0.75, 1]),
    glazing: outside({
      color: new Color(0.008, 0.011, 0.016),
      roughness: 0.06,
      clearcoat: 1,
    }),
    beacon: lamp([2.4, 0.13, 0.05]),
    amber: outside({ color: new Color(0.3, 0.31, 0.33), roughness: 0.7 }),
    signal: lamp([2.7, 0.92, 0.07]),
    off: outside({ color: new Color(0.02, 0.05, 0.035), roughness: 0.2 }),
    hull: outside({
      color: new Color(0.04, 0.058, 0.086),
      roughness: 0.46,
      pars: worn,
      paint: /* glsl */ `
        { // Red below the waterline, rust where water runs off the deck.
          float line = .022 + .006 * (fbm(vObj * vec3(9., 1., 9.)) - .5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12, .028, .02), smoothstep(line + .002, line, vObj.y));
          diffuseColor.rgb = weather(diffuseColor.rgb, vec3(.11, .05, .028), .9);
          float down = .12 - vObj.y, far = .03 + .2 * vnoise(vec3(vObj.x * 21., 3.5, vObj.z * 21.));
          float run = smoothstep(.56, .84, vnoise(vec3(vObj.x * 46., vObj.y * 3., vObj.z * 46.))) * smoothstep(far, far * .2, down)
            * (.45 + .55 * vnoise(vec3(vObj.x * 210., vObj.y * 16., vObj.z * 210.)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12, .046, .02), .5 * run * (1. - abs(normalize(vObjN).y))); }`,
      rough:
        'roughnessFactor = mix(roughnessFactor + .35 * (fbm(vObj * 10.) - .5), .7, gWear);',
    }),
    deck: outside(plates()),
    gate: outside({
      color: new Color(0.075, 0.1, 0.13),
      roughness: 0.5,
      paint: 'diffuseColor.rgb *= .8 + .5 * fbm(vObj * vec3(4., 9., 4.));',
    }),
    // The finished room.
    inside: indoors([0.72, 0.68, 0.6]),
    ceiling: indoors([0.8, 0.78, 0.74]),
    wood: indoors([0.42, 0.25, 0.13], 0.4),
    cloth: indoors([0.2, 0.26, 0.31]),
    paper: indoors([0.82, 0.78, 0.7]),
    leaf: indoors([0.09, 0.2, 0.06]),
    pane: Object.assign(
      finish({
        color: 0xffffff,
        roughness: 0.03,
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
        bare: true,
      }),
      { userData: { ghost: true } },
    ),
  };
}

function lamp(color: [number, number, number]): Material {
  const [r, g, b] = color.map((v) => v.toFixed(3));
  return finish({
    color: 0x000000,
    roughness: 0.5,
    bare: true,
    glow: `totalEmissiveRadiance += vec3(${r}, ${g}, ${b});`,
  });
}

/** A surface in the finished room: lit by the lamp over its table, and by what the walls send back. */
function indoors(color: [number, number, number], roughness = 0.8): Material {
  const [r, g, b] = color.map((v) => v.toFixed(3));
  return finish({
    color: new Color(...color).multiplyScalar(0.12),
    roughness,
    glow: /* glsl */ `
      { vec3 L = vec3(-.05, .15, .028) - vObj; float d = dot(L, L) + .0011;
        float open = uMirror > .5 ? 1. : texture2D(uOcclusion, gl_FragCoord.xy / uSize).r;
        float direct = max(dot(normalize(vObjN), L), 0.) / (d * sqrt(d)) * .0105 * smoothstep(-.035, .012, L.y);
        totalEmissiveRadiance += vec3(${r}, ${g}, ${b}) * vec3(1., .67, .38) * (direct + .42 * open * open) * mix(1., open, .5); }`,
  });
}

/** Still water with a slow swell and a fine ripple. */
const ripples = /* glsl */ `
  vec2 swell(vec2 p) {
    vec2 g = vec2(0.); float a = 1.;
    for (int i = 0; i < 4; i++) {
      float e = .05; vec3 q = vec3(p, float(i) * 7.);
      g += a * vec2(vnoise(q + vec3(e, 0., 0.)) - vnoise(q - vec3(e, 0., 0.)), vnoise(q + vec3(0., e, 0.)) - vnoise(q - vec3(0., e, 0.))) / (2. * e);
      p = mat2(.8, .6, -.6, .8) * p * 2.1; a *= .42;
    }
    return g;
  }`;

interface Sheets {
  water: Mirror;
  quay: Mirror;
  deck: Mirror;
}

/** The sheets of stone, steel and water. It has rained: hollows hold water and mirror what stands there. */
function ground({ water, quay, deck }: Sheets, level: number, skyline: number) {
  const puddles = (scale: string, from: number) => /* glsl */ `
    gWet = smoothstep(${from.toFixed(3)}, ${(from + 0.07).toFixed(3)}, fbm(vWorld * ${scale} + 4.) + .05 * (vnoise(vWorld * 50.) - .5)) * step(.5, vObjN.y);
    diffuseColor.rgb *= mix(1., .5, gWet);`;
  const stone = (mirror?: Mirror, wet = true): Finish => ({
    color: new Color(0.105, 0.12, 0.145),
    roughness: 0.42,
    pars: 'float gWet;',
    paint: /* glsl */ `
      { vec2 p = vWorld.xz * vec2(2.2, 3.4); p.x += .5 * mod(floor(p.y), 2.);
        vec2 f = abs(fract(p) - .5), w = fwidth(p) + 1e-5;
        float joint = max(clamp((f.x - .488) / w.x, 0., 1.), clamp((f.y - .482) / w.y, 0., 1.)) * step(.5, vObjN.y);
        diffuseColor.rgb *= (.78 + .36 * hash1(floor(p) + 3.)) * (.85 + .3 * fbm(vWorld * 9.)) * (1. - .55 * joint); }
      ${wet ? puddles('vec3(1.1, 1., 2.6)', 0.5) : 'gWet = 0.;'}`,
    rough:
      'roughnessFactor = mix(roughnessFactor + .3 * (fbm(vec3(vWorld.xz * 1.7, 3.)) - .45), .1, gWet);',
    ...(mirror && {
      mirror: { texture: mirror.texture, blur: 46, fade: 0.7, most: 2.2, strength: 1.5, stretch: 2, vary: 'mix(1., .16, gWet)' }, // prettier-ignore
    }),
  });
  const steel = plates();
  return {
    quay: outside(stone(quay)),
    plain: outside(stone()),
    dry: outside(stone(undefined, false)),
    bank: outside({
      ...stone(),
      color: new Color(0.034, 0.041, 0.054),
      roughness: 0.55,
    }),
    deck: outside({
      ...steel,
      pars: 'float gWet;',
      paint: `${steel.paint}\n${puddles('vec3(2.1, 1., 3.2)', 0.47)}`,
      rough:
        'roughnessFactor = mix(roughnessFactor + .25 * (fbm(vObj * 11.) - .45), .07, gWet);',
      bump: '{ vec3 q = vObj * 240.; normal = normalize(normal + (vec3(vnoise(q), vnoise(q + 7.), vnoise(q + 13.)) - .5) * .14 * (1. - gWet)); }',
      mirror: { texture: deck.texture, blur: 16, fade: 0.55, most: 2.4, strength: 1.15, stretch: 2.2, vary: 'mix(6., 1., gWet)' }, // prettier-ignore
    }),
    // Walls of large cast blocks.
    wall: outside({
      color: new Color(0.052, 0.066, 0.092),
      roughness: 0.62,
      paint: /* glsl */ `
        { vec2 p = vec2(vWorld.x * .62, vWorld.y * 1.05); vec2 f = abs(fract(p) - .5), w = fwidth(p) + 1e-5;
          float joint = max(clamp((f.x - .4955) / w.x, 0., 1.), 0.);
          diffuseColor.rgb *= (.9 + .2 * hash1(floor(p.xx) + 5.)) * (.8 + .4 * fbm(vWorld * vec3(2.4, 5., 2.4))) * (1. - .5 * joint);
          diffuseColor.rgb *= mix(1., .55, smoothstep(${(level + 0.2).toFixed(2)}, ${level.toFixed(2)}, vWorld.y));
          diffuseColor.rgb *= 1. - .35 * smoothstep(.5, .85, vnoise(vec3(vWorld.x * 13., vWorld.y * 1.1, 2.))); }`,
      bump: 'normal = normalize(normal + (vec3(vnoise(vWorld * 30.), vnoise(vWorld * 30. + 5.), 0.) - .5) * .05);',
    }),
    water: outside({
      color: new Color(0.004, 0.012, 0.022),
      roughness: 0.05,
      ior: 1.9,
      pars: ripples,
      bump: `{ vec2 g = swell(vWorld.xz * vec2(2.1, 4.4)) * .042; normal = normalize(normal + (viewMatrix * vec4(-g.x, 0., -g.y, 0.)).xyz); }`,
      mirror: {
        texture: water.texture,
        blur: 5,
        fade: 0.04,
        most: 4,
        strength: 1.7,
        stretch: 2.6,
        bend: [0.07, 0.3],
      },
    }),
    // Paper behind the set, lit from below its edge.
    sky: finish({
      color: 0x000000,
      roughness: 1,
      bare: true,
      glow: /* glsl */ `
        { float h = clamp((vWorld.y - ${skyline.toFixed(2)}) / 4.4, 0., 1.);
          vec3 c = mix(vec3(.225, .235, .315), vec3(.105, .165, .29), smoothstep(0., .34, h));
          c = mix(c, vec3(.032, .066, .145), smoothstep(.2, 1., h));
          c *= 1. - .28 * smoothstep(4., 11., abs(vWorld.x + 1.5));
          totalEmissiveRadiance += c + (hash1(gl_FragCoord.xy) - .5) * .004; }`,
    }),
  };
}

const grade: Grade = {
  exposure: 1.08,
  contrast: 0.2,
  saturation: 1.04,
  low: new Color(0.94, 0.99, 1.08),
  high: new Color(1.02, 1, 0.97),
  vignette: 0.3,
  grain: 0.01,
  bloom: 0.09,
};

/** A solid block over a footprint in x and z (front is +z), with softened edges. */
function block(
  outline: [number, number][],
  bottom: number,
  top: number,
  materials: [Material, Material],
  bevel = 0.012,
): Mesh {
  const shape = new Shape();
  outline.forEach(([x, z], k) =>
    k ? shape.lineTo(x, -z) : shape.moveTo(x, -z),
  );
  const geometry = new ExtrudeGeometry(shape, {
    depth: top - bottom - bevel * 2,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: 2,
  });
  geometry.rotateX(-90 * DEG);
  const mesh = new Mesh(geometry, materials);
  mesh.position.y = bottom + bevel;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function wire(
  from: Vector3,
  to: Vector3,
  material: Material,
  r = 0.0042,
): Mesh {
  const along = to.clone().sub(from);
  const mesh = new Mesh(
    new CylinderGeometry(r, r, along.length(), r > 0.01 ? 28 : 10),
    material,
  );
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.copy(
    new Quaternion().setFromUnitVectors(
      new Vector3(0, 1, 0),
      along.normalize(),
    ),
  );
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/**
 * Sends a crane's hook to a point: turns the crane, leans its boom and slides the inner section out, so
 * that the tip is `rise` above the spreader. Returns what hangs between them, sized for its load.
 */
function hoist(
  crew: Kit,
  paint: Paint,
  crane: Object3D,
  over: Vector3,
  rise: number,
  size: number,
): Object3D[] {
  crane.updateMatrixWorld(true);
  const [turret, boom, stem] = ['turret', 'boom', 'stem'].map((name) => part(crane, name)) as [Object3D, Object3D, Object3D]; // prettier-ignore
  const scale = crane.scale.y;
  const local = turret.parent!.worldToLocal(over.clone()).sub(turret.position);
  turret.rotation.y = Math.atan2(local.x, local.z);
  const out = Math.hypot(local.x, local.z) - boom.position.z;
  const up = local.y + rise / scale - boom.position.y;
  const { short, long } = boom.userData as { short: number; long: number };
  const length = MathUtils.clamp(Math.hypot(out, up), short, long);
  if (out > long) console.warn('the crane cannot reach that far');
  boom.rotation.x = Math.asin(Math.min(out / length, 0.995));
  stem.position.y = length - short;
  crane.updateMatrixWorld(true);
  const at = (name: string, x = 0) =>
    part(crane, name).localToWorld(new Vector3(x, 0, 0));

  const spreader = crew.make('spreader', paint);
  spreader.position.copy(over);
  spreader.scale.setScalar(size);
  spreader.updateMatrixWorld(true);
  const block = crew.make('hook', paint);
  block.position.copy(over).setY(over.y + 0.24 * size);
  block.scale.setScalar(size);
  const eye = block.position.clone().setY(block.position.y - 0.075 * size);
  const cable = paint['tyre']!;
  const tip = at('tip');
  const [low, high] = [at('ramA'), at('ramB')];
  return [
    spreader,
    block,
    ...[-0.018, 0.018].flatMap((x) => [
      wire(
        tip.clone().setX(tip.x + x * size),
        block.position.clone().setX(block.position.x + x * size),
        cable,
        0.0042 * size,
      ),
      wire(
        at('winch', (x * size) / scale),
        at('tip', (x * size) / scale),
        cable,
        0.003 * size,
      ),
    ]),
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => wire(eye, spreader.localToWorld(new Vector3(x! * 0.11, 0.015, z! * 0.08)), cable, 0.003 * size)), // prettier-ignore
    // The ram that carries the boom.
    wire(low, low.clone().lerp(high, 0.62), paint['graphite']!, 0.021 * scale),
    wire(low, high, paint['chrome']!, 0.012 * scale),
  ];
}

/** A deckhand takes hold with both arms, each at the point on its own side. */
function grip(hand: Object3D, points: [Vector3, Vector3], pitch: number): void {
  hand.updateMatrixWorld(true);
  const side = (point: Vector3) => hand.worldToLocal(point.clone()).x;
  const [a, b] = points.sort((p, q) => side(p) - side(q)) as [Vector3, Vector3];
  reach(hand, a, { pitch, hand: 0.063, arm: 'L' });
  reach(hand, b, { pitch, hand: 0.063, arm: 'R' });
}

/** Pressure hoses from a deckhand's body to its forearms, slack enough for them to move. */
function hoses(hand: Object3D, material: Material): Mesh[] {
  hand.updateMatrixWorld(true);
  return ['L', 'R'].map((side) => {
    const [a, b] = [`outlet${side}`, `inlet${side}`].map((name) => part(hand, name).getWorldPosition(new Vector3())) as [Vector3, Vector3]; // prettier-ignore
    const middle = a.clone().lerp(b, 0.5);
    const back = new Vector3(0, 0, -1)
      .applyQuaternion(hand.quaternion)
      .multiplyScalar(0.05);
    middle.add(back).setY(Math.max(a.y, b.y) + 0.035);
    const curve = new CatmullRomCurve3([
      a,
      a
        .clone()
        .add(new Vector3(0, 0.05, 0))
        .add(back),
      middle,
      b,
    ]);
    const mesh = new Mesh(new TubeGeometry(curve, 40, 0.0062, 10), material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  });
}

export const night: Draw = async (canvas, page) => {
  const [letterKit, crew] = await Promise.all([
    Kit.load(lettersUrl),
    Kit.load(crewUrl),
  ]);
  const { width, height, ratio, letters, view } = page;
  const close = view === 'gate';
  const phone = width < 600;
  const stage = new Stage(canvas, width, height, ratio);
  const scene = new Scene();
  scene.environment = stage.surround(room);
  scene.background = new Color(0.03, 0.06, 0.13);

  // Crew size: a storey is 0.15 em high, a letter's capital height 0.8.
  const SIZE = phone ? 0.46 : 0.66;
  const LOCK = phone ? 0.74 : 1;
  const WATER = close ? -0.5 : phone ? -1.2 : -0.8;
  /** The front edge of the lowest quay. */
  const EDGE = phone ? 0.6 : 0.92;

  // Every line stands on a quay of its own: the last one in front, the others behind it and higher up.
  const baselines = [...new Set(letters.map(({ baseline }) => baseline))];
  const floor = Math.max(...baselines);
  const lens = new ShiftLens({ width, height, focal: 1500, axis: [width / 2, phone ? 36 : 100], floor, unit: 100 }); // prettier-ignore
  const em = letters[0]!.size / 100;
  const quays = baselines.map((baseline, line) => {
    const z = (line - baselines.length + 1) * 1.36 * em;
    return {
      z,
      y: lens.point(0, baseline, z).y,
      em: letters[0]!.size / lens.scale(z),
    };
  });

  const paint = paints();
  const upward = new Vector3(0, 1, 0);
  const sheets = {
    water: new Mirror(upward, WATER),
    quay: new Mirror(upward, 0),
    deck: new Mirror(upward, WATER + 0.138 * LOCK),
  };
  const stone = ground(sheets, WATER, quays[0]!.y);
  paint['wet'] = stone.deck;

  const stop = letters.find(({ char }) => char === '.');
  const { group, stood } = stand(
    letterKit,
    lens,
    letters.filter((letter) => letter !== stop),
    paint,
    ({ line }) => quays[line]!.z,
  );
  scene.add(group);

  // Each word as one rectangle of light.
  let word = -1;
  let end = -Infinity;
  let row = -1;
  for (const { letter, node, z, em } of stood) {
    const x0 = node.position.x;
    const x1 = x0 + (node.userData['advance'] as number) * em;
    if (letter.line !== row || x0 - end > 0.1 * em) {
      word++;
      words.value[word]!.set(
        x0,
        x1,
        node.position.y,
        node.position.y + 0.61 * em,
      );
      rows.value[word] = z - 0.03;
    } else words.value[word]!.y = x1;
    row = letter.line;
    end = x1;
  }

  // The quays, with a notch where a letter reaches below its line.
  const wide = 40;
  const lower = block([[-wide, -4], [wide, -4], [wide, EDGE], [-wide, EDGE]], WATER - 1.2, 0, [stone.quay, stone.wall]); // prettier-ignore
  scene.add(lower);
  quays.slice(0, -1).forEach(({ z, y, em }, line) => {
    const front = z + 0.145 * em;
    const outline: [number, number][] = [[-wide, -14], [wide, -14], [wide, front]]; // prettier-ignore
    const tail = stood.find(
      ({ letter }) => letter.char === 'p' && letter.line === line,
    )?.letter;
    if (tail) {
      // Its sides follow the lines of sight, so on the page it drops straight down.
      const back = z - 0.27 * em;
      const [left, right] = [
        tail.x + 0.022 * tail.size,
        tail.x + 0.202 * tail.size,
      ];
      const at = (px: number, depth: number): [number, number] => [
        lens.point(px, 0, depth).x,
        depth,
      ];
      outline.push(
        at(right, front),
        at(right, back),
        at(left, back),
        at(left, front),
      );
    }
    scene.add(
      block([...outline, [-wide, front]], -1, y, [stone.dry, stone.wall]),
    );
  });
  const sea = new Mesh(new PlaneGeometry(90, 26), stone.water);
  sea.rotation.x = -90 * DEG;
  sea.position.set(0, WATER, EDGE + 12.9);
  sea.receiveShadow = true;
  const sky = new Mesh(new PlaneGeometry(90, 24), stone.sky);
  sky.position.set(0, quays[0]!.y + 11.4, -12);
  // The near bank, dark and out of focus: the job stands on it.
  const shore = phone ? { py: 694, y: WATER + 0.3 } : { py: 812, y: 0 };
  const near = lens.depth(shore.py, shore.y);
  const bank = block([[-wide, near], [wide, near], [wide, 12.4], [-wide, 12.4]], WATER - 1.2, shore.y, [stone.bank, stone.wall], 0.02); // prettier-ignore
  scene.add(sea, sky, bank);
  sheets.water.hide.push(sea);
  sheets.quay.hide.push(lower, sea);

  // Rooms that have not been checked yet are dark.
  const unlit = outside({ color: new Color(0.16, 0.17, 0.19), roughness: 0.7 });
  const dark: Paint = { ...paint };
  for (const name of [
    'inside',
    'ceiling',
    'wood',
    'cloth',
    'paper',
    'leaf',
    'light',
    'screen',
  ])
    dark[name] = unlit;
  let seed = 11;
  const put = (
    name: string,
    at: Vector3,
    heading = 0,
    scale = SIZE,
  ): Object3D => {
    const node = crew.make(name, paint);
    node.position.copy(at);
    node.scale.setScalar(scale);
    facing(node, heading);
    wind(node, (seed += 37));
    scene.add(node);
    return node;
  };

  // The lock: a barge at the quay, a gate across its way, a signal at the gate's end.
  const lockX = phone ? -0.24 : 3.2;
  const barge = put(
    'barge',
    new Vector3(lockX, WATER, EDGE + 0.62 * LOCK),
    0,
    LOCK,
  );
  const bed = part(barge, 'bed').getWorldPosition(new Vector3());
  const deck = WATER + 0.138 * LOCK;
  sheets.deck.hide.push(sea);
  barge.traverse((node) => {
    if (node.name === 'wet') sheets.deck.hide.push(node);
  });
  const hinge = new Vector3(
    lockX + 1.4 * LOCK,
    Math.min(WATER + 0.8 * LOCK, 0) - 0.004,
    EDGE + 0.02,
  );
  const head = new Vector3(lockX + 1.94 * LOCK, hinge.y, EDGE + 1.68 * LOCK);
  const leaf = put('leaf', hinge, 0, 1);
  const across = head.clone().sub(hinge);
  leaf.scale.set(across.length() / 1.96, 0.93 * LOCK, 0.93 * LOCK);
  leaf.rotation.y = Math.atan2(-across.z, across.x);
  // Its outer wall is low enough to see over, and ends where the gate closes.
  const low = WATER + 0.17 * LOCK;
  const outer: [number, number][] = [];
  const [z0, z1] = [EDGE + 1.52 * LOCK, EDGE + 1.86 * LOCK];
  for (const [cx, from] of [
    [head.x + 0.08 * LOCK, 90],
    [lockX - 1.7 * LOCK, 270],
  ] as const)
    for (let k = 0; k <= 16; k++) {
      const turn = (from - k * 11.25) * DEG;
      outer.push([cx + (Math.cos(turn) * (z1 - z0)) / 2, (z0 + z1) / 2 + (Math.sin(turn) * (z1 - z0)) / 2]); // prettier-ignore
    }
  scene.add(block(outer, WATER - 1.2, low, [stone.plain, stone.wall]));
  put(
    'mast',
    new Vector3(head.x + 0.1 * LOCK, low, head.z - 0.08 * LOCK),
    -14,
    0.98 * LOCK,
  );
  if (!phone) put('steps', new Vector3(lockX - 1.52 * LOCK, 0, EDGE), 0, LOCK);

  // The piece, lit from inside.
  const piece = put('room', bed, 0, LOCK);
  const glow = new PointLight(
    new Color(1, 0.6, 0.28),
    0.34 * LOCK * LOCK,
    2.6,
    2,
  );
  scene.add(glow);

  if (close) {
    // The crane still carries the room while the deckhand takes hold of it.
    piece.position.y += 0.2;
    glow.position.copy(piece.position).add(new Vector3(0, 0.12, 0));
    const crane = put(
      'crane',
      new Vector3(bed.x - 0.86, deck, bed.z - 0.04),
      0,
      SIZE * 0.92,
    );
    scene.add(
      ...hoist(
        crew,
        paint,
        crane,
        piece.position.clone().add(new Vector3(0, 0.285, 0)),
        0.62,
        1,
      ),
    );
    const hand = put(
      'deckhand',
      new Vector3(bed.x + 0.56, deck, bed.z + 0.02),
      -90,
      0.86,
    );
    grip(hand, [0.078, -0.078].map((z) => piece.position.clone().add(new Vector3(0.16, 0.13, z))) as [Vector3, Vector3], 92); // prettier-ignore
    scene.add(...hoses(hand, paint['tyre']!));
    put('mast', new Vector3(hinge.x + 0.1, 0, EDGE - 0.2), -10, 0.86);
    const target = piece.position.clone().add(new Vector3(0.12, 0.13, 0));
    const camera = new PerspectiveCamera(26, width / height, 0.2, 90);
    camera.position.copy(target).add(new Vector3(-0.72, 0.6, 3.1));
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const away = camera.position.distanceTo(target);
    scene.add(...dusk(stage, [target.x, 0, 0], 9));
    stage.draw({
      scene,
      camera,
      mirrors: [sheets.water, sheets.quay, sheets.deck],
      focus: {
        from: away - 0.5,
        to: away + 0.36,
        near: 110,
        far: 88,
        most: 46,
      },
      grade,
      occlusion: { radius: 0.1, wide: 0.45, power: 1.15 },
    });
    return;
  }

  // At the gate: the crane has set the room down and the scanner has read it. Both wait.
  glow.position
    .copy(piece.position)
    .add(new Vector3(0, 0.12, 0.05).multiplyScalar(LOCK));
  const crane = put(
    'crane',
    new Vector3(bed.x - 1.18 * LOCK, deck, bed.z),
    0,
    0.62 * LOCK,
  );
  scene.add(
    ...hoist(
      crew,
      paint,
      crane,
      piece.position.clone().add(new Vector3(0, 0.62 * LOCK, 0)),
      0.33 * LOCK,
      LOCK,
    ),
  );
  const scanner = put(
    'scanner',
    new Vector3(bed.x + 0.45 * LOCK, deck, bed.z),
    -90,
    0.6 * LOCK,
  );
  part(scanner, 'head').position.y -= 0.26;

  // The empty plot at the end of the sentence, and the hand that will take the room there.
  if (stop) {
    const spot = lens.point(stop.x + 0.1216 * stop.size, stop.baseline, 0);
    const plot = put(
      'plot',
      new Vector3(spot.x + (phone ? 0.03 : 0), 0, -0.16),
      0,
      SIZE * 1.36,
    );
    const hand = put(
      'deckhand',
      plot.position.clone().add(new Vector3(0.71 * SIZE, 0, 0.18 * SIZE)),
      -98,
      SIZE * 0.92,
    );
    grip(hand, [0.136, -0.076].map((z) => plot.position.clone().add(new Vector3(0.26 * SIZE, 0.1 * SIZE, z * SIZE))) as [Vector3, Vector3], 150); // prettier-ignore
  }

  // The upper crane adds a room to the first line; the next one waits beside it. What stands farther
  // back is larger, by as much as its letters are.
  const first = stood.filter(({ letter }) => letter.line === 0).at(-1)!;
  const far = (SIZE * first.em) / em;
  const load = 0.5 * first.em;
  const on = (one: (typeof stood)[number], x: number, y: number, z: number) =>
    one.node.position.clone().add(new Vector3(x, y, z).multiplyScalar(one.em));
  const next = crew.make('room', dark);
  next.scale.setScalar(load);
  // On a phone the links are right above the line, so there the room hangs beside its last letter.
  next.position.copy(
    phone ? on(first, 0.57, 0.4, -0.1) : on(first, 0.35, 0.685, -0.1),
  );
  const high = put('crane', on(first, phone ? 0.64 : 0.44, 0, 0.02).add(new Vector3(0.9 * far, 0, 0)), 0, far * (phone ? 1 : 1.12)); // prettier-ignore
  scene.add(next, ...hoist(crew, paint, high, next.position.clone().add(new Vector3(0, 0.285 * load, 0)), 0.33 * load, load)); // prettier-ignore
  const carrier = (at: Vector3, scale: number) => {
    const node = put('carrier', at, 90, scale);
    const carried = crew.make('room', dark);
    carried.position.set(0, 0.13, 0);
    node.add(carried);
  };
  carrier(
    high.position
      .clone()
      .add(new Vector3((phone ? 0.86 : 1.02) * far, 0, -0.02)),
    far,
  );

  const find = (char: string, nth = 0) =>
    stood.filter(({ letter }) => letter.char === char).at(nth)!;
  if (!phone) carrier(on(find('w', -1), -0.1, 0, 0).setZ(0.46), SIZE * 0.96);

  // Two cradles keep the glass clean, and the roofs carry what roofs carry.
  const cradle = (char: string, nth: number, y: number, scale: number) => {
    const one = find(char, nth);
    return put(
      'cradle',
      on(one, 0.112, y, 0.03),
      0,
      (scale * SIZE * one.em) / em,
    );
  };
  part(cradle('l', 0, 0.44, 1), 'turret').rotation.y = 160 * DEG;
  cradle('I', -1, 0.25, 0.9);
  const roofs: [string, string, number, number, number, number?][] = [
    ['unit', 'b', 0, 0.105, 0.8, 0.5], ['aerial', 'l', 0, 0.13, 0.8], ['unit', 'h', 0, 0.12, 0.8, 0.5], ['aerial', 'd', -1, 0.38, 0.8],
    ['unit', 't', -1, 0.14, 0.77, 0.55], ['aerial', 'h', -1, 0.09, 0.8], ['unit', 'A', 0, 0.2, 0.8, 0.6], ['aerial', 'A', 0, 0.31, 0.8], ['unit', 'w', 0, 0.09, 0.6, 0.5],
  ]; // prettier-ignore
  for (const [name, char, nth, x, y, size = 0.55] of roofs) {
    const one = find(char, nth);
    if (one !== first) put(name, on(one, x, y, -0.12), 0, size * one.em * 0.5);
  }

  scene.add(...dusk(stage, [0, 1, 0], 22));
  stage.draw({
    scene,
    camera: lens.camera,
    mirrors: [sheets.water, sheets.quay, sheets.deck],
    focus: { from: 12.6, to: phone ? 20 : 18.4, near: 40, far: 46, most: 14 },
    grade,
    occlusion: { radius: 0.2, wide: 0.9, power: 1.15 },
  });
};

function dusk(stage: Stage, at: [number, number, number], span: number) {
  const key = stage.key({
    color: new Color(0.62, 0.78, 1),
    intensity: 0.95,
    from: SKY,
    at,
    span,
    soft: 0.085,
  });
  return [key, key.target];
}
