/**
 * How everything that moves is drawn. The set is a picture (bake.ts); what stands in front of it is lit by
 * the same evening, but with sums a phone can do sixty times a second: one soft shadow, light from the
 * studio around the set worked out from its description, and lamps as plain formulas.
 *
 * All machines are drawn in a few calls. Each vertex names its joint, and a small texture holds where every
 * joint is, so moving a hundred parts costs the same as moving one.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DataTexture,
  FloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  NearestFilter,
  OneFactor,
  OneMinusDstAlphaFactor,
  OneMinusSrcAlphaFactor,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  ZeroFactor,
  type IUniform,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { dusk, interior, noise, SKY } from '../glsl';
import { Chance } from './math';
import type { Joint } from './pack';

/** What each joint can say about itself besides where it is: how brightly it glows, how far its tracks ran. */
export interface Gauge {
  glow: number;
  left: number;
  right: number;
  /** 1 while the pointer is on it. */
  marked: number;
}

const TEXELS = 4;
export const LAMPS = 6;
const WORDS = 8;

/** Where all joints are, for the graphics card. */
export class Joints {
  private data: Float32Array<ArrayBuffer>;
  private nodes: Object3D[] = [];
  readonly texture: DataTexture;

  constructor(readonly most: number) {
    this.data = new Float32Array(most * TEXELS * 4);
    this.texture = new DataTexture(
      this.data,
      most * TEXELS,
      1,
      RGBAFormat,
      FloatType,
    );
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
  }

  /** Follows these nodes; returns the number of the first. */
  follow(nodes: Object3D[]): number {
    const first = this.nodes.length;
    this.nodes.push(...nodes);
    if (this.nodes.length > this.most) throw new Error('Too many joints');
    return first;
  }

  write(): void {
    const { data } = this;
    this.nodes.forEach((node, k) => {
      const m = node.matrixWorld.elements;
      const at = k * TEXELS * 4;
      for (let row = 0; row < 3; row++)
        for (let column = 0; column < 4; column++)
          data[at + row * 4 + column] = m[column * 4 + row]!;
      const gauge = node.userData['gauge'] as Gauge | undefined;
      data[at + 12] = gauge?.glow ?? 1;
      data[at + 13] = gauge?.left ?? 0;
      data[at + 14] = gauge?.right ?? 0;
      data[at + 15] = gauge?.marked ?? 0;
    });
    this.texture.needsUpdate = true;
  }
}

/** One mesh out of many joints; every vertex remembers which joint it belongs to. */
export function merge(joints: Joint[], from = 0): BufferGeometry {
  const parts = joints.flatMap(({ geometry }, k) =>
    geometry ? [{ geometry, joint: from + k }] : [],
  );
  const count = (name: string) =>
    parts.reduce((n, { geometry }) => n + (name === 'index' ? geometry.index!.count : geometry.getAttribute(name).count), 0); // prettier-ignore
  const vertices = count('position');
  const position = new Float32Array(vertices * 3);
  const normal = new Int8Array(vertices * 4);
  const tag = new Uint8Array(vertices * 4);
  const index = new Uint32Array(count('index'));
  let v = 0;
  let i = 0;
  for (const { geometry, joint } of parts) {
    const own = geometry.getAttribute('position').count;
    position.set(geometry.getAttribute('position').array, v * 3);
    normal.set(geometry.getAttribute('normal').array, v * 4);
    tag.set(geometry.getAttribute('aTag').array, v * 4);
    for (let k = 0; k < own; k++) tag[(v + k) * 4 + 3] = joint;
    const { array } = geometry.index!;
    for (let k = 0; k < array.length; k++) index[i + k] = array[k]! + v;
    v += own;
    i += array.length;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 4, true));
  geometry.setAttribute('aTag', new BufferAttribute(tag, 4));
  geometry.setIndex(new BufferAttribute(vertices > 65535 ? index : new Uint16Array(index), 1)); // prettier-ignore
  return geometry;
}

const vec = (values: readonly number[]) =>
  `vec${values.length}(${values.map((v) => v.toFixed(4)).join(', ')})`;

/** The studio of the stills as a formula: what a surface of some roughness mirrors in a direction. */
const mirrored = (() => {
  const panels = dusk.panels
    .map(({ at, size, color, soft = 0.04 }) => {
      const c = new Vector3(...at).normalize();
      const u = new Vector3(0, 1, 0).cross(c).normalize();
      const v = c.clone().cross(u);
      return `{ float d = dot(n, ${vec(c.toArray())});
      if (d > .02) { vec2 p = abs(vec2(dot(n, ${vec(u.toArray())}), dot(n, ${vec(v.toArray())}))) / d, s = ${vec(size)};
        float e = ${soft.toFixed(3)} + rough * rough * 1.1; vec2 q = smoothstep(s + e, s - e, p) * min(vec2(1.), s / (e * .7));
        c = mix(c, ${vec(color)}, q.x * q.y); } }`;
    })
    .join('\n');
  return /* glsl */ `
  vec3 studio(vec3 n, float rough) {
    float e = rough * .5;
    vec3 c = mix(${vec(dusk.horizon)}, ${vec(dusk.above)}, smoothstep(0., .8, n.y));
    vec3 low = mix(${vec(dusk.below)}, ${vec(dusk.front ?? dusk.below)}, smoothstep(.1, .75, n.z / max(length(n.xz), 1e-3)));
    c = mix(c, low, smoothstep(.02 + e, -.06 - e, n.y));
    ${panels}
    return c;
  }`;
})();

/** Surfaces, by name: color or light, roughness, metal, dirt, and how each is treated. */
const PLAIN = 0;
const INDOORS = 1;
const LIGHT = 2;
const WET = 3;
const GATE = 4;
type Coat = [
  color: [number, number, number],
  rough: number,
  metal?: number,
  dirt?: number,
  kind?: number,
];
const coats: Record<string, Coat> = {
  paint: [[0.62, 0.135, 0.042], 0.4, 0, 1],
  graphite: [[0.038, 0.042, 0.049], 0.46, 0, 1],
  tyre: [[0.021, 0.022, 0.024], 0.74, 0, 1],
  steel: [[0.42, 0.44, 0.47], 0.32, 1, 0.8],
  chrome: [[0.62, 0.64, 0.67], 0.2, 1, 0.3],
  light: [[3, 2.7, 2.2], 1, 0, 0, LIGHT],
  screen: [[0.5, 0.75, 1], 1, 0, 0, LIGHT],
  pad: [[0.09, 0.09, 0.085], 0.8],
  signal: [[2.7, 0.92, 0.07], 1, 0, 0, LIGHT],
  hull: [[0.04, 0.058, 0.086], 0.44, 0, 1],
  wet: [[0.088, 0.097, 0.112], 0.16, 0, 1, WET],
  deck: [[0.15, 0.165, 0.19], 0.62, 0, 1],
  gate: [[0.075, 0.1, 0.13], 0.5, 0, 0.8, GATE],
  frame: [[0.11, 0.115, 0.13], 0.36, 0, 0.3],
  inside: [[0.72, 0.68, 0.6], 0.8, 0, 0, INDOORS],
  ceiling: [[0.8, 0.78, 0.74], 0.8, 0, 0, INDOORS],
  wood: [[0.42, 0.25, 0.13], 0.4, 0, 0, INDOORS],
  cloth: [[0.2, 0.26, 0.31], 0.8, 0, 0, INDOORS],
  paper: [[0.82, 0.78, 0.7], 0.8, 0, 0, INDOORS],
  leaf: [[0.09, 0.2, 0.06], 0.8, 0, 0, INDOORS],
  book: [[0.34, 0.13, 0.08], 0.8, 0, 0, INDOORS],
  beam: [[3.4, 3, 2.4], 1, 0, 0, LIGHT],
  treadL: [[0.03, 0.031, 0.034], 0.66, 0, 1],
  treadR: [[0.03, 0.031, 0.034], 0.66, 0, 1],
  glass: [[0.05, 0.054, 0.062], 0.06],
  side: [[0.15, 0.165, 0.195], 0.52, 0, 0.4],
  crate: [[0.24, 0.26, 0.29], 0.5, 0, 0.6],
  label: [[0.7, 0.68, 0.62], 0.6],
};

/** The light of the evening, and everything else all materials share. */
export class Light {
  readonly uniforms = {
    uJoints: { value: null } as IUniform<Texture | null>,
    uCoat: { value: [] as Vector4[] },
    uBody: { value: [] as Vector4[] },
    uNoise: { value: grain() } as IUniform<Texture>,
    uTime: { value: 0 },
    uWater: { value: -1.3 },
    /** The edge of the lowest quay. */
    uBrim: { value: 1 },
    /** Page pixels: left, top, page pixels to a canvas pixel, canvas height. */
    uPage: { value: new Vector4(0, 0, 1, 900) },
    /** The design's frame, for the vignette. */
    uFrame: { value: new Vector2(1440, 900) },
    uPlate: { value: new Vector4() },
    uBase: { value: null } as IUniform<Texture | null>,
    uBare: { value: null } as IUniform<Texture | null>,
    uShare: { value: null } as IUniform<Texture | null>,
    uFold: { value: 0 },
    uShadow: { value: null } as IUniform<Texture | null>,
    uSun: { value: new Matrix4() },
    uTexel: { value: new Vector2(1 / 2048, 1 / 2048) },
    /** Light from the headline's windows: x from, x to, y from, y to; depth and brightness. */
    uWords: { value: Array.from({ length: WORDS }, () => new Vector4()) },
    uRows: { value: Array.from({ length: WORDS }, () => new Vector2(99, 0)) },
    uFloodAt: { value: new Vector3() },
    uFloodTo: { value: new Vector3(0, -1, 0) },
    uFlood: { value: 108 },
    /** The lamp in the finished room: where, and how bright. */
    uGlow: { value: new Vector4() },
    uRoom: { value: new Matrix4() },
    uLampAt: { value: Array.from({ length: LAMPS }, () => new Vector4()) },
    uLampTo: { value: Array.from({ length: LAMPS }, () => new Vector4()) },
  };

  constructor(palette: string[]) {
    const { uCoat, uBody } = this.uniforms;
    for (const name of palette) {
      const [color, rough, metal = 0, dirt = 0, kind = PLAIN] = coats[name] ?? coats['graphite']!; // prettier-ignore
      uCoat.value.push(new Vector4(...color, rough));
      uBody.value.push(new Vector4(metal, dirt, kind, 0));
    }
  }

  private make(
    name: string,
    vertexShader: string,
    fragmentShader: string,
    own: Record<string, IUniform> = {},
    options: ConstructorParameters<typeof ShaderMaterial>[0] = {},
  ): ShaderMaterial {
    const { defines, ...rest } = options;
    return new ShaderMaterial({
      name,
      defines: { ...defines },
      uniforms: { ...this.uniforms, ...own },
      vertexShader: `${shared}\n${vertexShader}`,
      fragmentShader: `${shared}\n${fragmentShader}`,
      ...rest,
    });
  }

  /** Machines. `first` is the number of the first joint, `stride` the joints in one copy. */
  crew(first = 0, stride = 0, mirror = false): ShaderMaterial {
    return this.make(
      'crew',
      crewVertex,
      crewFragment,
      { uFirst: { value: first }, uStride: { value: stride } },
      {
        defines: mirror ? { MIRROR: 1 } : {},
        side: mirror ? 1 : 0, // Seen from below, faces turn the other way
      },
    );
  }

  strands(): ShaderMaterial {
    return this.make('strands', strandVertex, crewFragment, {}, { defines: { STRAND: 1 } }); // prettier-ignore
  }

  letters(first: number): ShaderMaterial {
    return this.make('letters', crewVertex, letterFragment, { uFirst: { value: first }, uStride: { value: 0 } }, { defines: { LETTER: 1 } }); // prettier-ignore
  }

  /** Whatever throws a shadow, seen from the light. */
  caster(
    kind: 'crew' | 'letters' | 'strands',
    first = 0,
    stride = 0,
  ): ShaderMaterial {
    const defines: Record<string, number> = { CASTER: 1 };
    if (kind === 'letters') defines['LETTER'] = 1;
    if (kind === 'strands') defines['STRAND'] = 1;
    return this.make(
      `${kind} shadow`,
      kind === 'strands' ? strandVertex : crewVertex,
      'void main() { gl_FragColor = vec4(1.); }',
      { uFirst: { value: first }, uStride: { value: stride } },
      { defines, colorWrite: false, side: 2 },
    );
  }

  /** The set: its picture, on surfaces that things can stand on and cast shadows over. */
  set(): ShaderMaterial {
    return this.make('set', setVertex, setFragment);
  }

  /** Water: the picture stirred a little, and over it whatever is mirrored in it. */
  water(): ShaderMaterial {
    return this.make('water', setVertex, setFragment, { uShore: { value: new Vector4(-1, 1, 1, 9) } }, {
      defines: { WATER: 1 },
      transparent: true,
      blending: CustomBlending,
      blendSrc: OneMinusDstAlphaFactor,
      blendDst: OneFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: ZeroFactor,
    }); // prettier-ignore
  }

  /** Where its banks are, on both sides, at the back and before the reader: it lies still along them. */
  shore(
    water: Material,
    left: number,
    right: number,
    back: number,
    front = 99,
  ): void {
    const { uShore } = (water as ShaderMaterial).uniforms;
    (uShore!.value as Vector4).set(left, right, back, front);
  }

  blobs(): ShaderMaterial {
    return this.make('blobs', blobVertex, blobFragment, {}, {
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -8,
    }); // prettier-ignore
  }

  sprites(): ShaderMaterial {
    return this.make('sprites', spriteVertex, spriteFragment, {}, {
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneFactor,
    }); // prettier-ignore
  }
}

const GRAIN = 128;
let grains: Uint8Array<ArrayBuffer> | undefined;

/** A small sheet of soft noise that tiles. It is made once, for all sets. */
function grain(): Texture {
  grains ??= sheet(GRAIN);
  const texture = new DataTexture(grains, GRAIN, GRAIN, RGBAFormat, UnsignedByteType); // prettier-ignore
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function sheet(size: number): Uint8Array<ArrayBuffer> {
  const chance = new Chance(41);
  const out = new Uint8Array(size * size * 4);
  for (let channel = 0; channel < 4; channel++) {
    const sum = new Float32Array(size * size);
    let weight = 0.5;
    for (let cells = channel < 2 ? 4 : 16; cells <= 64; cells *= 2) {
      const grid = Float32Array.from({ length: cells * cells }, () => chance.next()); // prettier-ignore
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = (x / size) * cells;
          const v = (y / size) * cells;
          const [i, j] = [Math.floor(u), Math.floor(v)];
          const ease = (t: number) => t * t * (3 - 2 * t);
          const [f, g] = [ease(u - i), ease(v - j)];
          const at = (a: number, b: number) =>
            grid[(b % cells) * cells + (a % cells)]!;
          const top = at(i, j) + (at(i + 1, j) - at(i, j)) * f;
          const low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * f;
          sum[y * size + x]! += (top + (low - top) * g) * weight;
        }
      weight /= 2;
    }
    let [low, high] = [Infinity, -Infinity];
    for (const v of sum) {
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
    sum.forEach((v, k) => {
      out[k * 4 + channel] = ((v - low) / (high - low)) * 255;
    });
  }
  return out;
}

/** How much of the headline is standing, along the page: the set shows its light only where it is. */
export function shares(width = 512): DataTexture {
  const texture = new DataTexture(new Uint8Array(width * 2).fill(255), width, 2, RedFormat, UnsignedByteType); // prettier-ignore
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const shared = /* glsl */ `
precision highp float;
uniform highp sampler2D uJoints; uniform sampler2D uNoise;
uniform float uTime, uWater;
uniform vec4 uPage, uPlate; uniform vec2 uFrame;
const float PI = 3.14159265;
float grime(vec3 p) { return texture(uNoise, p.xz + p.y * vec2(.73, .41)).r; }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
`;

/** The look of the stills' film (stage.ts), for one pixel at a time. */
const film = /* glsl */ `
vec2 pagePoint() { return uPage.xy + vec2(gl_FragCoord.x, uPage.w - gl_FragCoord.y) * uPage.z; }
float vignette(vec2 page) {
  vec2 q = page / uFrame - .5; float wide = uFrame.x / uFrame.y; q *= vec2(wide, 1.) / max(wide, 1.);
  return 1. - .3 * smoothstep(.12, .62, length(q));
}
vec3 film(vec3 c) {
  c *= 1.08 * vignette(pagePoint());
  float x = min(c.r, min(c.g, c.b)); c -= x < .08 ? x - 6.25 * x * x : .04;
  float peak = max(c.r, max(c.g, c.b));
  if (peak > .76) { float next = 1. - .0576 / (peak - .52); c *= next / peak; c = mix(c, vec3(next), 1. - 1. / (.15 * (peak - next) + 1.)); }
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(l), c, 1.04) * mix(vec3(.94, .99, 1.08), vec3(1.02, 1., .97), smoothstep(0., .7, l));
  c = clamp(c, 0., 1.);
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
  return mix(c, c * c * (3. - 2. * c), .2);
}`;

const shadow = /* glsl */ `
uniform highp sampler2DShadow uShadow; uniform mat4 uSun; uniform vec2 uTexel;
float lit(vec3 p, vec3 n) {
  vec3 s = (uSun * vec4(p + n * .022, 1.)).xyz * .5 + .5;
  if (s.x < 0. || s.x > 1. || s.y < 0. || s.y > 1.) return 1.;
  float a = ign(gl_FragCoord.xy) * 6.2831853, sum = 0.;
  for (int i = 0; i < 6; i++) {
    float r = sqrt((float(i) + .5) / 6.), t = float(i) * 2.39996323 + a;
    sum += texture(uShadow, vec3(s.xy + vec2(cos(t), sin(t)) * r * 3.2 * uTexel, s.z - .0009));
  }
  return sum / 6.;
}`;

/** The crew's work lamps: a cone each. */
const lamps = /* glsl */ `
uniform vec4 uLampAt[${LAMPS}], uLampTo[${LAMPS}];
float pool(vec3 p, vec3 n) {
  float sum = 0.;
  for (int i = 0; i < ${LAMPS}; i++) {
    vec3 d = p - uLampAt[i].xyz; float r2 = dot(d, d), r = sqrt(r2), along = dot(d, uLampTo[i].xyz) / r;
    sum += uLampAt[i].w * smoothstep(uLampTo[i].w, 1., along) * max(-dot(n, d) / r, 0.) / (.16 + r2);
  }
  return sum;
}`;

/** All light on a surface. Formulas after three.js's physical material, with the studio as a formula. */
const lighting = /* glsl */ `
${film}
${shadow}
${lamps}
uniform vec3 uFloodAt, uFloodTo; uniform float uFlood; uniform vec4 uGlow;
const vec3 SKY = normalize(${vec(SKY)});
${mirrored}
vec3 ambient(vec3 n) {
  float x = n.x, y = n.y, z = n.z;
  return max(vec3(.1937, .2369, .3453) + vec3(.16, .2158, .3417) * y + vec3(-.004, .0361, .0906) * z + vec3(-.0664, -.0832, -.1177) * x
    + vec3(-.0698, -.0893, -.1295) * x * y + vec3(.048, .067, .1026) * y * z + vec3(.0017, -.008, -.0221) * (3. * z * z - 1.)
    + vec3(-.0292, -.0356, -.0485) * x * z + vec3(.0032, -.004, -.0186) * (x * x - y * y), .012);
}
float shine(vec3 n, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(l + v); float a = max(rough * rough, .012), nh = max(dot(n, h), 0.), lh = max(dot(l, h), .1);
  float a2 = a * a, d = nh * nh * (a2 - 1.) + 1.;
  return a2 / (4. * PI * d * d * lh * lh * (a + .5));
}
vec3 light(vec3 p, vec3 n, vec3 v, vec3 color, float rough, float metal, float open, float sun, vec3 warm) {
  vec3 f0 = mix(vec3(.04), color, metal), diffuse = color * (1. - metal), hot = vec3(0.);
  vec3 sum = ambient(n) * open + warm * open;
  vec3 key = vec3(.589, .741, .95) * max(dot(n, SKY), 0.) * sun;
  sum += key / PI; hot += key * shine(n, v, SKY, max(rough, .3)) * f0;
  vec3 l = uFloodAt - p; float r2 = dot(l, l); l /= sqrt(r2);
  vec3 e = vec3(1., .9, .78) * uFlood * smoothstep(.921, .9998, -dot(l, uFloodTo)) * max(dot(n, l), 0.) / r2 * mix(.45, 1., open);
  sum += e / PI; hot += e * shine(n, v, l, rough) * f0;
  l = uGlow.xyz - p; r2 = dot(l, l); l /= sqrt(r2);
  e = vec3(1., .6, .28) * uGlow.w * max(dot(n, l) * .75 + .25, 0.) / (r2 + .05) * open;
  sum += e / PI; hot += e * shine(n, v, l, max(rough, .25)) * f0 * .6;
  sum += vec3(1., .88, .72) * pool(p, n) * open;
  float nv = max(dot(n, v), 1e-3);
  vec4 r = rough * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04);
  float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; vec2 ab = vec2(-1.04, 1.04) * a + r.zw;
  float seen = clamp(pow(nv + open, exp2(-16. * rough - 1.)) - 1. + open, 0., 1.);
  vec3 around = studio(reflect(-v, n), rough) + warm * .5 * (1. - rough);
  return sum * diffuse + hot + around * (f0 * ab.x + ab.y) * seen;
}`;

/** Light from a lit rectangle, the front of a word, at a point before it: worked out at every corner. */
const spill = /* glsl */ `
uniform vec4 uWords[${WORDS}]; uniform vec2 uRows[${WORDS}];
float side(vec3 a, vec3 b, vec3 n) {
  vec3 c = cross(a, b); float l = length(c);
  return l < 1e-6 ? 0. : dot(c / l, n) * acos(clamp(dot(normalize(a), normalize(b)), -1., 1.));
}
vec3 windowLight(vec3 p, vec3 n) {
  float e = 0.;
  for (int i = 0; i < ${WORDS}; i++) {
    float z = uRows[i].x - p.z;
    if (z > -.004) continue;
    vec4 w = uWords[i] - p.xxyy;
    vec3 a = vec3(w.x, w.z, z), b = vec3(w.y, w.z, z), c = vec3(w.y, w.w, z), d = vec3(w.x, w.w, z);
    e += max(-(side(a, b, n) + side(b, c, n) + side(c, d, n) + side(d, a, n)), 0.) * .5 * uRows[i].y;
  }
  return vec3(1., .58, .27) * e * .62 / PI;
}`;

const crewVaryings = /* glsl */ `
varying vec3 vWorld, vNormal, vObj, vWarm; varying vec4 vGauge;
flat varying int vKind; varying float vOpen;
`;

const crewVertex = /* glsl */ `
attribute vec4 aTag;
uniform float uFirst, uStride;
uniform mat4 uSun;
${crewVaryings}
#ifdef LETTER
varying vec3 vRay; flat varying vec3 vAt;
#endif
${spill}
void main() {
  int joint = (int(aTag.w + .5) + int(uFirst) + gl_InstanceID * int(uStride)) * ${TEXELS};
  vec4 a = texelFetch(uJoints, ivec2(joint, 0), 0), b = texelFetch(uJoints, ivec2(joint + 1, 0), 0), c = texelFetch(uJoints, ivec2(joint + 2, 0), 0);
  vGauge = texelFetch(uJoints, ivec2(joint + 3, 0), 0);
  vKind = int(aTag.x + .5); vOpen = aTag.y / 255.; vObj = position;
  vec3 p = position;
  // The links of a track run along it.
  if (vKind == 22 || vKind == 23) { float turn = aTag.z / 255. * 6.2831853, s = (vKind == 22 ? vGauge.y : vGauge.z) * .029; p.y += sin(turn) * s; p.z -= cos(turn) * s; }
  vec4 q = vec4(p, 1.);
  vWorld = vec3(dot(a, q), dot(b, q), dot(c, q));
  vNormal = normalize(vec3(dot(a.xyz, normal), dot(b.xyz, normal), dot(c.xyz, normal)));
  #ifdef LETTER
  // A letter that stands is part of the picture, its shadow too: only one that moves casts another.
  #ifdef CASTER
  if (vGauge.y < .01) { gl_Position = vec4(2., 2., 2., 1.); return; }
  #endif
  vec3 ray = vWorld - cameraPosition; float em = length(vec3(a.x, b.x, c.x));
  vOpen = step(normal.y, -.7); // Its underside
  vRay = vec3(a.x * ray.x + b.x * ray.y + c.x * ray.z, a.y * ray.x + b.y * ray.y + c.y * ray.z, a.z * ray.x + b.z * ray.y + c.z * ray.z) / em;
  vAt = vec3(vGauge.z, vGauge.w, em);
  #else
  // What hangs below the water line is cut off there.
  vWorld.y = max(vWorld.y, uWater);
  #endif
  #ifdef CASTER
  gl_Position = uSun * vec4(vWorld, 1.);
  #else
  vWarm = windowLight(vWorld, vNormal);
  vec3 at = vWorld;
  #ifdef MIRROR
  at.y = 2. * uWater - at.y;
  float deep = uWater - at.y;
  at.x += (sin(at.y * 23. + uTime * 1.7 + at.z * 9.) + sin(at.y * 41. - uTime * 2.3)) * .011 * smoothstep(0., .5, deep);
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
  #endif
}`;

/** Ropes, hoses and rams: a tube along a curve through three points, some of it paid out. */
const strandVertex = /* glsl */ `
attribute vec3 aFrom, aMid, aTo; attribute vec4 aLook;
uniform mat4 uSun;
${crewVaryings}
${spill}
void main() {
  float t = position.z * aLook.z, end = smoothstep(.9, 1., position.z) * aLook.w;
  vec3 p = mix(mix(aFrom, aMid, t), mix(aMid, aTo, t), t);
  vec3 along = mix(aMid - aFrom, aTo - aMid, t); along /= max(length(along), 1e-5);
  vec3 u = normalize(cross(along, abs(along.y) > .9 ? vec3(0., 0., 1.) : vec3(0., 1., 0.))), v = cross(along, u);
  vNormal = u * position.x + v * position.y;
  vWorld = p + vNormal * (aLook.x + end);
  vObj = vWorld; vKind = int(aLook.y + .5); vOpen = .85; vGauge = vec4(1., 0., 0., 0.);
  if (aLook.z <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  #ifdef CASTER
  gl_Position = uSun * vec4(vWorld, 1.);
  #else
  vWarm = windowLight(vWorld, vNormal);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
  #endif
}`;

const crewFragment = /* glsl */ `
uniform vec4 uCoat[28], uBody[28]; uniform mat4 uRoom; uniform float uBrim;
${crewVaryings}
${lighting}
void main() {
  vec3 n = normalize(vNormal), v = normalize(cameraPosition - vWorld);
  vec4 coat = uCoat[vKind], body = uBody[vKind];
  vec3 color = coat.rgb, glow = vec3(0.); float rough = coat.a, open = vOpen; int kind = int(body.z + .5);
  if (kind == ${LIGHT}) {
    // A lamp that is off is a grey pane.
    glow = color * vGauge.x; color = vec3(.12, .125, .135); rough = .3;
  } else if (kind == ${INDOORS}) {
    vec3 l = vec3(-.05, .15, .028) - vObj; float d = dot(l, l) + .0011;
    glow = color * vec3(1., .67, .38) * (max(dot(n, l), 0.) / (d * sqrt(d)) * .0105 * smoothstep(-.035, .012, l.y) + .42 * open * open) * mix(1., open, .5) * vGauge.x;
    color *= .12;
  } else {
    float a = grime(vObj * 1.7), b = grime(vObj * 6.3 + .37);
    color *= mix(1., .74 + .52 * a, body.y);
    float dust = smoothstep(.55, .95, n.y) * (.3 + .7 * b) * body.y * (1. - body.x);
    color = mix(color, vec3(.2, .185, .17), .14 * dust);
    rough = clamp(rough + (.34 * (b - .5) + .2 * dust) * body.y, .05, 1.);
    if (kind == ${GATE}) glow = vec3(.3, .14, .04) * exp(min(vObj.y, 0.) * 9.) * step(0., vObj.z) * (.25 + .75 * max(n.y, n.z)) * vGauge.x;
  }
  #ifdef MIRROR
  vec3 c = light(vWorld, n, v, color, max(rough, .4), body.x, open, 1., vWarm) + glow;
  c = film(c);
  float deep = max(vWorld.y - uWater, 0.), broken = grime(vec3(vWorld.x * .9, vWorld.y * 2.6 + uTime * .05, vWorld.z));
  float k = .8 * exp(-deep * .34) * smoothstep(.12, .5, broken + .25);
  // Somebody ashore: the quay's edge hides their lower half from the water, and ripples blur where it ends.
  float eye = 2. * uWater - cameraPosition.y, over = eye + (vWorld.y - eye) * (cameraPosition.z - uBrim) / (cameraPosition.z - vWorld.z);
  k *= mix(1., .7 * smoothstep(0., .5, over + .16 * (broken - .5)), step(vWorld.z, uBrim));
  gl_FragColor = vec4(c * k * .72, k);
  #else
  #ifdef STRAND
  float sun = 1.; // Too thin to throw a shadow on itself
  #else
  float sun = lit(vWorld, n);
  #endif
  vec3 c = light(vWorld, n, v, color, rough, body.x, open, sun, vWarm) + glow;
  if (kind == ${WET}) {
    // The lit room stands in the wet deck.
    vec3 o = (uRoom * vec4(vWorld, 1.)).xyz, d = normalize(mat3(uRoom) * reflect(-v, n)) + 1e-4;
    vec3 m = 1. / d, a = m * (o - vec3(0., .13, 0.)), h = abs(m) * vec3(.15, .115, .145);
    vec3 t0 = -a - h, t1 = -a + h; float near = max(t0.x, max(t0.y, t0.z)), far = min(t1.x, min(t1.y, t1.z));
    c += vec3(1., .56, .24) * smoothstep(-.02, .13, far - near) * step(0., far) * exp(-max(near, 0.) * 1.6) * uGlow.w * .34 * (.55 + .7 * grime(vObj * 2.1 + .2));
  }
  c += (color * .12 + vec3(.07, .08, .1) * pow(1. - max(dot(n, v), 0.), 3.)) * vGauge.w; // Under the pointer
  gl_FragColor = vec4(film(c), 1.);
  #endif
}`;

/** The headline's buildings. While one stands, it is exactly its picture; once it moves, it is lit here. */
const letterFragment = /* glsl */ `
uniform sampler2D uBase; uniform vec4 uCoat[28], uBody[28];
${crewVaryings}
varying vec3 vRay; flat varying vec3 vAt;
${noise}
${interior}
${lighting}
// Rooms go dark from the top and light up again from the ground, not all of a floor at once.
float power(vec2 room, float level) { return smoothstep(0., .08, level * 1.12 - (room.y * .15 + hash1(room + vAt.xy) * .3 + .02)); }
void main() {
  float moved = vGauge.y, level = vGauge.x;
  vec2 uv = (pagePoint() - uPlate.xy) / uPlate.zw;
  float live = max(smoothstep(0., .5, moved), step(level, .999));
  vec3 was = texture(uBase, uv).rgb;
  if (live < .004) { gl_FragColor = vec4(was, 1.); return; }
  vec3 n = normalize(vNormal), v = normalize(cameraPosition - vWorld), glow = vec3(0.), color = uCoat[vKind].rgb;
  float rough = uCoat[vKind].a, px = max(length(fwidth(vObj)) * .7, 1e-5), open = 1.;
  // Lying on its back it mirrors the sky, not the light along the horizon.
  float lying = smoothstep(.55, .9, n.y);
  if (vKind == 24) {
    vec3 d = normalize(vRay) + 1e-5;
    float bar = max(bars(vObj.y, TALL, SLAB, px), bars(vObj.x - FIRST, WIDE, .0046, px));
    vec3 inside = min(roomAt(vObj, d, vec3(vAt.xy, 0.)), vec3(4.));
    glow = inside * mix(vec3(.02, .035, .06), vec3(1.), power(vec2(floor((vObj.x - FIRST) / WIDE), floor(vObj.y / TALL)), level)) * (1. - bar);
    color *= bar; rough = mix(mix(rough, .5, lying), .5, bar);
  } else if (vKind == 25) {
    float py = max(fwidth(vObj.y), 1e-5), pz = max(fwidth(vObj.z), 1e-5);
    float roof = smoothstep(.6, .75, dot(n, normalize(vec3(0., 1., 0.))));
    float t = fract(vObj.y / TALL) * TALL, w = clamp((t - .03) / py, 0., 1.) * clamp((.137 - t) / py, 0., 1.);
    float s = (-vObj.z - .05) / .075, cell = floor(s);
    w *= step(0., s) * step(s, 2.) * clamp((.5 - abs(fract(s) - .5) - .2) * .075 / pz, 0., 1.) * step(pz * .2, py);
    float k = hash1(vec3(floor(vObj.y / TALL), cell, floor(vAt.x * 5.) + floor(vObj.x * 9.)));
    glow = vec3(.95, .6, .32) * w * step(.3, k) * (.5 + .5 * smoothstep(.03, .137, t)) * power(vec2(cell, floor(vObj.y / TALL)), level);
    color = mix(color, vec3(.012, .016, .024), w);
    color *= 1. - .72 * vOpen; rough = mix(rough, .85, vOpen);
  }
  vec3 c = light(vWorld, n, v, color, rough, 0., open, lit(vWorld, n), vWarm * .3) + glow;
  gl_FragColor = vec4(mix(was, film(c), live), 1.);
}`;

const setVertex = /* glsl */ `
varying vec3 vWorld, vNormal;
void main() { vWorld = position; vNormal = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;

const setFragment = /* glsl */ `
uniform sampler2D uBase, uBare, uShare; uniform float uFold, uBrim; uniform vec4 uGlow;
varying vec3 vWorld, vNormal;
#ifdef WATER
uniform vec4 uShore;
#endif
${film}
${shadow}
${lamps}
void main() {
  vec2 page = pagePoint();
  #ifndef WATER
  // Under water a wall only hides what is behind it. The water itself is drawn later, all over it but for
  // a hair at the top, or there would be a gap between the two.
  if (vWorld.y < uWater - .015 && vWorld.z > uBrim - .01) { gl_FragColor = vec4(0.); return; }
  #else
  // Slow rings and a fine ripple push the picture about, less so along the banks: next to the quay they
  // would pull its wall into the water.
  vec2 p = vWorld.xz;
  vec4 a = texture(uNoise, p * vec2(.11, .3) + uTime * vec2(.006, .011)), b = texture(uNoise, p * vec2(.33, .8) - uTime * vec2(.013, .009));
  float calm = smoothstep(0., .5, p.x - uShore.x) * smoothstep(0., .5, uShore.y - p.x) * smoothstep(0., 1.6, p.y - uShore.z) * smoothstep(0., .5, uShore.w - p.y);
  vec2 push = (a.rg + b.gr - 1.) * vec2(13., 34.) * calm;
  page += push;
  #endif
  vec2 uv = (page - uPlate.xy) / uPlate.zw;
  float share = texture(uShare, vec2(uv.x, page.y < uFold ? .25 : .75)).r;
  vec3 c = mix(texture(uBare, uv).rgb, texture(uBase, uv).rgb, share);
  #ifdef WATER
  c += vec3(.03, .05, .08) * (b.r - .5) * calm;
  float r2 = dot(uGlow.xyz - vWorld, uGlow.xyz - vWorld);
  c += vec3(.5, .24, .07) * uGlow.w / (r2 * 2.6 + .5) * (.35 + 1.1 * a.r * b.g) * .55;
  c *= mix(.6, 1., lit(vWorld, vNormal));
  c += c * pool(vWorld, vNormal) * .8;
  #else
  c *= mix(.62, 1., lit(vWorld, vNormal));
  float l = pool(vWorld, vNormal);
  c += (c * 1.5 + .05) * vec3(1., .9, .76) * l * (1. - .4 * min(l, 1.));
  #endif
  gl_FragColor = vec4(c + (ign(gl_FragCoord.xy) - .5) * .006, 1.);
}`;

/** Soft darkness where something stands. */
const blobVertex = /* glsl */ `
attribute vec3 aAt; attribute vec4 aShape;
varying vec2 vUv; varying float vDark;
void main() {
  float c = cos(aShape.z), s = sin(aShape.z); vec2 p = position.xy * aShape.xy;
  vUv = position.xy; vDark = aShape.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(aAt + vec3(p.x * c + p.y * s, 0., p.y * c - p.x * s), 1.);
}`;
const blobFragment = /* glsl */ `
varying vec2 vUv; varying float vDark;
void main() {
  // A box with round edges, blurred.
  vec2 q = max(abs(vUv) - .42, 0.) / .58; float k = 1. - clamp(length(q), 0., 1.);
  gl_FragColor = vec4(.004, .009, .022, vDark * k * k * (3. - 2. * k));
}`;

/** Halos around lights, and dust: soft discs that face the reader. */
const spriteVertex = /* glsl */ `
attribute vec3 aAt; attribute vec2 aSize; attribute vec4 aColor;
varying vec2 vUv; varying vec4 vColor;
void main() {
  vUv = position.xy; vColor = aColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(aAt + vec3(position.xy * aSize, 0.), 1.);
}`;
const spriteFragment = /* glsl */ `
varying vec2 vUv; varying vec4 vColor;
void main() {
  float k = max(1. - dot(vUv, vUv), 0.); k *= k * k;
  gl_FragColor = vColor * k;
}`;
