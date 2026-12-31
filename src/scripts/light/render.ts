/**
 * Draws what the light has built so far. Every letter pixel and every particle knows when the light passed
 * it, so its heat is only a matter of how long ago that was. Plain WebGL 2; light adds up by keeping the
 * brighter of two colors (MAX), which stays crisp where glows would pile up.
 */
import type { Lily } from '../../lib/lily';
import type { Ink, Picture } from './ink';
import { RAMP, type Crossing, type Pass, type Plan } from './path';
import type { Box } from './rest';

export type Color = [number, number, number];

export const UNEASE = `
const float RAMP = ${RAMP.toFixed(3)};
const float TOP = 1. / (1. - RAMP);
float unease(float x) {
  x = clamp(x, 0., 1.);
  float edge = TOP * RAMP * .5;
  if (x < edge) return sqrt(2. * RAMP * x / TOP);
  if (x > 1. - edge) return 1. - sqrt(2. * RAMP * (1. - x) / TOP);
  return x / TOP + RAMP * .5;
}
float since(vec4 pass, float clock, float x) {
  return clock - pass.x - pass.y * unease((x - pass.z) / (pass.w - pass.z));
}`;

/** For drawings of one box on the page, on whole pixels: `uBox` is where, and `quad` draws it. */
export const BOX_VERTEX = `#version 300 es
uniform vec4 uBox;
uniform vec3 uView;
uniform float uDensity;
out vec2 vAt; // on the page
out vec2 vUv; // in the box
void main() {
  vUv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vAt = uBox.xy + vUv * uBox.zw;
  vec2 origin = floor((uBox.xy - vec2(0., uView.z)) * uDensity + .5) / uDensity;
  vec2 screen = (origin + vUv * uBox.zw) / uView.xy;
  gl_Position = vec4(screen.x * 2. - 1., 1. - screen.y * 2., 0., 1.);
}`;

const LETTERS_VERTEX = `#version 300 es
uniform vec4 uBox;  // where the picture belongs on the page
uniform vec4 uPart; // the part of it to draw, from its corner
uniform vec4 uTo;   // and where that goes
uniform vec3 uView;
uniform float uDensity;
out vec2 vAt;
out vec2 vUv;
out vec2 vPage;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 at = uPart.xy + corner * uPart.zw;
  vAt = uBox.xy + at;
  vUv = at / uBox.zw;
  vPage = uTo.xy + corner * uTo.zw;
  vec2 origin = uTo.xy - vec2(0., uView.z);
  // At its own size it sits on whole pixels.
  if (uTo.z == uPart.z) origin = floor(origin * uDensity + .5) / uDensity;
  vec2 screen = (origin + corner * uTo.zw) / uView.xy;
  gl_Position = vec4(screen.x * 2. - 1., 1. - screen.y * 2., 0., 1.);
}`;

const LETTERS_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uInk, uRows;
uniform float uRowCount;
uniform vec4 uBox;
uniform float uFoot, uTop, uPitch, uReach, uClock, uCool, uCut;
uniform vec3 uGap;   // the gap between two rows: how dark, and where it starts and ends
uniform float uThere; // it's plain text until the light passes
uniform float uWhole; // how much of the gap what's marked goes without
uniform vec3 uSwell; // water: how far its rows rise and fall, the time, and how much the pointer stirs it
uniform int uCount;
uniform vec4 uPass[64];
uniform vec4 uAgain[24];
uniform vec2 uAgainAt[24];
uniform int uAgainCount;
uniform float uAgainClock, uRest, uTint, uHeat, uHalo, uOut, uShine;
uniform vec3 uColor, uHot;
uniform vec3 uLight;
uniform vec4 uPluck;
uniform vec4 uEach[50]; // rows of their own, from the top: how far each has slid and how bright it is, two to a vector
uniform int uEachCount;
uniform sampler2D uWater; // how high the water stands in px, and how lately the light was near
uniform float uWet;
in vec2 vAt;
in vec2 vUv;
in vec2 vPage;
out vec4 color;
${UNEASE}
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  float y = vAt.y;
  float crest = 0.;
  if (uSwell.x > 0.) {
    // Two slow waves cross, and the pointer sends rings out. The shore stays where it is.
    crest = sin(vAt.x * .017 + vAt.y * .011 - uSwell.y * .8) + .7 * sin(vAt.x * .031 - vAt.y * .019 + uSwell.y * .55);
    float off = distance(vAt, uPluck.xy);
    crest += uSwell.z * exp(-off * off / 9000.) * sin(off * .11 - uSwell.y * 6.5);
    y += uSwell.x * crest;
  }
  vec2 water = uWet > 0. ? textureLod(uWater, vUv, 0.).rg : vec2(0.);
  y += water.r;
  float row = floor((uFoot - y) / uPitch);
  float mid = uFoot - (row + .5) * uPitch;
  int i = clamp(int((row + .5) * uPitch / uReach), 0, uCount - 1);
  vec2 own = vec2(0., 1.);
  if (uEachCount > 0) {
    int n = clamp(uEachCount - 1 - int(row), 0, uEachCount - 1);
    vec4 two = uEach[n >> 1];
    own = (n & 1) == 0 ? two.xy : two.zw;
  }
  float old = since(uPass[i], uClock, vAt.x - own.x);
  bool plain = old < 0. && uThere > .5;
  if (plain) old = 1e3;
  if (old < 0.) discard;
  // The pointer plucks the rows sideways, each a little differently.
  vec2 away = (vec2(vAt.x, mid) - uPluck.xy) / vec2(uPluck.w, uPluck.w * .42);
  float shift = uPluck.z * exp(-dot(away, away)) * (.7 + .5 * hash(row));
  vec2 uv = vec2(vUv.x - (shift + own.x) / uBox.z, vUv.y);
  vec2 ink = textureLod(uInk, uv, 0.).rg;
  float marked = ink.r > 0. ? min(1., ink.g / ink.r) : 0.;
  // Outside its rows the texture would repeat the outermost one.
  bool printed = row >= 0. && row < uRowCount;
  if (uCut > .5 && !plain) ink.r = printed ? textureLod(uRows, vec2(uv.x, (row + .5) / uRowCount), 0.).r : 0.;
  float across = abs(fract((uFoot - y) / uPitch) - .5) * 2.;
  float bead = plain ? 1. : 1. - uGap.x * smoothstep(uGap.y, uGap.z, across) * (1. - uWhole * marked);
  float heat = max(uHeat, exp(-old / uCool));
  float strength = 1. + .3 * crest * min(1., uSwell.x) * (1. - marked);
  // Water that stands high catches the light, and the shore keeps some of it for a while.
  strength *= 1. + clamp(water.r * .22, -.45, 1.1) * (1. - marked);
  strength *= min(own.y, 1.);
  heat = max(heat, water.g * mix(.3, .8, marked));
  heat = max(heat, own.y - 1.);
  vec3 base = uColor;
  // Where the light has gone over it a second time, what's marked stays lit and the rest goes dark.
  float again = uAgainCount < 0 ? old : -1.;
  for (int k = 0; k < uAgainCount; k++) {
    if (vAt.y < uAgainAt[k].x || vAt.y >= uAgainAt[k].y) continue;
    again = since(uAgain[k], uAgainClock, vAt.x);
    break;
  }
  if (again >= 0.) {
    heat = max(heat, exp(-again / (uCool * 1.6)));
    base = mix(uColor, vec3(1.), uTint * marked);
    strength *= mix(mix(uRest, 1., marked), 1., exp(-again / .15));
  }
  float d = distance(vPage, uLight.xy);
  float near = uLight.z * exp(-d * d / 5200.);
  // It shines on the water around it.
  if (uWet > 0.) strength += near * .42 * (1. - marked);
  vec3 c = mix(base, uHot, max(smoothstep(.03, .7, heat), near * .8)) * strength;
  // Just lit rows glow a little past the letters' edges.
  float halo = (textureLod(uInk, vUv, 4.2).r * heat * heat * .62 + textureLod(uInk, vUv, 2.6).r * heat * .22) * uHalo * strength;
  float rows = (uFoot - uTop) / uPitch;
  float out_ = 1. - smoothstep(0., .12, uOut * 1.12 - (1. - row / rows));
  c = max(c * ink.r * bead, mix(uColor, uHot, .4) * halo) * out_ * uShine;
  color = vec4(c, 1.);
}`;

/** Where a particle of the lily is on the page: flat on it at first, then off it and turning. */
const POSE = `
uniform vec3 uPlace; // center x, center y (page px), radius (px)
uniform float uLift, uSpin, uTilt;
vec3 pose(vec3 p) {
  // The lowest rows let go first.
  float l = clamp((uLift - (p.y * .5 + .5) * .4) / .6, 0., 1.);
  l = l * l * (3. - 2. * l);
  float a = uSpin * l, b = uTilt * l;
  p.z *= l;
  p = vec3(p.x * cos(a) + p.z * sin(a), p.y, p.z * cos(a) - p.x * sin(a));
  p = vec3(p.x, p.y * cos(b) - p.z * sin(b), p.z * cos(b) + p.y * sin(b));
  float near = 3.3 / (3.3 - p.z - .26 * l);
  return vec3(uPlace.xy + vec2(p.x, -p.y - .03 * l) * uPlace.z * near, p.z * l);
}`;

const PUSH_VERTEX = `#version 300 es
layout(location = 0) in vec3 aPlace;
layout(location = 3) in vec4 aState;
uniform vec4 uPointer; // page x, y, strength, radius
uniform vec2 uSweep;   // the pointer's speed, px/s
uniform float uStep;
out vec4 vState;
${POSE}
void main() {
  vec2 at = pose(aPlace).xy + aState.xy;
  vec2 away = at - uPointer.xy;
  float d = length(away);
  float hold = exp(-d * d / (uPointer.w * uPointer.w));
  float own = fract(sin(float(gl_VertexID) * 12.9898) * 43758.5453);
  vec2 force = away / max(d, 6.) * hold * uPointer.z * (5200. + 5200. * own)
    + uSweep * hold * uPointer.z * (3. + 5. * own)
    - aState.xy * (44. + 50. * own) - aState.zw * (6. + 4. * own);
  vec2 speed = aState.zw + force * uStep;
  vState = vec4(aState.xy + speed * uStep, speed);
}`;

const NOTHING = `#version 300 es
precision mediump float;
out vec4 color;
void main() { color = vec4(0.); }`;

const LILY_VERTEX = `#version 300 es
layout(location = 0) in vec3 aPlace;
layout(location = 1) in float aLit;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec4 aState;
uniform vec3 uView;
uniform float uDensity, uClock, uSize, uShine, uPushed;
uniform vec3 uColor, uHot, uLight;
out vec3 vColor;
${POSE}
void main() {
  vec3 at = pose(aPlace);
  at.xy += aState.xy * uPushed;
  float old = uClock - aLit;
  float heat = exp(-max(old, 0.) / .42);
  float shade = dot(aColor, vec3(.35, .5, .15));
  vec3 c = mix(uColor * (.42 + .95 * shade), aColor * vec3(1.22, .84, .42), .4);
  c *= .96 + .72 * at.z + min(.5, length(aState.zw) * uPushed * .0011);
  float d = distance(at.xy, uLight.xy);
  c = mix(c, uHot, max(smoothstep(.03, .75, heat), uLight.z * .7 * exp(-d * d / 4200.)));
  vColor = c * uShine;
  gl_PointSize = old < 0. ? 0. : uSize * uDensity * (1. + at.z * .5) * (1. + heat * .7);
  vec2 screen = (at.xy - vec2(0., uView.z)) / uView.xy;
  gl_Position = old < 0. ? vec4(2., 2., 2., 1.) : vec4(screen.x * 2. - 1., 1. - screen.y * 2., 0., 1.);
}`;

const LILY_FRAGMENT = `#version 300 es
precision mediump float;
in vec3 vColor;
out vec4 color;
void main() {
  vec2 at = (gl_PointCoord - .5) * vec2(2., 2.5);
  float d = length(at);
  color = vec4(vColor * (1. - smoothstep(.62, 1., d)), 1.);
}`;

const STROKE_VERTEX = `#version 300 es
layout(location = 0) in vec4 aEnds;  // page px
layout(location = 1) in vec4 aStyle; // half width at each end, brightness at each end
uniform vec3 uView;
uniform float uGlow;
out vec2 vAt;
flat out vec4 vEnds;
flat out vec4 vStyle;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec2 along = aEnds.zw - aEnds.xy;
  float far = length(along);
  vec2 u = far > .001 ? along / far : vec2(1., 0.);
  float room = max(aStyle.x, aStyle.y) + 2. + uGlow;
  vAt = (aEnds.xy + aEnds.zw) * .5 + u * corner.x * (far * .5 + room) + vec2(-u.y, u.x) * corner.y * room;
  vEnds = aEnds;
  vStyle = aStyle;
  vec2 screen = (vAt - vec2(0., uView.z)) / uView.xy;
  gl_Position = vec4(screen.x * 2. - 1., 1. - screen.y * 2., 0., 1.);
}`;

const STROKE_FRAGMENT = `#version 300 es
precision highp float;
uniform float uGlow, uDensity, uWhite;
uniform vec3 uColor;
in vec2 vAt;
flat in vec4 vEnds;
flat in vec4 vStyle;
out vec4 color;
void main() {
  vec2 along = vEnds.zw - vEnds.xy;
  float h = clamp(dot(vAt - vEnds.xy, along) / max(dot(along, along), .0001), 0., 1.);
  float d = length(vAt - mix(vEnds.xy, vEnds.zw, h)) - mix(vStyle.x, vStyle.y, h);
  float power = mix(vStyle.z, vStyle.w, h);
  float solid = 1. - smoothstep(-.6 / uDensity, .6 / uDensity, d);
  if (uGlow > 0.) {
    d = max(d, 0.);
    float edge = 1. - smoothstep(uGlow * .5, uGlow, d);
    vec3 halo = mix(uColor, vec3(1.), .3) * (.62 * exp(-d / 5.) + .13 * exp(-d / 20.)) * edge;
    color = vec4((vec3(solid) + halo) * power, 1.);
  } else {
    color = vec4(mix(uColor, vec3(1.), smoothstep(.25, 1., power) * uWhite) * power * solid, 1.);
  }
}`;

/** A picture on the graphics card, and how the light builds it. */
export interface Print<T extends Picture = Picture> {
  ink: T;
  plan: Plan;
  pitch: number;
  texture: WebGLTexture;
  /** Big letters only: their printed rows. */
  rows: WebGLTexture | null;
  rowCount: number;
  passes: Float32Array;
}
export type Letters = Print<Ink>;

export interface PrintLook {
  clock: number;
  color: Color;
  /** Rows cut the edges into steps. Only big letters stay legible that way. */
  big?: boolean;
  /** How bright it all is: less than 1 while an unfinished piece fades. */
  shine: number;
  /** It's on the page before the light comes, as plain text without rows. The light goes over that. */
  there?: boolean;
  /** 0 to 1: rows going dark, from the top. */
  out?: number;
  /** The gap between two rows: how dark it is, and where in a row it starts and ends, from its middle. */
  gap?: [number, number, number];
  /** 0 to 1: how much of the gap what's marked goes without. */
  whole?: number;
  again?: Again;
  /** Rows under the pointer give: where it is, how far they do and how far away that ends. */
  pluck?: [number, number, number, number];
  /** Water: how far its rows rise and fall in px, the time, and how much the pointer stirs it. */
  swell?: [number, number, number];
  /** 0 to 1: how hot all of it is at least. */
  heat?: number;
  /** 0 to 1: how much of a glow its hot rows have. */
  halo?: number;
  /** Draws only a part of it, somewhere else and at another size. */
  part?: { from: Box; to: Box };
  /** For each row from the top, how far right it has slid and how bright it is. Beyond 1 it's hot. */
  each?: Float32Array;
  /** The water's own surface: how high it stands in px, and 0 to 1 how lately the light was near. */
  water?: WebGLTexture;
}

/**
 * The light's second pass, a crossing for each line, which leaves what's marked lit and the rest darker.
 * Without lines it all settles that way as soon as it's laid.
 */
export interface Again {
  lines?: Crossing[];
  clock: number;
  /** How bright it leaves what isn't marked, and how white what is. */
  rest: number;
  tint: number;
}

export interface LilyLook {
  clock: number;
  color: Color;
  lift: number;
  spin: number;
  tilt: number;
  place: [number, number, number];
  imprint: number;
  shine: number;
  size: number;
  pointer: [number, number, number, number];
  sweep: [number, number];
  step: number;
}

export function createRenderer(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: 'high-performance',
    // Without a graphics card it would only crawl along. Then the page is its HTML.
    failIfMajorPerformanceCaveat: true,
  });
  if (!context) return null;
  const gl = context;

  function program(vertex: string, fragment: string, keep?: string) {
    const made = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) continue;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        console.error(gl.getShaderInfoLog(shader), source);
      gl.attachShader(made, shader);
    }
    if (keep) gl.transformFeedbackVaryings(made, [keep], gl.SEPARATE_ATTRIBS);
    gl.linkProgram(made);
    const places = new Map<string, WebGLUniformLocation | null>();
    return {
      use: () => gl.useProgram(made),
      at(name: string) {
        if (!places.has(name))
          places.set(name, gl.getUniformLocation(made, name));
        return places.get(name) ?? null;
      },
    };
  }

  const letters = program(LETTERS_VERTEX, LETTERS_FRAGMENT);
  const push = program(PUSH_VERTEX, NOTHING, 'vState');
  const lily = program(LILY_VERTEX, LILY_FRAGMENT);
  const stroke = program(STROKE_VERTEX, STROKE_FRAGMENT);
  const empty = gl.createVertexArray();

  let width = 1;
  let height = 1;
  let density = 1;
  let scroll = 0;
  let lightX = 0;
  let lightY = 0;
  let lightPower = 1;
  let ground: Color = [0, 0, 0];
  const hot: Color = [1, 0.985, 0.95];

  // Strokes: the trail, the thread to the team's name, the underline and the light itself.
  const STROKES = 1600;
  const strokes = new Float32Array(STROKES * 8);
  let strokeCount = 0;
  const strokeBuffer = gl.createBuffer();
  const strokeArray = gl.createVertexArray();
  gl.bindVertexArray(strokeArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, strokeBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, strokes.byteLength, gl.DYNAMIC_DRAW);
  for (const place of [0, 1]) {
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 4, gl.FLOAT, false, 32, place * 16);
    gl.vertexAttribDivisor(place, 1);
  }
  gl.bindVertexArray(null);

  // The lily: what never changes in one buffer each, and how far each particle is pushed in two that swap.
  let lilyCount = 0;
  let turn = 0;
  const placeBuffer = gl.createBuffer();
  const litBuffer = gl.createBuffer();
  const colorBuffer = gl.createBuffer();
  const states = [gl.createBuffer(), gl.createBuffer()];
  const arrays = [gl.createVertexArray(), gl.createVertexArray()];
  const feedback = gl.createTransformFeedback();
  arrays.forEach((array, i) => {
    gl.bindVertexArray(array);
    const attribute = (
      place: number,
      buffer: WebGLBuffer | null,
      size: number,
      type: number,
      normalized = false,
    ) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, size, type, normalized, 0, 0);
    };
    attribute(0, placeBuffer, 3, gl.FLOAT);
    attribute(1, litBuffer, 1, gl.FLOAT);
    attribute(2, colorBuffer, 3, gl.UNSIGNED_BYTE, true);
    attribute(3, states[i], 4, gl.FLOAT);
  });
  gl.bindVertexArray(null);

  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.enable(gl.BLEND);

  function view(at: (name: string) => WebGLUniformLocation | null) {
    gl.uniform3f(at('uView'), width, height, scroll);
    gl.uniform1f(at('uDensity'), density);
  }

  return {
    gl,
    /** For drawings with a shader of their own: makes one, and draws a rectangle with it. */
    program,
    quad(at: (name: string) => WebGLUniformLocation | null) {
      view(at);
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    /** Draws nothing outside a box on the page until it's given none. */
    keepTo(box?: Box) {
      if (!box) {
        gl.disable(gl.SCISSOR_TEST);
        return;
      }
      const [left, right, top, bottom] = [
        box.left,
        box.right,
        box.top - scroll,
        box.bottom - scroll,
      ].map((value) => Math.round(value * density));
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(
        left,
        canvas.height - bottom,
        Math.max(0, right - left),
        Math.max(0, bottom - top),
      );
    },
    /** The page's own color. */
    ground: () => ground,
    /** Where the light is, and how strong. */
    lightAt: (): [number, number, number] => [lightX, lightY, lightPower],
    hot,
    resize(w: number, h: number, d: number) {
      width = w;
      height = h;
      density = d;
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    },

    print<T extends Picture>(
      ink: T,
      plan: Plan,
      pitch: number,
      cut: { printed: Uint8Array; count: number } | null,
      old?: Print,
    ): Print<T> {
      const texture = old?.texture ?? gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RG8,
        ink.columns,
        ink.rows,
        0,
        gl.RG,
        gl.UNSIGNED_BYTE,
        ink.pixels,
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      let rows = old?.rows ?? null;
      if (cut) {
        rows ??= gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, rows);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R8,
          ink.columns,
          cut.count,
          0,
          gl.RED,
          gl.UNSIGNED_BYTE,
          cut.printed,
        );
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      return {
        ink,
        plan,
        pitch,
        texture,
        rows,
        rowCount: cut?.count ?? 1,
        passes: flat(plan.passes, 64),
      };
    },

    /** A field of numbers, two to a cell, for `water`. */
    field(
      columns: number,
      rows: number,
      data: Float32Array,
      old?: WebGLTexture,
    ) {
      const texture = old ?? gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RG16F,
        columns,
        rows,
        0,
        gl.RG,
        gl.FLOAT,
        data,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return texture;
    },

    lily(source: Lily, lit: Float32Array) {
      lilyCount = lit.length;
      const fill = (buffer: WebGLBuffer | null, data: BufferSource) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      };
      fill(placeBuffer, source.positions as BufferSource);
      fill(litBuffer, lit as BufferSource);
      fill(colorBuffer, source.colors as BufferSource);
      for (const state of states) {
        gl.bindBuffer(gl.ARRAY_BUFFER, state);
        gl.bufferData(gl.ARRAY_BUFFER, lilyCount * 16, gl.DYNAMIC_COPY);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    },

    begin(
      at: number,
      light: { x: number; y: number },
      power: number,
      back: Color,
    ) {
      scroll = at;
      lightX = light.x;
      lightY = light.y;
      lightPower = power;
      ground = back;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(...back, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendEquation(gl.MAX);
    },

    drawPrint(
      { ink, plan, pitch, texture, rows, rowCount, passes }: Print,
      look: PrintLook,
    ) {
      const place = look.part?.to ?? { top: ink.y, bottom: ink.y + ink.height };
      if (place.top - scroll > height || place.bottom < scroll) return;
      letters.use();
      const { at } = letters;
      view(at);
      gl.uniform1i(at('uWater'), 2);
      gl.uniform1f(at('uWet'), look.water ? 1 : 0);
      if (look.water) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, look.water);
      }
      gl.uniform1i(at('uEachCount'), look.each ? look.each.length / 2 : 0);
      if (look.each) gl.uniform4fv(at('uEach'), look.each);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, rows ?? texture);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(at('uRows'), 1);
      gl.uniform1f(at('uRowCount'), rowCount);
      gl.uniform4f(at('uBox'), ink.x, ink.y, ink.width, ink.height);
      gl.uniform1f(at('uFoot'), plan.foot);
      gl.uniform1f(at('uTop'), ink.top);
      gl.uniform1f(at('uPitch'), pitch);
      gl.uniform1f(at('uReach'), plan.reach);
      gl.uniform1i(at('uCount'), plan.passes.length);
      gl.uniform4fv(at('uPass'), passes);
      gl.uniform1f(at('uClock'), look.clock);
      gl.uniform1f(at('uCool'), look.big ? 0.34 : 0.26);
      gl.uniform1f(at('uCut'), look.big ? 1 : 0);
      gl.uniform3f(
        at('uGap'),
        ...(look.gap ?? [look.big ? 0.82 : 0.4, 0.42, 0.95]),
      );
      gl.uniform1f(at('uWhole'), look.whole ?? 0);
      gl.uniform3f(at('uSwell'), ...(look.swell ?? [0, 0, 0]));
      gl.uniform1f(at('uThere'), look.there ? 1 : 0);
      gl.uniform1f(at('uOut'), look.out ?? 0);
      gl.uniform1f(at('uShine'), look.shine);
      gl.uniform3f(at('uColor'), ...look.color);
      gl.uniform3f(at('uHot'), ...hot);
      gl.uniform3f(at('uLight'), lightX, lightY, lightPower);
      gl.uniform4f(at('uPluck'), ...(look.pluck ?? [0, 0, 0, 1]));
      gl.uniform1f(at('uHeat'), look.heat ?? 0);
      const again = look.again?.lines?.slice(0, 24) ?? [];
      gl.uniform1i(
        at('uAgainCount'),
        look.again && !look.again.lines ? -1 : again.length,
      );
      if (look.again) {
        gl.uniform4fv(
          at('uAgain'),
          flat(
            again.map(({ pass }) => pass),
            24,
          ),
        );
        const heights = new Float32Array(48);
        again.forEach(({ box }, i) => {
          heights.set([box.top, box.bottom], i * 2);
        });
        gl.uniform2fv(at('uAgainAt'), heights);
        gl.uniform1f(at('uAgainClock'), look.again.clock);
        gl.uniform1f(at('uRest'), look.again.rest);
        gl.uniform1f(at('uTint'), look.again.tint);
      }
      const { x, y, width: wide, height: tall } = ink;
      const { from, to } = look.part ?? {};
      gl.uniform1f(at('uHalo'), look.halo ?? 1);
      if (from && to) {
        gl.uniform4f(
          at('uPart'),
          from.left - x,
          from.top - y,
          from.right - from.left,
          from.bottom - from.top,
        );
        gl.uniform4f(
          at('uTo'),
          to.left,
          to.top,
          to.right - to.left,
          to.bottom - to.top,
        );
      } else {
        gl.uniform4f(at('uPart'), 0, 0, wide, tall);
        gl.uniform4f(at('uTo'), x, y, wide, tall);
      }
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },

    drawLily(look: LilyLook) {
      const [, y, radius] = look.place;
      if (
        !lilyCount ||
        y - radius * 1.3 - scroll > height ||
        y + radius * 1.3 < scroll
      )
        return;
      const posed = (
        at: (name: string) => WebGLUniformLocation | null,
        lift: number,
      ) => {
        gl.uniform3f(at('uPlace'), ...look.place);
        gl.uniform1f(at('uLift'), lift);
        gl.uniform1f(at('uSpin'), look.spin);
        gl.uniform1f(at('uTilt'), look.tilt);
      };
      if (look.step > 0) {
        push.use();
        posed(push.at, look.lift);
        gl.uniform4f(push.at('uPointer'), ...look.pointer);
        gl.uniform2f(push.at('uSweep'), ...look.sweep);
        gl.uniform1f(push.at('uStep'), look.step);
        gl.bindVertexArray(arrays[turn]);
        gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, feedback);
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, states[1 - turn]);
        gl.enable(gl.RASTERIZER_DISCARD);
        gl.beginTransformFeedback(gl.POINTS);
        gl.drawArrays(gl.POINTS, 0, lilyCount);
        gl.endTransformFeedback();
        gl.disable(gl.RASTERIZER_DISCARD);
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
        gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
        turn = 1 - turn;
      }
      lily.use();
      const { at } = lily;
      view(at);
      gl.uniform1f(at('uClock'), look.clock);
      gl.uniform1f(at('uSize'), look.size);
      gl.uniform3f(at('uColor'), ...look.color);
      gl.uniform3f(at('uHot'), ...hot);
      gl.uniform3f(at('uLight'), lightX, lightY, lightPower);
      gl.bindVertexArray(arrays[turn]);
      // What it leaves on the page when it lifts off.
      if (look.imprint > 0) {
        posed(at, 0);
        gl.uniform1f(at('uShine'), look.imprint * look.shine);
        gl.uniform1f(at('uPushed'), 0);
        gl.drawArrays(gl.POINTS, 0, lilyCount);
      }
      posed(at, look.lift);
      gl.uniform1f(at('uShine'), look.shine);
      gl.uniform1f(at('uPushed'), 1);
      gl.drawArrays(gl.POINTS, 0, lilyCount);
    },

    /** Adds a stroke from a to b: half widths and brightness at each end. */
    stroke(
      ax: number,
      ay: number,
      bx: number,
      by: number,
      wideA: number,
      wideB: number,
      powerA: number,
      powerB: number,
    ) {
      if (strokeCount === STROKES) return;
      strokes.set(
        [ax, ay, bx, by, wideA, wideB, powerA, powerB],
        strokeCount++ * 8,
      );
    },

    /**
     * Draws the strokes added since the last call, plainly or with the light's tight glow. The brightest
     * are white, or less so. `hides`: they take away what's behind them instead.
     */
    drawStrokes(color: Color, glow: number, white = 1, hides = false) {
      if (strokeCount === 0) return;
      stroke.use();
      view(stroke.at);
      gl.uniform1f(stroke.at('uGlow'), glow);
      gl.uniform1f(stroke.at('uWhite'), white);
      gl.uniform3f(stroke.at('uColor'), ...color);
      gl.blendEquation(
        hides ? gl.FUNC_REVERSE_SUBTRACT : glow > 0 ? gl.FUNC_ADD : gl.MAX,
      );
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(strokeArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, strokeBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, strokes, 0, strokeCount * 8);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, strokeCount);
      if (hides) {
        // What's left there is the page.
        gl.blendEquation(gl.MAX);
        gl.uniform1f(stroke.at('uWhite'), 0);
        gl.uniform3f(stroke.at('uColor'), ...ground);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, strokeCount);
      }
      strokeCount = 0;
    },
  };
}

export type Renderer = NonNullable<ReturnType<typeof createRenderer>>;

/** Crossings as the shaders take them. */
export function flat(passes: Pass[], room: number) {
  const out = new Float32Array(room * 4);
  passes.slice(0, room).forEach(({ at, lasts, from, to }, i) => {
    out.set([at, lasts, from, to], i * 4);
  });
  return out;
}
