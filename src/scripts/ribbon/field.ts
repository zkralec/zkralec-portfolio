// Draws the ribbon with WebGL2. Every particle belongs to a thread, a repo's ring cut open, and every
// position is worked out in the vertex shader from three things: where the particle sits in the Eye,
// which stretch of its track the thread covers right now (src/lib/ribbon-motion.ts), and the route
// down the page (src/lib/ribbon-route.ts), which is a texture. A frame costs the main thread a few
// numbers per thread.
//
// With the page at the top every particle lands on the same pixel as in the poster, turned as far as
// its ring has.
import type { Arrivals, LoadIn } from '../../lib/hero-motion';
import type { River } from '../../lib/ribbon-river';
import type { Loop, Route } from '../../lib/ribbon-route';
import type { LilySet, ParticleSet, RibbonField } from './messages';

/** How far around the pointer particles give way, in CSS pixels. */
const REACH = 110;
/** How far the lily leans back, in radians. */
const LEANS = 0.5;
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
layout(location = 7) in vec3 spread;  // stars: where in the slot, relative to rest (see ribbon-route.ts),
                                      // and how much farther along if they were all evenly apart
layout(location = 8) in vec3 petal;   // lily: x, y up and z toward the viewer, in flower radii
layout(location = 9) in vec3 pigment; // and its color there

uniform int part; // 0 lines, 1 halos, 2 glows, 3 stars, 4 what the braid's strands cover
uniform float time, alive, clock, slowing;

uniform vec4 pose[${threads}]; // tail and head along the track (CSS pixels), turns so far, light
uniform vec4 wind[${threads}]; // share out of the Eye, share in the closing Eye, lean, evenness
uniform vec4 ring[${threads}]; // middle radius (disc radii), 1 while closed, unused, width (disc radii)
uniform vec4 loop[${threads}]; // where on the route it hangs, radius, distance of its center, band
uniform vec4 look[${threads}]; // there: a line's diameter and strength, a star's scale

uniform sampler2D route; // row 0: place, and the way to the left edge; row 1: ease, closing, room to
                         // the left and to the right; row 2: close, free
uniform float gap, last; // CSS pixels between samples, index of the last one
uniform sampler2D streams; // the river: per thread a row of places, and the way to its left edge
uniform float river;       // 1 while every thread runs there instead

uniform vec2 band;       // the disc's hole and rim, disc radii
uniform vec3 eye;        // center (CSS pixels on the page) and radius
uniform vec4 closing;    // the same for the closing Eye, and its hole in disc radii
uniform float closingLight;
uniform float scroll, ratio, thin;
uniform vec2 viewport;   // CSS pixels
uniform vec3 pointer;    // on the page, and how strongly it pushes
uniform float leastSize, halo, leastHalo, lineStrength;

uniform vec4 style;      // how much of each: braid, current, burst, close pass
uniform vec2 weave;      // half the ribbon's usual width, and the length of one plait
uniform vec3 current;    // how far the light has run, the way between two pulses, how fast it goes
uniform vec2 streamed[${threads}]; // in the river: a line's least diameter (CSS pixels), its strength
uniform vec4 lily;       // how far it has bloomed, its thread, how far it leans, 1 to draw only it

out vec3 tint;
out float strength, core, edge, extent, fresh, shimmer, loose, boost, soft;

const float TAU = 6.28318530718;
/** How long the ends of an open thread are, in CSS pixels: there it thins out to nothing. */
const float TAPER = 280.0;

/** How far along a thread's free part the particle at a share of it is: spacing() in ribbon-motion.ts. */
float spaced(float y, float lean, float even) {
  float z = lean < 0.0 ? 1.0 - y : y;
  float near = z * (abs(lean) + (1.0 - abs(lean)) * z);
  return mix(lean < 0.0 ? 1.0 - near : near, y, even);
}
float hash(float n) { return fract(sin(n * 78.233 + 1.7) * 43758.5453); }

void main() {
  // Out of sight unless the rest says otherwise.
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  float age = time - start;
  if (age < 0.0) return;

  int own = int(thread);
  bool blooming = part == 0 && own == int(lily.y);
  if (blooming != (lily.w > 0.5) && part == 0) return;
  vec4 stretch = pose[own];
  vec4 reel = wind[own];
  vec4 form = ring[own];
  vec4 coil = loop[own];
  vec2 stream = streamed[own];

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
  vec4 kind = mix(texelFetch(route, ivec2(i, 1), 0), texelFetch(route, ivec2(i + 1, 1), 0), k - float(i));
  vec2 open = mix(texelFetch(route, ivec2(i, 2), 0), texelFetch(route, ivec2(i + 1, 2), 0), k - float(i)).xy;
  if (river > 0.5) {
    here = mix(texelFetch(streams, ivec2(i, own), 0), texelFetch(streams, ivec2(i + 1, own), 0), k - float(i));
    kind.zw = open = vec2(0.0);
  }
  float ease = onEye || onClosing ? 0.0 : kind.x;
  float home = onClosing ? 1.0 : onEye ? 0.0 : kind.y;

  vec2 at;
  float peel = 0.0;
  float gathered = 0.0;
  float z = 0.0;      // in the braid: 1 on top, -1 underneath
  float braided = 0.0;
  float nearer = 0.0; // how many times its size it is, less one
  float opened = 0.0; // how much wider than usual
  float bloom = 0.0;
  float deep = 0.0;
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
    float room = across > 0.0 ? kind.z : kind.w;
    float lane = clamp((r - form.x) / form.w * 2.0, -1.0, 1.0);
    if (river > 0.5) left = half_ * mix(lane, lane * (0.35 + 0.65 * lane * lane) + 0.2 * sway, ease);
    // Down the screen, 0 to 1. It only ever moves threads sideways.
    float down = (here.y - scroll) / viewport.y;

    // Burst: across all the room there is, once it comes up the screen.
    float burst = style.z * open.y * mix(0.3, 1.0, smoothstep(0.98, 0.6, down));
    float fanned = room * (0.94 * across + 0.05 * sway);
    left = mix(left, fanned, burst);
    opened = burst * max(0.0, room / half_ - 1.0);

    // Braid: three strands that chase each other along a flat eight, each a rope of its own threads.
    braided = style.x * open.y * (1.0 - smoothstep(0.1, 0.9, opened));
    if (braided > 0.0) {
      float turn = s / weave.y;
      float strand = TAU * (turn + float(own % 3) / 3.0);
      float twist = TAU * (1.5 * turn + hash(thread)) + 0.5 * lane;
      float rope = 0.31 * (0.4 + 0.6 * sqrt(hash(thread + 40.0)));
      float woven = half_ * (0.66 * sin(strand) + rope * cos(twist) + 0.03 * lane);
      left = mix(left, woven, braided);
      z = braided * (0.8 * sin(2.0 * strand) + rope * sin(twist));
    }

    // Close pass: this stretch leaves the page toward the viewer, one edge ahead of the other.
    float close_ = style.w * open.y * open.x * smoothstep(1.02, 0.62, down) * smoothstep(-0.1, 0.3, down);
    if (style.w > 0.0) {
      float middle = 1.0 / (1.0 - 0.7 * close_);
      nearer = 1.0 / (1.0 - 0.7 * close_ * (0.82 + 0.3 * across * sin(s * 0.004 + 1.0))) - 1.0;
      left = mix(left, across * min(max(room - 2.2 * nearer, half_ * 0.6), half_ * middle * 1.15), style.w * smoothstep(0.0, 0.15, close_));
    }

    // Near its loop a thread leaves the ribbon, and there it is drawn to fill the slot: most lines
    // close to the middle of its band and a few strays, and the stars side by side.
    peel = coil.y > 0.0 ? 1.0 - smoothstep(0.0, 1.0, abs(s - coil.x) / (1.5 * coil.y)) : 0.0;
    gathered = part > 0 && part < 4 ? spread.y : lane * (0.42 + 0.58 * lane * lane);
    left = mix(left, coil.y - coil.z + 0.5 * coil.w * gathered, peel);
    z *= 1.0 - peel;
    braided *= 1.0 - peel;
    nearer *= 1.0 - peel;
    opened *= 1.0 - peel;
    float angle = around > 0.0 ? (wound + peel * (part > 0 ? spread.x : 0.0)) / coil.y : 0.0;
    vec2 across_ = vec2(-right.y, right.x);
    vec2 spoke = right * cos(angle) + across_ * sin(angle);
    at = here.xy + right * coil.z - spoke * (coil.z + left);

    // Artata's thread blooms: its ring gathers into a bud, and the bud opens. The flower keeps
    // turning the way the ring did.
    if (own == int(lily.y) && lily.x > 0.0) {
      float reach = coil.y + 0.5 * coil.w;
      vec2 center = here.xy + right * coil.z;
      if (part == 0) {
        // The heart fills first and the tips of the petals last, each line a little early or late.
        float turnup = 0.55 * length(petal.xy) + 0.45 * hash(dot(rest, vec2(91.7, 13.3)));
        bloom = peel * smoothstep(0.0, 1.0, lily.x * 1.8 - 0.8 * turnup);
        float opening = smoothstep(0.2, 1.0, lily.x);
        float turn = TAU * stretch.z;
        vec2 flat_ = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * petal.xy;
        float long_ = length(petal.xy);
        flat_ *= mix(0.3, 1.0, opening);
        float high = mix(0.75 * long_ - 0.2, petal.z, opening);
        float up = flat_.y * cos(lily.z) + high * sin(lily.z);
        deep = high * cos(lily.z) - flat_.y * sin(lily.z);
        vec2 flower = center + (across_ * -flat_.x - right * up) * reach * 1.02 * (1.0 + 0.16 * deep);
        at = mix(at, flower, bloom);
      } else {
        // Its commits draw apart into an even circle around it.
        float opening = peel * smoothstep(0.0, 0.8, lily.x);
        float even = angle + opening * spread.z / coil.y;
        at = mix(at, center - (right * cos(even) + across_ * sin(even)) * reach, opening);
      }
    }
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
  gl_Position = vec4(pixel / viewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), -0.5 * z, 1.0);
  if (part == 4) {
    // Only writes how deep it is: strands farther down disappear behind it.
    if (braided < 0.5 || ends < 0.5) gl_Position.x = 2.0;
    gl_Position.z += 0.11;
    core = weave.x * 0.11 * ratio;
    extent = gl_PointSize = 2.0 * core + 1.0;
    return;
  }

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
  float ribbon = mix(river > 0.5 ? stream.y : thin * (0.5 + 1.1 * sheen * sheen), 1.0, peel);
  boost = mix(mix(1.0, ribbon, ease), closingLight, home * (1.0 - ease)) * (1.0 + stretch.w);
  // Spread out there are fewer lines to a place, on top of the braid they catch more light.
  boost *= 1.0 + min(2.4, 0.75 * opened);
  boost *= mix(1.0, 1.35 + 0.85 * z, braided);

  float scale = mix(eye.z, closing.z, home) * ratio;
  float drawn = max(leastSize * ratio, size * scale);
  if (part == 0) {
    float filling = look[own].x * ratio * (0.7 + 0.75 * grain) * (1.1 - 0.45 * abs(gathered));
    if (river > 0.5) drawn = mix(drawn, max(drawn, stream.x * ratio), ease);
    core = 0.5 * mix(drawn, filling, peel);
    boost *= mix(1.0, look[own].y, peel);
  } else core = 0.5 * drawn * mix(1.0, look[own].z, peel);
  edge = max(halo * scale, leastHalo * ratio) * mix(1.0, part > 0 ? look[own].z : 1.0, peel);
  if (part > 0) core *= 1.0 + 0.7 * fresh;
  if (part == 2) edge *= 1.0 + 3.0 * fresh + 0.4 * stretch.w;
  core *= 1.0 + 0.24 * z;
  if (bloom > 0.0) {
    tint = mix(tint, pigment, bloom);
    core = mix(core, ratio * (0.62 + 0.16 * deep), bloom);
    boost = mix(boost, 3.2 + 1.2 * deep, bloom);
  }

  float flare = 0.0;
  // Current: light runs down every thread, bright in front with a tail behind it.
  if (style.y > 0.0) {
    float way = onEye ? -before + stretch.y : onClosing ? last * gap + (share - arrived) * around_ : along;
    float x = (current.x - way) / current.y + 7.0 * hash(thread + 11.0);
    float which = mod(floor(x), 64.0);
    float behind_ = fract(x) * current.y;
    float tail = current.y * mix(0.13, 0.34, current.z) * (0.6 + 0.8 * hash(which + thread * 3.1));
    float amount = style.y * alive * mix(1.0, 0.6, onEye ? 1.0 : 0.0) * step(0.26, hash(which * 1.7 + thread));
    float pulse = amount * exp(-behind_ / tail) * smoothstep(0.0, 7.0, behind_);
    boost *= mix(1.0, 0.62, style.y * alive) + 8.0 * pulse;
    tint = mix(tint, vec3(1.0, 0.96, 0.9), 0.7 * pulse);
    core *= 1.0 + 0.9 * pulse;
    if (part == 2) edge *= 1.0 + 2.2 * pulse;
    shimmer += 1.5 * pulse;
    // A few of the lines at the very front give off a glow.
    float front = amount * exp(-behind_ / (18.0 + 60.0 * current.z)) * smoothstep(0.0, 3.0, behind_);
    if (part == 0 && front > 0.12 && fract(grain * 91.7) < 0.05) flare = front;
  }

  // Close to the viewer everything is large and out of focus. A few particles stand for many there:
  // as faint as all of them would be, none would show.
  soft = 0.0;
  if (nearer > 0.01) {
    float sharp = core;
    soft = min(26.0, 5.2 * nearer * weave.x / 42.0) * ratio * (0.75 + 0.5 * grain);
    core = core * (1.0 + nearer) + 0.7 * soft;
    float spread_ = (sharp * sharp) / ((core + 0.4 * soft) * (core + 0.4 * soft));
    if (part == 0) {
      float kept = min(1.0, 5.0 * spread_);
      float lot = fract(grain * 57.31);
      if (lot > kept) { gl_Position.x = 2.0; return; }
      boost *= min(1.0, 5.0 * spread_ / kept) * mix(1.0, 0.62, smoothstep(0.0, 0.5, nearer)) * smoothstep(kept, 0.8 * kept, lot);
    } else {
      strength *= mix(1.0, 0.5, smoothstep(0.0, 1.0, nearer));
      if (part == 1) strength *= 1.0 - smoothstep(0.0, 0.4, nearer);
      edge *= 1.0 + 0.6 * nearer;
    }
  }
  if (flare > 0.0 && nearer < 0.3) {
    soft = weave.x * 0.17 * ratio * (0.6 + 0.8 * flare);
    core = 0.55 * soft;
    boost = 0.34 * flare / lineStrength;
  }
  extent = 2.0 * (part == 1 || part == 2 ? core + edge : core + soft + 0.5) + 1.0;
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
in float strength, core, edge, extent, fresh, shimmer, loose, boost, soft;
out vec4 result;

void main() {
  float d = length(gl_PointCoord - 0.5) * extent;
  if (part == 4) {
    if (d > core) discard;
    result = vec4(0.0);
    return;
  }
  float disc = soft > 0.0 ? smoothstep(core + soft + 0.5, core - soft - 0.5, d) : clamp(core + 0.5 - d, 0.0, 1.0);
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
  /** How much of each style: braid, current, burst, close pass. */
  style: [number, number, number, number];
  /** How far the current's light has run, in pulses, and how fast it goes, 0 to 1. */
  flow: number;
  surge: number;
  /** How far the lily has bloomed, 0 to 1. */
  bloom: number;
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
  /** Sends every thread its own way, or with nothing all of them down the route again. */
  setRiver(river?: River): void;
  /** The rings that hang from the ribbon. */
  setLoops(loops: Loop[]): void;
  setLily(lily: LilySet): void;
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
  const gl = canvas.getContext('webgl2', { antialias: false });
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
    values?: Float32Array | Uint8Array | Int16Array,
    normalized = false,
  ) => {
    const buffer = gl.createBuffer();
    buffers.push(buffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (values) gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(location);
    const type =
      values instanceof Uint8Array
        ? gl.UNSIGNED_BYTE
        : values instanceof Int16Array
          ? gl.SHORT
          : gl.FLOAT;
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

  /** A table of numbers for the shader. Unit 0 has the route, unit 1 the river. */
  const table = (unit: number) => {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
      [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    return {
      texture,
      fill(width: number, height: number, texels: Float32Array) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA32F,
          width,
          height,
          0,
          gl.RGBA,
          gl.FLOAT,
          texels,
        );
      },
    };
  };
  const wayDown = table(0);
  const streams = table(1);
  streams.fill(1, 1, new Float32Array(4));
  gl.uniform1i(uniform('streams'), 1);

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
  const spread = attribute(7, 3);
  let loaded = false;
  let routed = false;
  let scale = 1;
  let place: Frame | undefined;
  let share = 1;
  /** The way between two pulses of the current, in CSS pixels. */
  let pulse = 1000;
  let lily: (ReturnType<typeof upload> & { thread: number }) | undefined;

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
      const texels = new Float32Array(count * 12);
      for (let i = 0; i < count; i++) {
        texels.set(points.subarray(i * 2, i * 2 + 2), i * 4);
        texels.set(sides.subarray(i * 2, i * 2 + 2), i * 4 + 2);
        texels.set(
          [
            ease[i],
            i > count / 2 ? 1 - ease[i] : 0,
            route.fan[i * 2],
            route.fan[i * 2 + 1],
          ],
          (count + i) * 4,
        );
        texels.set([route.near[i], route.free[i]], (2 * count + i) * 4);
      }
      wayDown.fill(count, 3, texels);
      gl.uniform1f(uniform('gap'), step);
      gl.uniform1f(uniform('last'), count - 1);

      // How much closer together the lines lie on the ribbon than in the Eye.
      const width = [...half].sort((a, b) => a - b)[count >> 1];
      const length = 2 * Math.PI * 0.75 * frame.eye.radius;
      const cover = (lines.count * 0.785) / (length * 2 * width);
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
      const { usual } = route;
      gl.uniform2f(uniform('weave'), usual, usual * 8.6);
      pulse = 430 + 16 * usual;
      routed = true;
    },

    setRiver(set) {
      gl.uniform1f(uniform('river'), set ? 1 : 0);
      if (!set || !place) return;
      const samples = set.threads.length / 4 / threads.length;
      streams.fill(samples, threads.length, set.threads);
      // A thread with few lines gets larger ones, and what they still don't cover their strength
      // makes up for, so every thread reads as one line.
      const many = new Uint32Array(threads.length);
      for (const own of data.lines.thread) many[own]++;
      const length = 2.4 * place.height;
      gl.uniform2fv(
        uniform('streamed'),
        threads.flatMap((_, k) => {
          const middle = (k * samples + (samples >> 1)) * 4;
          const half = Math.hypot(
            ...set.threads.subarray(middle + 2, middle + 4),
          );
          const area = 2 * half * length;
          const covered = (size: number) =>
            (many[k] * 0.785 * size ** 2) / area;
          const size = Math.min(2.2, Math.max(1, Math.sqrt(0.6 / covered(1))));
          return [size, Math.min(3, 0.62 / paint.lineAlpha / covered(size))];
        }),
      );
    },

    setLoops(hanging) {
      // No loop is a loop of no size.
      const loops = new Float32Array(threads.length * 4);
      const looks = new Float32Array(threads.length * 4).fill(1);
      const spreads = new Float32Array(stars.count * 3);
      threads.forEach((_, i) => {
        loops[i * 4] = 1e7;
      });
      for (const loop of hanging) {
        const { at, radius, distance, band, line, bright, star } = loop;
        loops.set([at, radius, distance, band], loop.ring * 4);
        looks.set([line, bright, star], loop.ring * 4);
        // Its stars, in the order of its commits.
        const own = Array.from(data.stars.thread.keys()).filter(
          (i) => data.stars.thread[i] === loop.ring,
        );
        const along = own.map(
          (i, k) => data.stars.rest[i * 2 + 1] * radius + loop.spread[k * 2],
        );
        const order = [...along.keys()].sort((a, b) => along[a] - along[b]);
        const apart = (2 * Math.PI * radius) / own.length;
        // Around the same middle, so that none has farther to go than it must.
        const shift =
          along.reduce((sum, value) => sum + value, 0) / own.length -
          (apart * (own.length - 1)) / 2;
        order.forEach((k, rank) =>
          spreads.set(
            [
              loop.spread[k * 2],
              loop.spread[k * 2 + 1],
              shift + rank * apart - along[k],
            ],
            own[k] * 3,
          ),
        );
      }
      gl.uniform4fv(uniform('loop'), loops);
      gl.uniform4fv(uniform('look'), looks);
      gl.bindBuffer(gl.ARRAY_BUFFER, spread);
      gl.bufferData(gl.ARRAY_BUFFER, spreads, gl.STATIC_DRAW);
    },

    setLily(set) {
      if (lily) return;
      lily = {
        ...upload(set.lines),
        thread: set.lines.thread[0],
      };
      gl.bindVertexArray(lily.array);
      attribute(8, 3, set.positions, true);
      attribute(9, 3, set.colors, true);
      // It joins once every particle has long arrived.
      for (const [buffer, size, value] of [
        [lily.from, 2, 0],
        [lily.start, 1, -10],
        [lily.travel, 1, 1],
      ] as const) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        const values = new Float32Array(lily.count * size).fill(value);
        gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
      }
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
      gl.uniform1f(uniform('lineStrength'), paint.lineAlpha / detail ** 0.7);
    },

    draw(moment) {
      const { time, clock, alive, top, pose, wind, closed, pointer } = moment;
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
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
      gl.uniform4f(uniform('style'), ...moment.style);
      gl.uniform3f(
        uniform('current'),
        moment.flow * pulse,
        pulse,
        moment.surge,
      );
      const own = lily && time > 10 ? lily : undefined;
      const flower = (alone: boolean) =>
        gl.uniform4f(
          uniform('lily'),
          own ? moment.bloom : 0,
          own?.thread ?? -1,
          LEANS,
          alone ? 1 : 0,
        );
      flower(false);

      // Braided strands cover each other: first only how deep they are, then what is on top of that.
      const braided = moment.style[0] > 0.01;
      gl.bindVertexArray(lines.array);
      gl.uniform1f(uniform('slowing'), lines.slowing);
      gl.uniform1f(uniform('leastSize'), paint.lineFloor);
      if (braided) {
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.colorMask(false, false, false, false);
        gl.uniform1i(uniform('part'), 4);
        gl.drawArrays(gl.POINTS, 0, Math.ceil(lines.count / 4));
        gl.colorMask(true, true, true, true);
        gl.depthMask(false);
      }

      gl.uniform1i(uniform('part'), 0);
      gl.drawArrays(gl.POINTS, 0, Math.ceil(lines.count * share));
      if (own) {
        flower(true);
        gl.bindVertexArray(own.array);
        gl.drawArrays(gl.POINTS, 0, Math.ceil(own.count * share));
        flower(false);
      }

      // All halos before any glow or star, so none covers a neighbor.
      gl.bindVertexArray(stars.array);
      gl.uniform1f(uniform('slowing'), stars.slowing);
      gl.uniform1f(uniform('leastSize'), paint.starFloor);
      for (const each of [1, 2, 3]) {
        gl.uniform1i(uniform('part'), each);
        gl.drawArrays(gl.POINTS, 0, stars.count);
      }
      if (braided) gl.disable(gl.DEPTH_TEST);
    },

    dispose() {
      for (const buffer of buffers) gl.deleteBuffer(buffer);
      for (const { texture } of [wayDown, streams]) gl.deleteTexture(texture);
      gl.deleteVertexArray(lines.array);
      gl.deleteVertexArray(stars.array);
      if (lily) gl.deleteVertexArray(lily.array);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
