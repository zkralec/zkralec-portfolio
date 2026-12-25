// Draws the ribbon with WebGL2. Every particle belongs to a thread, a repo's ring cut open, and every
// position is worked out in the vertex shader from three things: where the particle sits in the Eye,
// which stretch of its track the thread covers right now (src/lib/ribbon-motion.ts), and the route
// down the page (src/lib/ribbon-route.ts), which is a texture. A frame costs the main thread a few
// numbers per thread.
//
// With the page at the top every particle lands on the same pixel as in the poster, turned as far as
// its ring has.
import type { Arrivals, LoadIn } from '../../lib/hero-motion';
import type { Route } from '../../lib/ribbon-route';
import type { ParticleSet, RibbonField } from './messages';

/** How far around the pointer particles give way, in CSS pixels. */
const REACH = 110;
/** How far they move at most: as on the home page in the Eye, less on the ribbon beside text. */
const PUSH = { eye: 0.3, ribbon: 0.09 };

const vertex = (threads: number) => `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout(location = 0) in vec2 rest;    // radius, angle
layout(location = 1) in float thread; // which one
layout(location = 2) in float size;   // disc radii
layout(location = 3) in vec4 color;
layout(location = 4) in vec2 from;    // radius, angle relative to rest
layout(location = 5) in float start;  // seconds
layout(location = 6) in float travel; // seconds
layout(location = 7) in vec2 spread;  // stars: where in the slot, relative to rest (see ribbon-route.ts)

uniform int part; // 0 lines, 1 halos, 2 glows, 3 stars
uniform float time, alive, clock, slowing;

uniform vec4 pose[${threads}]; // tail and head along the track (CSS pixels), turns so far, light
uniform vec4 wind[${threads}]; // share out of the Eye, share in the closing Eye, lean, evenness
uniform vec4 ring[${threads}]; // middle radius (disc radii), 1 while closed, unused, width (disc radii)
uniform vec4 loop[${threads}]; // where on the route it hangs, radius, distance of its center, band
uniform vec4 look[${threads}]; // there: a line's diameter and strength, a star's scale

uniform sampler2D route; // row 0: place, and the way to the left edge; row 1: ease, closing
uniform float gap, last; // CSS pixels between samples, index of the last one

uniform vec2 band;       // the disc's hole and rim, disc radii
uniform vec3 eye;        // center (CSS pixels on the page) and radius
uniform vec4 closing;    // the same for the closing Eye, and its hole in disc radii
uniform float closingLight;
uniform float scroll, ratio, thin;
uniform vec2 viewport;   // CSS pixels
uniform vec3 pointer;    // on the page, and how strongly it pushes
uniform float leastSize, halo, leastHalo;

out vec3 tint;
out float strength, core, edge, extent, fresh, shimmer, loose, boost;

const float TAU = 6.28318530718;
/** How long the ends of an open thread are, in CSS pixels: there it thins out to nothing. */
const float TAPER = 280.0;

/** How far along a thread's free part the particle at a share of it is: spacing() in ribbon-motion.ts. */
float spaced(float y, float lean, float even) {
  float z = lean < 0.0 ? 1.0 - y : y;
  float near = z * (abs(lean) + (1.0 - abs(lean)) * z);
  return mix(lean < 0.0 ? 1.0 - near : near, y, even);
}

void main() {
  // Out of sight unless the rest says otherwise.
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  float age = time - start;
  if (age < 0.0) return;

  int own = int(thread);
  vec4 stretch = pose[own];
  vec4 reel = wind[own];
  vec4 form = ring[own];
  vec4 coil = loop[own];

  float t = clamp(age / travel, 0.0, 1.0);
  float eased = 1.0 - pow(1.0 - t, slowing);
  float r = mix(from.x, rest.x, eased);

  // A thread starts just past the right side of its ring and goes once around, back to there. What
  // has been paid out is its last part, and what has reached the closing Eye the last part of that.
  float share = fract((rest.y + from.y * (1.0 - eased)) / TAU - 0.25 + stretch.z);
  float still = 1.0 - reel.x;
  float arrived = 1.0 - reel.y;
  bool onEye = share < still;
  bool onClosing = !onEye && share >= arrived;
  float along = mix(stretch.x, stretch.y,
    spaced(clamp((share - still) / max(1e-6, arrived - still), 0.0, 1.0), reel.z, reel.w));

  // An open thread thins out toward both of its ends: how far is this from the nearest one?
  float place = (form.x - band.x) / (band.y - band.x);
  float around_ = TAU * mix(closing.w, 1.0, place) * closing.z;
  float behind = reel.x < 1.0 ? share * TAU * form.x * eye.z : reel.y >= 1.0 ? 1e6 : along - stretch.x;
  if (onClosing && reel.y < 1.0) behind = 1e6;
  float before = onEye ? (still - share) * TAU * form.x * eye.z + stretch.y
    : reel.y > 0.0 ? (1.0 - share) * around_ : stretch.y - along;
  float taper = min(TAPER, 0.6 * (stretch.y - stretch.x)) + 1e-3;
  float ends = smoothstep(0.0, taper, behind) * smoothstep(0.0, taper, before);
  ends = mix(ends, 1.0, form.y);
  r = mix(form.x, r, mix(0.25, 1.0, ends));

  // The track is the route with the thread's loop let into it.
  float around = TAU * coil.y;
  float wound = clamp(along - coil.x, 0.0, around);
  float s = along - wound;

  // Across the ribbon the threads keep the order of their rings, the outermost on the left.
  float across = (r - band.x) / (band.y - band.x) * 2.0 - 1.0;

  float k = clamp(s / gap, 0.0, last - 0.001);
  int i = int(k);
  vec4 here = mix(texelFetch(route, ivec2(i, 0), 0), texelFetch(route, ivec2(i + 1, 0), 0), k - float(i));
  vec2 kind = mix(texelFetch(route, ivec2(i, 1), 0).xy, texelFetch(route, ivec2(i + 1, 1), 0).xy, k - float(i));
  float ease = onEye || onClosing ? 0.0 : kind.x;
  float home = onClosing ? 1.0 : onEye ? 0.0 : kind.y;

  vec2 at;
  float peel = 0.0;
  float gathered = 0.0;
  if (onEye) {
    float angle = (still - share) * TAU;
    at = eye.xy + r * eye.z * vec2(cos(angle), -sin(angle));
  } else if (onClosing) {
    float angle = (share - arrived) * TAU;
    at = closing.xy + mix(closing.w, 1.0, 0.5 + 0.5 * across) * closing.z * vec2(cos(angle), sin(angle));
  } else {
    // Each thread drifts a little to either side of its place, but not on its way in or out.
    float sway = 0.6 * sin(s * 0.0113 + thread * 2.4) + 0.4 * sin(s * 0.0271 + thread * 4.1);
    float half_ = length(here.zw);
    vec2 right = -here.zw / half_;
    float left = half_ * (mix(1.0, 0.84, ease) * across + 0.16 * ease * sway);

    // Near its loop a thread leaves the ribbon, and there it is drawn to fill the slot: most lines
    // close to the middle of its band and a few strays, and the stars side by side.
    peel = coil.y > 0.0 ? 1.0 - smoothstep(0.0, 1.0, abs(s - coil.x) / (1.5 * coil.y)) : 0.0;
    float lane = clamp((r - form.x) / form.w * 2.0, -1.0, 1.0);
    gathered = part > 0 ? spread.y : lane * (0.42 + 0.58 * lane * lane);
    left = mix(left, coil.y - coil.z + 0.5 * coil.w * gathered, peel);
    float angle = around > 0.0 ? (wound + peel * (part > 0 ? spread.x : 0.0)) / coil.y : 0.0;
    vec2 spoke = right * cos(angle) + vec2(-right.y, right.x) * sin(angle);
    at = here.xy + right * coil.z - spoke * (coil.z + left);
  }
  loose = onEye ? 0.0 : 1.0;

  vec2 pixel = at - vec2(0.0, scroll);
  if (pointer.z > 0.0) {
    vec2 off = pixel - pointer.xy;
    float d = max(length(off), 1e-3);
    float most = mix(${PUSH.eye.toFixed(3)}, ${PUSH.ribbon.toFixed(3)}, max(ease, home));
    pixel += off / d * pointer.z * most * ${REACH.toFixed(1)} * exp(-d * d / ${(REACH * REACH).toFixed(1)});
  }
  if (pixel.x < -24.0 || pixel.x > viewport.x + 24.0 || pixel.y < -24.0 || pixel.y > viewport.y + 24.0) return;
  gl_Position = vec4(pixel / viewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);

  // Brighter and dimmer in place: half with the whole commit, half by itself.
  float grain = fract(sin(dot(rest, vec2(127.1, 311.7))) * 43758.5);
  shimmer = alive * 0.5 * (
    sin(TAU * color.a + clock * (0.6 + 0.4 * fract(color.a * 7.3))) +
    sin(TAU * grain + clock * (0.8 + 0.8 * fract(grain * 13.7))));

  tint = color.rgb;
  fresh = exp(-4.5 * age);
  // A star on a long run stays bright until it slows down.
  if (part > 0) fresh = max(fresh, min(0.6, -0.6 * from.y) * (1.0 - t));
  strength = smoothstep(0.0, 0.12, age) * ends;

  // On the ribbon lines lie closer together than in the Eye, so each is fainter. A soft light runs
  // along it, which is what makes it look like it has a front.
  float sheen = 0.5 + 0.5 * cos(2.6 * (across - 0.7 * sin(s * 0.0047 + 1.0)));
  float ribbon = mix(thin * (0.5 + 1.1 * sheen * sheen), 1.0, peel);
  boost = mix(mix(1.0, ribbon, ease), closingLight, home * (1.0 - ease)) * (1.0 + stretch.w);

  float scale = mix(eye.z, closing.z, home) * ratio;
  float drawn = max(leastSize * ratio, size * scale);
  if (part == 0) {
    float filling = look[own].x * ratio * (0.7 + 0.75 * grain) * (1.1 - 0.45 * abs(gathered));
    core = 0.5 * mix(drawn, filling, peel);
    boost *= mix(1.0, look[own].y, peel);
  } else core = 0.5 * drawn * mix(1.0, look[own].z, peel);
  edge = max(halo * scale, leastHalo * ratio) * mix(1.0, part > 0 ? look[own].z : 1.0, peel);
  if (part > 0) core *= 1.0 + 0.7 * fresh;
  if (part == 2) edge *= 1.0 + 3.0 * fresh + 1.5 * stretch.w;
  extent = 2.0 * (part == 1 || part == 2 ? core + edge : core + 0.5) + 1.0;
  gl_PointSize = extent;
}`;

const fragment = `#version 300 es
precision highp float;
precision highp int;

uniform int part;
uniform vec3 canvas;
uniform float lineAlpha, glow;
uniform float below; // canvas pixels from the bottom, where the Eye's picture ends

in vec3 tint;
in float strength, core, edge, extent, fresh, shimmer, loose, boost;
out vec4 result;

void main() {
  float d = length(gl_PointCoord - 0.5) * extent;
  float disc = clamp(core + 0.5 - d, 0.0, 1.0);
  float a = part == 0 ? disc * min(1.0, lineAlpha * boost * (1.0 + 2.0 * fresh + 0.3 * shimmer))
    : part == 1 ? clamp((core + edge - d) / (0.5 * edge), 0.0, 1.0)
    : part == 2 ? glow * (1.0 + 0.8 * shimmer) * pow(clamp(1.0 - (d - core) / edge, 0.0, 1.0), 2.0)
    : disc * (1.0 + 0.3 * min(0.0, shimmer));
  a *= strength;
  // Under the hero's picture only what has left the Eye may show.
  if (gl_FragCoord.y < below) a *= loose;
  if (a <= 0.0) discard;
  result = vec4((part == 1 ? canvas : tint) * a, a);
}`;

export interface Moment {
  /** Seconds since the load-in began. */
  time: number;
  /** Seconds the particles have been shimmering, and how strongly, 0 to 1. */
  clock: number;
  alive: number;
  /** Where on the page the canvas's top edge is, in CSS pixels. */
  top: number;
  /** Per thread: tail, head, turns, light. */
  pose: Float32Array;
  /** Per thread: share out of the Eye, share in the closing Eye, lean, evenness. */
  wind: Float32Array;
  /** Per thread: 1 while it is a closed ring. */
  closed: Float32Array;
  /** The pointer on the canvas, in CSS pixels, and how strongly it pushes, 0 to 1. */
  pointer: [number, number, number];
}

/** What the drawing is fitted to, in CSS pixels. */
export interface Frame {
  width: number;
  height: number;
  eye: { x: number; y: number; radius: number; bottom: number };
  closing: { x: number; y: number; radius: number; hole: number };
}

export interface Field {
  setLoadIn(load: LoadIn): void;
  setRoute(route: Route, frame: Frame): void;
  /** Canvas pixels per CSS pixel, and the share of all lines to draw. */
  fit(frame: Frame, ratio: number, detail: number): void;
  draw(moment: Moment): void;
  dispose(): void;
}

function compile(gl: WebGL2RenderingContext, threads: number) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex(threads)],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const [log] = (gl.getAttachedShaders(program) ?? [])
      .map((shader) => gl.getShaderInfoLog(shader))
      .filter(Boolean);
    throw new Error(`Shader: ${log ?? gl.getProgramInfoLog(program)}`);
  }
  return program;
}

/** Throws if the browser won't give the canvas a WebGL2 context. */
export function createField(
  canvas: HTMLCanvasElement,
  data: RibbonField,
): Field {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
  if (!gl) throw new Error('No WebGL2');
  const { threads, paint, band } = data;
  const program = compile(gl, threads.length);
  gl.useProgram(program);
  const places = new Map<string, WebGLUniformLocation | null>();
  const uniform = (name: string) => {
    if (!places.has(name))
      places.set(name, gl.getUniformLocation(program, name));
    return places.get(name)!;
  };
  const buffers: WebGLBuffer[] = [];

  const attribute = (
    location: number,
    size: number,
    values?: Float32Array | Uint8Array,
    normalized = false,
  ) => {
    const buffer = gl.createBuffer();
    buffers.push(buffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (values) gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(location);
    const type = values instanceof Uint8Array ? gl.UNSIGNED_BYTE : gl.FLOAT;
    gl.vertexAttribPointer(location, size, type, normalized, 0, 0);
    return buffer;
  };
  const upload = (set: ParticleSet) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    attribute(0, 2, set.rest);
    attribute(1, 1, set.thread);
    attribute(2, 1, set.sizes);
    attribute(3, 4, set.colors, true);
    return {
      array,
      count: set.count,
      from: attribute(4, 2),
      start: attribute(5, 1),
      travel: attribute(6, 1),
      slowing: 1,
    };
  };
  const lines = upload(data.lines);
  const stars = upload(data.stars);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const [name, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
    [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ])
    gl.texParameteri(gl.TEXTURE_2D, name, value);

  gl.uniform2f(uniform('band'), ...band);
  const canvasColor = parseInt(paint.canvas.trim().slice(1), 16);
  gl.uniform3f(
    uniform('canvas'),
    (canvasColor >> 16) / 255,
    ((canvasColor >> 8) & 255) / 255,
    (canvasColor & 255) / 255,
  );
  gl.uniform1f(uniform('glow'), paint.glow);
  gl.uniform1f(uniform('halo'), paint.halo);
  gl.uniform1f(uniform('leastHalo'), paint.haloFloor);
  // Colors are premultiplied, which is also what the page expects of a canvas.
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  /** Per thread: middle radius, closed, nothing, width. */
  const rings = new Float32Array(threads.length * 4);
  threads.forEach(({ middle, width }, i) =>
    rings.set([middle, 1, 0, width], i * 4),
  );
  gl.bindVertexArray(stars.array);
  const spread = attribute(7, 2);
  let loaded = false;
  let routed = false;
  let scale = 1;
  let place: Frame | undefined;
  let share = 1;

  return {
    setLoadIn(load) {
      const fill = (
        set: typeof lines,
        { from, start, travel, slowing }: Arrivals,
      ) => {
        set.slowing = slowing;
        for (const [buffer, values] of [
          [set.from, from],
          [set.start, start],
          [
            set.travel,
            typeof travel === 'number'
              ? new Float32Array(set.count).fill(travel)
              : travel,
          ],
        ] as const) {
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.bufferData(gl.ARRAY_BUFFER, values, gl.DYNAMIC_DRAW);
        }
      };
      fill(lines, load.lines);
      fill(stars, load.stars);
      loaded = true;
    },

    setRoute(route, frame) {
      const { count, points, sides, half, ease, step } = route;
      const texels = new Float32Array(count * 8);
      for (let i = 0; i < count; i++) {
        texels.set(points.subarray(i * 2, i * 2 + 2), i * 4);
        texels.set(sides.subarray(i * 2, i * 2 + 2), i * 4 + 2);
        texels.set([ease[i], i > count / 2 ? 1 - ease[i] : 0], (count + i) * 4);
      }
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        count,
        2,
        0,
        gl.RGBA,
        gl.FLOAT,
        texels,
      );
      gl.uniform1f(uniform('gap'), step);
      gl.uniform1f(uniform('last'), count - 1);

      // No loop is a loop of no size.
      const loops = new Float32Array(threads.length * 4);
      const looks = new Float32Array(threads.length * 4).fill(1);
      const spreads = new Float32Array(stars.count * 2);
      threads.forEach((_, i) => {
        loops[i * 4] = 1e7;
      });
      for (const loop of route.loops) {
        const { at, radius, distance, band, line, bright, star } = loop;
        loops.set([at, radius, distance, band], loop.ring * 4);
        looks.set([line, bright, star], loop.ring * 4);
        // Its stars, in the order of its commits.
        let k = 0;
        for (let i = 0; i < stars.count; i++)
          if (data.stars.thread[i] === loop.ring) {
            spreads[i * 2] = loop.spread[k++];
            spreads[i * 2 + 1] = loop.spread[k++];
          }
      }
      gl.uniform4fv(uniform('loop'), loops);
      gl.uniform4fv(uniform('look'), looks);
      gl.bindBuffer(gl.ARRAY_BUFFER, spread);
      gl.bufferData(gl.ARRAY_BUFFER, spreads, gl.STATIC_DRAW);

      // How much closer together the lines lie on the ribbon than in the Eye.
      const usual = [...half].sort((a, b) => a - b)[count >> 1];
      const length = 2 * Math.PI * 0.75 * frame.eye.radius;
      const cover = (lines.count * 0.785) / (length * 2 * usual);
      gl.uniform1f(
        uniform('thin'),
        Math.min(1, 0.62 / (cover * paint.lineAlpha) / 2),
      );
      // In the closing Eye lines draw no smaller than their floor, so they cover more of it.
      const { x, y, radius, hole } = frame.closing;
      gl.uniform4f(uniform('closing'), x, y, radius, hole);
      const [inEye, inClosing] = [frame.eye.radius, radius].map(
        (r) => (Math.max(paint.lineFloor, data.line * r) / r) ** 2,
      );
      const areas = (1 - hole ** 2) / (band[1] ** 2 - band[0] ** 2);
      gl.uniform1f(
        uniform('closingLight'),
        Math.min(1.4, (1.3 * areas * inEye) / inClosing),
      );
      routed = true;
    },

    fit(frame, ratio, detail) {
      place = frame;
      scale = ratio;
      share = detail;
      canvas.width = Math.round(frame.width * ratio);
      canvas.height = Math.round(frame.height * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uniform('viewport'), frame.width, frame.height);
      gl.uniform1f(uniform('ratio'), ratio);
      gl.uniform3f(uniform('eye'), frame.eye.x, frame.eye.y, frame.eye.radius);
      // Fewer lines, each a little stronger.
      gl.uniform1f(uniform('lineAlpha'), paint.lineAlpha / detail ** 0.7);
    },

    draw({ time, clock, alive, top, pose, wind, closed, pointer }) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!loaded || !routed || !place) return;
      gl.uniform1f(uniform('time'), time);
      gl.uniform1f(uniform('clock'), clock);
      gl.uniform1f(uniform('alive'), alive);
      gl.uniform1f(uniform('scroll'), top);
      gl.uniform1f(
        uniform('below'),
        canvas.height - (place.eye.bottom - top) * scale,
      );
      closed.forEach((value, i) => (rings[i * 4 + 1] = value));
      gl.uniform4fv(uniform('pose'), pose);
      gl.uniform4fv(uniform('wind'), wind);
      gl.uniform4fv(uniform('ring'), rings);
      gl.uniform3f(uniform('pointer'), ...pointer);

      gl.bindVertexArray(lines.array);
      gl.uniform1i(uniform('part'), 0);
      gl.uniform1f(uniform('slowing'), lines.slowing);
      gl.uniform1f(uniform('leastSize'), paint.lineFloor);
      gl.drawArrays(gl.POINTS, 0, Math.ceil(lines.count * share));

      // All halos before any glow or star, so none covers a neighbor.
      gl.bindVertexArray(stars.array);
      gl.uniform1f(uniform('slowing'), stars.slowing);
      gl.uniform1f(uniform('leastSize'), paint.starFloor);
      for (const each of [1, 2, 3]) {
        gl.uniform1i(uniform('part'), each);
        gl.drawArrays(gl.POINTS, 0, stars.count);
      }
    },

    dispose() {
      for (const buffer of buffers) gl.deleteBuffer(buffer);
      gl.deleteTexture(texture);
      gl.deleteVertexArray(lines.array);
      gl.deleteVertexArray(stars.array);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
