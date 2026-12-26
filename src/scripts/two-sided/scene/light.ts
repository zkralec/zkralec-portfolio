import {
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  PlaneGeometry,
  RepeatWrapping,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  type IUniform,
  type Texture,
} from 'three';
import { lampAt, SOFT } from '../../../lib/two-sided-lens';

/**
 * One lamp over the reader's shoulder. A side is a stack of flat parts, so every part knows how far any
 * point is from the outline of every other one. From that distance come its shadow, soft in proportion
 * to its height, the shade where it stands on something, and the color it throws there. No shadow maps:
 * nothing is drawn twice and nothing has a resolution.
 */
export const lamp = new Vector3(lampAt.x, lampAt.y, lampAt.z);
/** Something this many times its own height away does nothing to a point, and costs one distance. */
const FAR = 4;

/** What stands in the light. The strings are GLSL; `from` and `to` are heights over its side. */
export interface Caster {
  name: string;
  /** Distance from `p` to its outline, less than 0 inside. */
  distance: string;
  /** Its middle, or for something long the place in it that is nearest to `p`. */
  middle: string;
  from: string;
  to: string;
  /** What it lends its surroundings. */
  tint: string;
  /** How dark the gap along its edge is, 0 to 1: for white paper on white, which shows no shade there. */
  seam?: number;
}

/** Numbers a shader takes from the layout, so the same program draws every size of slab. */
export class Numbers {
  readonly list: Vector4[] = [];
  private count = 0;

  /** The GLSL for one number, or for two as a vec2. */
  of = (...values: number[]): string => {
    if ((this.count % 4) + values.length > 4)
      this.count += 4 - (this.count % 4);
    const slot = Math.floor(this.count / 4);
    const first = this.count % 4;
    const vector = (this.list[slot] ??= new Vector4());
    values.forEach((value, i) => vector.setComponent(first + i, value));
    this.count += values.length;
    return `N[${slot}].${'xyzw'.slice(first, first + values.length)}`;
  };
}

export const SHAPES = /* glsl */ `
  float disc(vec2 p, vec2 c, float r) { return length(p - c) - r; }
  float box(vec2 p, vec2 c, vec2 h, float r) {
    vec2 q = abs(p - c) - h + r;
    return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
  }
  float bar(vec2 p, vec2 a, vec2 b, float r) {
    vec2 k = p - a, l = b - a;
    return length(k - l * clamp(dot(k, l) / dot(l, l), 0., 1.)) - r;
  }
  vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x + s * p.y, c * p.y - s * p.x); }`;

const shade = (casters: Caster[], first: number) => /* glsl */ `
  void shade(vec3 p, float me, vec2 lean, inout float sun, inout float open, inout vec3 near) {
    float h, t, w, e, o, k = 1. / max(dot(lean, lean), 1e-4);
    ${casters
      .map(
        ({ name, middle, from, to, tint, seam }, index) => /* glsl */ `
    h = ${to} - p.z;
    if (h > .25 && abs(me - ${index + first}.) > .5) {
      e = ${name}(p.xy);
      if (e < h * ${FAR.toFixed(1)}) {
        t = clamp(dot(${middle} - p.xy, lean) * k, clamp(${from} - p.z, 0., h), h);
        w = .55 + t * ${SOFT.toFixed(3)};
        sun *= smoothstep(-w, w, ${name}(p.xy + lean * t));
        o = max(0., .5 - .5 * e / sqrt(e * e + h * h) - ${(0.5 - (0.5 * FAR) / Math.hypot(FAR, 1)).toFixed(5)});
        open *= 1. - .9 * o;
        near += o * ${tint};
        ${seam ? `t = 1. - ${seam.toFixed(2)} * exp(-e * e * .07); sun *= t; open *= t;` : ''}
      }
    }`,
      )
      .join('')}
  }`;

export const tintOf = (color: Color) =>
  `vec3(${color
    .toArray()
    .map((part) => part.toFixed(4))
    .join()})`;

/** Uniforms every part of one side shares. */
export interface Side {
  uFrame: IUniform<Matrix4>;
  uLamp: IUniform<Vector3>;
  [name: string]: IUniform;
}
export const side = (): Side => ({
  uFrame: { value: new Matrix4() },
  uLamp: { value: new Vector3() },
});

/** Paper and brass, in the light of one side. On a front, the board is caster 1 and what lies on it follows. */
export function matter(
  shared: Side,
  grain: Texture,
  board: { half: Vector2; thickness: number },
  casters: Caster[],
  {
    glsl = '',
    front = false,
    holes = '1e4',
    bump = 0.28,
    clip,
  }: {
    glsl?: string;
    front?: boolean;
    holes?: string;
    bump?: number;
    /** What is not there: a part that goes into a slit ends at it. */
    clip?: string;
  } = {},
): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      ...shared,
      uGrain: { value: grain },
      uBoard: {
        value: new Vector3(board.half.x, board.half.y, board.thickness),
      },
    },
    defines: { BUMP: bump.toFixed(3) },
    vertexShader: /* glsl */ `
      attribute vec4 facing, paint;
      uniform mat4 uFrame;
      varying vec3 vP, vN, vGrain, vPaint;
      flat varying float vMe, vMetal;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.);
        vec3 n = facing.xyz / 127.;
        vP = (uFrame * w).xyz;
        vN = mat3(uFrame) * (mat3(modelMatrix) * n);
        // A part that is made longer or shorter keeps its grain.
        vec2 at = position.xy * vec2(length(modelMatrix[0]), length(modelMatrix[1]));
        vGrain = abs(n.z) > .5 ? vec3(at, 1.) : vec3((at.x + at.y) * 1.7, position.z * 3.4, 0.);
        vPaint = pow(paint.rgb, vec3(2.2));
        vMe = facing.w;
        vMetal = paint.a;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uGrain;
      uniform vec3 uLamp, uBoard;
      varying vec3 vP, vN, vGrain, vPaint;
      flat varying float vMe, vMetal;
      const vec3 KEY = vec3(1., .965, .915) * .86, SKY = vec3(.93, .97, 1.) * .44, GROUND = vec3(.96, .95, .95) * .3;
      // White paper near the lamp is whiter than a screen. What is nearly white is pressed together under
      // white, so that paper has its grain and its edges everywhere, and it keeps its hue.
      const float KNEE = .86;
      vec3 press(vec3 c) {
        float most = max(c.r, max(c.g, c.b));
        return most > KNEE ? c * (1. - (1. - KNEE) * exp((KNEE - most) / (1. - KNEE))) / most : c;
      }
      ${SHAPES}
      ${glsl}
      ${casters.map(({ name, distance }) => `float ${name}(vec2 p) { return ${distance}; }`).join('\n')}
      ${shade(casters, front ? 2 : 1)}
      float board(vec2 p) { return max(box(p, vec2(0.), uBoard.xy, 3.), -(${holes})); }
      void main() {
        ${clip ? `if (${clip}) discard;` : ''}
        vec3 n = normalize(vN), toLamp = uLamp - vP;
        vec4 g = texture(uGrain, vGrain.xy / 512.);
        vec2 slope = (g.xy * 2. - 1.) * BUMP;
        vec3 bent = normalize(n + (vGrain.z > .5 ? vec3(slope * sign(n.z), 0.) : vec3(0., slope)));
        vec3 paint = vPaint * (1. + (g.a - .5) * .045 * vGrain.z + (g.b - .5) * .07);
        float far = length(toLamp), sun = 1., open = 1.;
        vec3 L = toLamp / far, near = vec3(0.), p = vP + n * 1.3;
        float reach = ${(lamp.length() ** 2).toFixed(1)} / (far * far);
        vec2 lean = toLamp.xy / max(abs(toLamp.z), 200.);
        lean *= min(1., 3. / max(length(lean), 1e-3));
        if (toLamp.z > 0.) {
          shade(p, vMe, lean, sun, open, near);
          ${
            front
              ? /* glsl */ `if (p.z < -.4) {
            float w = .7 - p.z * ${SOFT.toFixed(3)}, e = board(p.xy);
            sun *= smoothstep(-w, w, board(p.xy - lean * p.z));
            // Its own edge is only as dark as an edge is; what is under it is darker the deeper it is.
            open *= abs(vMe - 1.) < .5 ? 1. - .22 * smoothstep(0., 1., -p.z / uBoard.z) : .5 + .5 * e / sqrt(e * e + p.z * p.z);
          }`
              : ''
          }
        } else {
          float w = 1. + (p.z + uBoard.z) * ${SOFT.toFixed(3)};
          sun *= smoothstep(-w, w, min(board(p.xy + lean * max(p.z, 0.)), board(p.xy + lean * (max(p.z, 0.) + uBoard.z))));
        }
        vec3 color;
        if (vMetal > .5) {
          vec3 r = reflect(vec3(0., 0., -1.), n);
          float shine = .2 + .22 * r.y + .5 * smoothstep(.72, .98, dot(r, normalize(vec3(-.32, .5, .8)))) * (.35 + .65 * sun) + .16 * smoothstep(.5, .9, r.x);
          shine = clamp(shine * (.55 + .45 * open) * 1.5, 0., 1.);
          color = mix(mix(vec3(.068, .023, .002), vec3(.584, .254, .023), smoothstep(0., .5, shine)), vec3(1., .77, .35), smoothstep(.5, 1., shine));
        } else {
          float facing = dot(bent, L);
          float up = .5 + .5 * dot(bent, normalize(L * .55 + vec3(0., 0., .6)));
          vec3 key = KEY * reach;
          vec3 light = key * max((facing + .06) / 1.06, 0.) * sun
            + mix(GROUND, SKY, up) * open
            + near * key * .5
            + paint * key * .06 * (1. - sun) * open;
          color = paint * light;
        }
        gl_FragColor = vec4(press(color), 1.);
        #include <colorspace_fragment>
      }`,
  });
}

const BOXES = 3;

/**
 * The wall. Its shadows are soft everywhere, so they are worked out on a small picture first: from each
 * point 56 rays go to different parts of the lamp, and some of them meet a slab.
 */
export function wallMaterials(grain: Texture, color: Color, edge: Color) {
  const uniforms = {
    uGrain: { value: grain },
    uColor: { value: color },
    uEdge: { value: edge },
    uShade: { value: null as Texture | null },
    uSize: { value: new Vector2(1, 1) },
    uView: { value: new Vector2(1, 1) },
    uLamp: { value: lamp },
    uHalf: { value: Array.from({ length: BOXES }, () => new Vector3()) },
    uInverse: { value: Array.from({ length: BOXES }, () => new Matrix4()) },
  };
  const vertexShader = /* glsl */ `
    varying vec3 vW;
    void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const shadow = new ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader: /* glsl */ `
      uniform vec3 uLamp, uHalf[${BOXES}];
      uniform mat4 uInverse[${BOXES}];
      varying vec3 vW;
      float meets(vec3 from, vec3 way, vec3 size) {
        vec3 m = 1. / way, k = abs(m) * size, a = -m * from - k, b = -m * from + k;
        return smoothstep(-22., 22., min(min(b.x, b.y), b.z) - max(max(a.x, a.y), a.z));
      }
      void main() {
        vec3 L = normalize(uLamp - vW), u = normalize(cross(L, vec3(0., 1., .01))), v = cross(u, L);
        vec3 from[${BOXES}];
        for (int b = 0; b < ${BOXES}; b++) from[b] = (uInverse[b] * vec4(vW, 1.)).xyz;
        float s = 0.;
        for (int i = 0; i < 56; i++) {
          float r = sqrt((float(i) + .5) / 56.) * ${(SOFT * 1.2).toFixed(3)}, a = float(i) * 2.39996;
          vec3 way = normalize(L + (u * cos(a) + v * sin(a)) * r);
          float hit = 0.;
          for (int b = 0; b < ${BOXES}; b++) if (uHalf[b].x > 0.) hit = max(hit, meets(from[b], mat3(uInverse[b]) * way, uHalf[b]));
          s += hit;
        }
        gl_FragColor = vec4(vec3(s / 56.), 1.);
      }`,
  });
  const wall = new ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader: /* glsl */ `
      uniform sampler2D uGrain, uShade;
      uniform vec3 uLamp, uColor, uEdge;
      uniform vec2 uSize, uView;
      varying vec3 vW;
      // Smooth between the small picture's points, not only straight.
      float shade(vec2 at) {
        vec2 size = vec2(textureSize(uShade, 0)), p = at * size - .5, i = floor(p), f = p - i;
        vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f);
        vec2 w12 = w1 + w2, a = (i - .5) / size, b = (i + .5 + w2 / w12) / size, c = (i + 2.5) / size;
        float s = texture(uShade, vec2(b.x, a.y)).r * w12.x * w0.y + texture(uShade, vec2(a.x, b.y)).r * w0.x * w12.y
          + texture(uShade, b).r * w12.x * w12.y + texture(uShade, vec2(c.x, b.y)).r * w3.x * w12.y + texture(uShade, vec2(b.x, c.y)).r * w12.x * w3.y;
        return clamp(s / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y), 0., 1.);
      }
      void main() {
        vec3 L = normalize(uLamp - vW);
        float s = shade(gl_FragCoord.xy / uSize);
        vec3 color = mix(uColor, uEdge, smoothstep(.15, .95, length(vW.xy / uView)));
        color *= .97 + .06 * texture(uGrain, vW.xy / 620.).b;
        gl_FragColor = vec4(color * (.66 * max(L.z, 0.) * (1. - s) + .44 * (1. - .35 * s)), 1.);
        #include <colorspace_fragment>
      }`,
  });
  return {
    shadow,
    wall,
    uniforms,
    geometry: new PlaneGeometry(1, 1),
    boxes: BOXES,
  };
}

/** The words of a side, printed on it while it turns: one channel of ink. */
export function inkMaterial(ink: Color) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uInk: { value: ink },
      uWords: { value: null as Texture | null },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uInk;
      uniform sampler2D uWords;
      varying vec2 vUv;
      void main() {
        gl_FragColor = vec4(uInk, 1. - texture(uWords, vUv).r);
        #include <colorspace_fragment>
      }`,
  });
}

/** Cotton paper, from the worker that draws it. */
export async function paperGrain(): Promise<DataTexture> {
  const worker = new Worker(new URL('./grain.worker.ts', import.meta.url), {
    type: 'module',
  });
  const pixels = await new Promise<Uint8ClampedArray>((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data);
    worker.onerror = reject;
  });
  worker.terminate();
  const texture = new DataTexture(new Uint8Array(pixels.buffer), 512, 512);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
