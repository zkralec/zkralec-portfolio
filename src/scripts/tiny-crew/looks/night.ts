/**
 * Night: the headline as lit buildings on a quay at blue hour, every letter a stack of rooms. Its full stop
 * is one finished room. It waits in a lock, before two closed gates, until the visitor lets it through;
 * until then its plot at the end of the sentence is empty.
 *
 * Two rules keep the picture calm. Orange is paint on the crew and nothing else. Amber light means that
 * something waits for the visitor: along the top of the gates, on the signal, around the empty plot.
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
  SpotLight,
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
import type { Page } from '../page';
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
    { at: [0, 0.07, -1], size: [1.5, 0.12], color: [1.3, 0.86, 0.5], soft: 0.04 },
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

/** Paint that is looked after: a little dust on top, dark in the corners, bare where edges rub. */
const worn = /* glsl */ `
  float gWear, gDust;
  vec3 weather(vec3 color, vec3 under, float amount) {
    vec3 n = normalize(vFrame * vObjN);
    float px = length(fwidth(vObj)), near = 1. - smoothstep(.0025, .008, px);
    float curve = length(fwidth(normalize(vObjN))) / max(px, 1e-5);
    float seen = uMirror > .5 ? 1. : texture2D(uOcclusion, gl_FragCoord.xy / uSize).r;
    float run = smoothstep(.48, .8, vnoise(vec3(vWorld.x * 58., vWorld.y * 4., vWorld.z * 58.))) * smoothstep(.36, .66, fbm(vWorld * 3.1 + 9.)) * (1. - abs(n.y));
    gDust = smoothstep(.55, .95, n.y) * (.3 + .7 * fbm(vObj * 8.));
    gWear = clamp(smoothstep(45., 125., curve) * smoothstep(.5, .62, fbm(vObj * 29.)), 0., 1.) * near * amount;
    color *= .9 + .2 * fbm(vObj * 4.3);
    color = mix(color, vec3(.045, .032, .027), .12 * run * near);
    color = mix(color, vec3(.2, .185, .17), .16 * gDust);
    color = mix(color, vec3(.022, .019, .018), .85 * (1. - seen));
    return mix(color, under, gWear);
  }`;

// Storeys, in ems: four to the height of an x, five and a parapet to a capital. A stroke is one room wide.
const interior = /* glsl */ `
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
        gBar = max(bars(vObj.y, TALL, SLAB, px), bars(vObj.x - FIRST, WIDE, .0046, px));
        diffuseColor.rgb = vec3(.05, .054, .062) * gBar;
      }`,
    rough: 'roughnessFactor = mix(roughnessFactor, .5, gBar);',
    glow: 'totalEmissiveRadiance += gInside * (1. - gBar);',
    // Lamps outside leave no glints on it.
    light: 'reflectedLight.directSpecular *= 0.;',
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
    // Bronze gone dark, so that at night the letter is its lit glass.
    frame: outside({ color: new Color(0.11, 0.115, 0.13), roughness: 0.36 }),
    // Flanks: one tall window to every storey. Roofs: gravel.
    side: outside({
      color: new Color(0.15, 0.165, 0.195),
      roughness: 0.52,
      pars: 'float gFlank;',
      paint: /* glsl */ `
        { vec3 n = normalize(vObjN); vec3 at = vWorld - vFrame * vObj;
          float px = max(fwidth(vObj.y), 1e-5), pz = max(fwidth(vObj.z), 1e-5);
          float v = fract(vObj.y / .1525) * .1525, wall = step(abs(n.y), .6);
          float w = clamp((v - .03) / px, 0., 1.) * clamp((.137 - v) / px, 0., 1.);
          float s = (-vObj.z - .05) / .075; float cell = floor(s);
          w *= step(0., s) * step(s, 2.) * clamp((.5 - abs(fract(s) - .5) - .2) * .075 / pz, 0., 1.);
          w *= wall;
          float k = hash1(vec3(floor(vObj.y / .1525), cell, floor(at.x * 5.) + floor(vObj.x * 9.)));
          gFlank = w * step(.3, k) * (.5 + .5 * smoothstep(.03, .137, v));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012, .016, .024), w);
          float roof = smoothstep(.6, .75, n.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.07, .078, .092) * (.8 + .4 * vnoise(vWorld * 90.)), roof); }`,
      glow: 'totalEmissiveRadiance += gFlank * vec3(.95, .6, .32);',
    }),
    paint: outside({
      color: new Color(0.62, 0.135, 0.042),
      roughness: 0.42,
      clearcoat: 0.3,
      clearcoatRoughness: 0.3,
      pars: worn,
      paint:
        'diffuseColor.rgb = weather(diffuseColor.rgb, mix(vec3(.2, .195, .19), vec3(.13, .05, .022), smoothstep(.35, .65, vnoise(vObj * 70.))), .6);',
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
    light: lamp([3, 2.7, 2.2]),
    screen: lamp([0.5, 0.75, 1]),
    amber: outside({ color: new Color(0.3, 0.31, 0.33), roughness: 0.7 }),
    signal: lamp([2.7, 0.92, 0.07]),
    hull: outside({
      color: new Color(0.04, 0.058, 0.086),
      roughness: 0.46,
      pars: worn,
      paint: /* glsl */ `
        { diffuseColor.rgb = weather(diffuseColor.rgb, vec3(.1, .1, .105), .3);
          diffuseColor.rgb *= mix(.55, 1., smoothstep(.0, .05, vObj.y)); }`,
      rough:
        'roughnessFactor = mix(roughnessFactor + .35 * (fbm(vObj * 10.) - .5), .7, gWear);',
    }),
    deck: outside(plates()),
    gate: outside({
      color: new Color(0.075, 0.1, 0.13),
      roughness: 0.5,
      paint: 'diffuseColor.rgb *= .8 + .5 * fbm(vObj * vec3(4., 9., 4.));',
      // The amber line along the top washes down the side it is on.
      glow: 'totalEmissiveRadiance += vec3(.3, .14, .04) * exp(vObj.y * 9.) * step(0., vObj.z) * (.25 + .75 * max(normalize(vObjN).y, normalize(vObjN).z));',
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

/** The sheets of stone, steel and water. */
function ground({ water, quay, deck }: Sheets, level: number, skyline: number) {
  // It has rained and everything is still damp, a little more in one place than in the next.
  const damp = /* glsl */ `
    gWet = (.42 + .5 * smoothstep(.2, .75, fbm(vWorld * vec3(.6, 1., .9) + 4.))) * step(.5, vObjN.y);
    diffuseColor.rgb *= mix(1., .6, gWet);`;
  const stone = (mirror?: Mirror, wet = true): Finish => ({
    color: new Color(0.105, 0.12, 0.145),
    roughness: 0.42,
    pars: 'float gWet;',
    paint: /* glsl */ `
      { vec2 p = vWorld.xz * vec2(2.2, 3.4); p.x += .5 * mod(floor(p.y), 2.);
        vec2 f = abs(fract(p) - .5), w = fwidth(p) + 1e-5;
        float joint = max(clamp((f.x - .488) / w.x, 0., 1.), clamp((f.y - .482) / w.y, 0., 1.)) * step(.5, vObjN.y);
        diffuseColor.rgb *= (.78 + .36 * hash1(floor(p) + 3.)) * (.85 + .3 * fbm(vWorld * 9.)) * (1. - .55 * joint); }
      ${wet ? damp : 'gWet = 0.;'}`,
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
      ...stone(undefined, false),
      color: new Color(0.034, 0.041, 0.054),
      roughness: 0.72,
    }),
    deck: outside({
      ...steel,
      pars: 'float gWet;',
      paint: `${steel.paint}\ndiffuseColor.rgb *= .62;\n${damp}`,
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

/** Where things stand for a headline, in CSS pixels of a page 1440 wide, and how large they are. */
interface Staging {
  focal: number;
  /** The vanishing point. */
  axis: [number, number];
  /** Heights: the water, and the tops of the lock's walls and gates. */
  water: number;
  wall: number;
  /** Size of the piece, the barge and the crew aboard. */
  size: number;
  /** The gates: how far in front of the letters, and where they begin, meet and end. */
  gates: { z: number; from: number; meet: number; to: number };
  /** The middle of the barge's deck, and its heading: 0 has the bow on the right. */
  barge: { at: [number, number]; turn: number };
  /** Where the crane stands on the barge, and how high it has lifted its spreader. */
  crane: { x: number; lift: number };
}

const stagings: Record<Page['headline'], Staging> = {
  when: {
    focal: 1100,
    axis: [640, 130],
    water: -1.3,
    wall: -0.42,
    size: 1.8,
    gates: { z: 3.4, from: 590, meet: 1010, to: 1430 },
    barge: { at: [990, 762], turn: 12 },
    crane: { x: -0.72, lift: 0.6 },
  },
  work: {
    focal: 1100,
    axis: [660, 400],
    water: -0.62,
    wall: -0.06,
    size: 2,
    gates: { z: 2.6, from: 700, meet: 1080, to: 1460 },
    barge: { at: [1112, 806], turn: 170 },
    crane: { x: -0.66, lift: 0.9 },
  },
};

export const night: Draw = async (canvas, page) => {
  const [letterKit, crew] = await Promise.all([
    Kit.load(lettersUrl),
    Kit.load(crewUrl),
  ]);
  const { width, height, ratio, letters, view, headline } = page;
  const stage = new Stage(canvas, width, height, ratio);
  const scene = new Scene();
  scene.environment = stage.surround(room);
  scene.background = new Color(0.03, 0.06, 0.13);

  const set = stagings[headline];
  const { size: SIZE, water: WATER } = set;

  // Every line stands on a quay of its own: the last one in front, the others behind it and higher up.
  const baselines = [...new Set(letters.map(({ baseline }) => baseline))];
  const floor = Math.max(...baselines);
  const lens = new ShiftLens({ width, height, focal: set.focal, axis: set.axis, floor, unit: 100 }); // prettier-ignore
  const em = letters[0]!.size / 100;
  const quays = baselines.map((baseline, line) => {
    const z = (line - baselines.length + 1) * 0.9 * em;
    return {
      z,
      y: lens.point(0, baseline, z).y,
      em: letters[0]!.size / lens.scale(z),
    };
  });
  const EDGE = 0.145 * em;

  const paint = paints();
  const dark = paint['graphite']!;
  // No hazard stripes and no blinking lights: the crew is known by its color alone.
  const signal = paint['signal']!;
  Object.assign(paint, { stripe: dark, beacon: dark, signal: dark });
  // What the crew works on is steel and shadow.
  const plain: Paint = { ...paint, paint: dark, signal };
  const upward = new Vector3(0, 1, 0);
  const DECK = WATER + 0.138 * SIZE;
  const sheets = {
    water: new Mirror(upward, WATER),
    quay: new Mirror(upward, 0),
    deck: new Mirror(upward, DECK),
  };
  const stone = ground(sheets, WATER, quays[0]!.y);
  plain['wet'] = paint['wet'] = stone.deck;

  const stop = letters.find(({ char }) => char === '.')!;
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
  quays.forEach(({ z, y, em }, line) => {
    const lowest = line === quays.length - 1;
    // A quay above eye level ends right at its letters, or its edge would hide their feet.
    const front = z + (y > lens.camera.position.y ? 0.02 : 0.145) * em;
    const outline: [number, number][] = [[-wide, -14], [wide, -14], [wide, front]]; // prettier-ignore
    const tail = stood.find(
      ({ letter }) => letter.line === line && letter.char in TAILS,
    )?.letter;
    if (tail) {
      // Its sides follow the lines of sight, so on the page it drops straight down.
      const back = z - 0.27 * em;
      const [left, right] = TAILS[tail.char]!.map(
        (x) => tail.x + x * tail.size,
      ) as [number, number];
      const at = (px: number, depth: number): [number, number] => [
        lens.point(px, 0, depth).x,
        depth,
      ];
      outline.push(at(right, front), at(right, back), at(left, back), at(left, front)); // prettier-ignore
    }
    outline.push([-wide, front]);
    const quay = block(outline, WATER - 1.2, y, [
      lowest ? stone.quay : stone.dry,
      stone.wall,
    ]);
    scene.add(quay);
    if (lowest) sheets.quay.hide.push(quay);
  });
  const sea = new Mesh(new PlaneGeometry(90, 26), stone.water);
  sea.rotation.x = -90 * DEG;
  sea.position.set(0, WATER, EDGE + 12.9);
  sea.receiveShadow = true;
  const sky = new Mesh(new PlaneGeometry(90, 24), stone.sky);
  sky.position.set(0, quays[0]!.y + 11.4, -12);
  scene.add(sea, sky);
  sheets.water.hide.push(sea);
  sheets.quay.hide.push(sea);

  let seed = 11;
  const put = (
    name: string,
    at: Vector3,
    heading = 0,
    scale = SIZE,
    coat = paint,
  ): Object3D => {
    const node = crew.make(name, coat);
    node.position.copy(at);
    node.scale.setScalar(scale);
    facing(node, heading);
    wind(node, (seed += 37));
    scene.add(node);
    return node;
  };

  // The lock. Its left wall comes all the way to the reader and carries what the page says.
  const { gates } = set;
  const at = (px: number, z = gates.z) => lens.point(px, 0, z).x;
  const wall = [stone.bank, stone.wall] as [Material, Material];
  scene.add(
    block([[-wide, gates.z - 0.5], [at(gates.from) - 0.06, gates.z - 0.5], [at(gates.from) - 0.06, 9.4], [-wide, 9.4]], WATER - 1.2, set.wall, wall, 0.02), // prettier-ignore
    block([[at(gates.to) + 0.06, gates.z - 0.5], [wide, gates.z - 0.5], [wide, gates.z + 0.7], [at(gates.to) + 0.06, gates.z + 0.7]], WATER - 1.2, set.wall, wall, 0.02), // prettier-ignore
  );
  // Two gates that lean on each other, against the water behind them.
  const lean = 0.34;
  for (const [from, side] of [
    [gates.from, 1],
    [gates.to, -1],
  ] as const) {
    const hinge = new Vector3(at(from), set.wall + 0.002, gates.z);
    const leaf = put('leaf', hinge, 0, 1, plain);
    const across = at(gates.meet) - hinge.x - side * 0.012;
    // The line of light is on the reader's side of both.
    leaf.scale.set(Math.hypot(across, lean) / 1.96, 1.05, 1.3 * side);
    leaf.rotation.y = Math.atan2(lean, across);
  }
  // The barge, and the finished room on it, lit from inside.
  const barge = put('barge', lens.ground(...set.barge.at, DECK).setY(WATER), set.barge.turn, SIZE, plain); // prettier-ignore
  sheets.deck.hide.push(sea);
  barge.traverse((node) => {
    if (node.name === 'wet') sheets.deck.hide.push(node);
  });
  barge.updateMatrixWorld(true);
  /** A point on the deck: along the barge, across it towards the reader, and up, in the barge's units. */
  const aboard = (x: number, z: number, y = 0.138) =>
    barge.localToWorld(new Vector3(x, y, z));
  const bed = part(barge, 'bed').getWorldPosition(new Vector3());
  // The room shows its open side to the reader, whichever way the barge lies.
  const flip = Math.abs(set.barge.turn) > 90 ? 180 : 0;
  const piece = put('room', bed, set.barge.turn - flip, SIZE);
  const glow = new PointLight(new Color(1, 0.6, 0.28), 0.34 * SIZE * SIZE, 2.6 * SIZE, 2); // prettier-ignore
  glow.position.copy(piece.position).add(new Vector3(0, 0.12 * SIZE, 0.05));
  scene.add(glow);

  // The crane has set the room down and lifted its spreader clear. The deckhand has checked it and still
  // holds on to it.
  const crane = put('crane', aboard(set.crane.x, 0), 0, 0.66 * SIZE);
  scene.add(
    ...hoist(crew, paint, crane, piece.position.clone().add(new Vector3(0, set.crane.lift * SIZE, 0)), 0.3 * SIZE, SIZE), // prettier-ignore
  );
  const hand = put('deckhand', aboard(0.86, 0), set.barge.turn - 90, 0.86 * SIZE); // prettier-ignore
  grip(hand, [0.078, -0.078].map((z) => piece.localToWorld(new Vector3(flip ? -0.16 : 0.16, 0.13, z))) as [Vector3, Vector3], 92); // prettier-ignore
  scene.add(...hoses(hand, paint['tyre']!));

  // The empty plot at the end of the sentence, and the hand that will take the room there.
  const spot = lens.point(stop.x + 0.1216 * stop.size, stop.baseline, 0);
  const plot = put('plot', new Vector3(spot.x, 0, -0.12 * em), 0, 0.5 * em, plain); // prettier-ignore
  const taker = put('deckhand', plot.position.clone().add(new Vector3(0.22 * em, 0, 0.05 * em)), -98, 0.3 * em); // prettier-ignore
  grip(taker, [0.05, -0.02].map((z) => plot.position.clone().add(new Vector3(0.08 * em, 0.05 * em, z * em))) as [Vector3, Vector3], 150); // prettier-ignore

  // A floodlight on a mast behind the reader, for whoever works here at night.
  const flood = new SpotLight(new Color(1, 0.9, 0.78), 60 * SIZE, 0, 0.34, 0.9, 2); // prettier-ignore
  flood.position.copy(bed).add(new Vector3(3.2, 3.6, 3.4));
  flood.target.position.copy(aboard(0, 0));
  scene.add(flood, flood.target);

  scene.add(...dusk(stage, [0, 0, 1], 24));
  if (view === 'gate') {
    const target = piece.position
      .clone()
      .add(new Vector3(0.12, 0.2, 0).multiplyScalar(SIZE));
    const camera = new PerspectiveCamera(26, width / height, 0.2, 90);
    camera.position
      .copy(target)
      .add(new Vector3(-0.72, 0.6, 3.1).multiplyScalar(SIZE));
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const away = camera.position.distanceTo(target);
    stage.draw({
      scene,
      camera,
      mirrors: [sheets.water, sheets.quay, sheets.deck],
      focus: { from: away - 0.5 * SIZE, to: away + 0.36 * SIZE, near: 110, far: 88, most: 46 }, // prettier-ignore
      grade,
      occlusion: { radius: 0.1 * SIZE, wide: 0.45 * SIZE, power: 1.15 },
    });
    return;
  }
  const front = lens.distance - barge.position.z;
  stage.draw({
    scene,
    camera: lens.camera,
    mirrors: [sheets.water, sheets.quay, sheets.deck],
    focus: { from: front - 1.3, to: lens.distance + 4, near: 60, far: 46, most: 20 }, // prettier-ignore
    grade,
    occlusion: { radius: 0.2, wide: 0.9, power: 1.15 },
  });
};

/** The part of a letter that hangs below its line: left and right, in ems. */
const TAILS: Record<string, [number, number]> = {
  p: [0.022, 0.202],
  y: [0.012, 0.345],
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
