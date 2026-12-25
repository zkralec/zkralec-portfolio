// The shaders behind /lab/direction. Every particle is a short, soft stroke along its thread. Strokes
// don't paint colors: they add up an amount of light and how cool it is, and only the last pass turns
// that into a color on the copper-to-ice ramp. So copper over ice is cream and never purple, and where
// threads lie close together there is simply more light, which glows.

import { PLAIT } from '../../lib/direction-path';
import { PENS } from './messages';

export interface Variant {
  /** How many threads there are. */
  threads: number;
  /** Colossal: letters hide the threads behind them and are lit by the rest. */
  letters?: boolean;
  /** Instrument: every thread is a pen on ruled paper, and its place along it is a date. */
  chart?: boolean;
  /** Long exposure: what is above the water is seen again in it. */
  water?: boolean;
}

const head = ({ letters, chart, water }: Variant) => `#version 300 es
${letters ? '#define LETTERS' : ''}
${chart ? '#define CHART' : ''}
${water ? '#define WATER' : ''}
precision highp float;
precision highp int;
precision highp sampler2D;
`;

const LETTERS = `
#ifdef LETTERS
uniform sampler2D words[2];
uniform vec4 wordsAt[2]; // left, top, width and height on the page, CSS pixels
/** How much of a letter there is at a place on the page. */
float letter(vec2 at, float soft) {
  vec2 a = (at - wordsAt[0].xy) / wordsAt[0].zw, b = (at - wordsAt[1].xy) / wordsAt[1].zw;
  if (all(greaterThan(a, vec2(0.0))) && all(lessThan(a, vec2(1.0)))) return textureLod(words[0], a, soft).r;
  if (all(greaterThan(b, vec2(0.0))) && all(lessThan(b, vec2(1.0)))) return textureLod(words[1], b, soft).r;
  return 0.0;
}
#endif
`;

export const strokeVertex = (variant: Variant) => `${head(variant)}
layout(location = 0) in float share; // along its thread, 0 oldest to 1 newest; chart: along its commit's swing
layout(location = 1) in float lane;  // across its thread, -1 to 1
layout(location = 2) in vec2 when;   // its date as a share of all the time there is, and where that is on the chart
layout(location = 3) in vec4 own;    // thread / 255, coolness, two random numbers: its own, its commit's
layout(location = 4) in vec2 mark;   // how far the pen swings, how large a star is
layout(location = 5) in vec3 form;   // where it is in Artata's model: z toward the viewer
layout(location = 6) in vec2 paint;  // there: coolness and brightness

uniform int part;    // 0 lines, 1 stars, 2 the lines of the model, 3 the chart's pens at rest
uniform float layer; // 0 what is in focus, 1 what isn't, on a coarse canvas

uniform vec4 pose[${variant.threads}]; // tail and head along the path (CSS pixels), turns so far, strength
uniform vec4 wind[${variant.threads}]; // share out of the Eye, lean, evenness, the angle below its right where it lets go
uniform vec4 ring[${variant.threads}]; // middle radius, half its width (CSS pixels), place across the band, half its width there

uniform vec4 grains[${variant.threads}]; // how long its lines are on the ring and on its way, how far along the ribbon it joins (CSS pixels), its fibers

uniform sampler2D route; // row 0: place, half width; row 1: side, ease; row 2: braid, turned, gain; row 3: the water
uniform float leaves;    // how long threads take from their circles to the ribbon, 0 where all let go at the right
uniform vec4 track;      // CSS pixels between samples, index of the last one, unit, length of a plait
uniform vec3 eyeAt, eyeRight, eyeDown;

uniform mat3 turn;       // the camera: which way it looks, where it is, how long its lens is
uniform vec4 camera;
uniform vec2 screen;     // CSS pixels
uniform vec2 center;     // where on it the camera looks
uniform float ratio;     // canvas pixels per CSS pixel
uniform vec4 focus;      // how blurred it gets, the scale that is sharp and how far around it; chart: where on the canvas the light is
uniform vec4 stroke;     // a line's width, a star's width (CSS pixels), the light of a line and of a star
uniform vec4 light;      // seconds of shimmer, how far the pulses have run, the way between two, their share
uniform vec4 pulse;      // their tail and soft front (CSS pixels), strength, how far the light has come up
uniform vec4 model;      // how far it has formed, its thread, its size, how much its light counts
uniform vec3 modelAt;
uniform mat3 modelTurn;
uniform vec2 modelKind;  // 0 grows from its heart, 1 turns about it; how long its strokes are (CSS pixels)
uniform float mirror;    // 1 while drawing the reflection
uniform vec4 land;       // how high the camera is, how much farther than life the sky is, the page where the water starts, the camera's middle
uniform float every;     // how far down the page one entry about the water is from the next
uniform vec3 sea;        // where the water starts on the canvas (CSS pixels), seconds
uniform vec4 stops;      // chart: how far along the path its three stretches of time start and end
uniform vec4 paper;      // the farthest a pen swings, how long the shortest and the longest swing take, one wave (CSS pixels)
uniform vec4 reading;    // where on the path the light is, half its width, from where to where it gets soft (CSS pixels)
uniform vec3 pointer;    // on the canvas, CSS pixels, and how strongly it pushes

flat out vec4 ink;       // light, light times coolness, light times heat, light in front of the letters
flat out vec2 lie;       // which way the stroke lies
flat out vec3 shape;     // half its length, half its width, the size of its point (canvas pixels)
flat out float behind;

const float TAU = 6.28318530718;
float steady(float n) { return fract(sin(n * 78.233 + 1.7) * 43758.5453); }

/** Where a thread is across the ribbon and out of it: weave() in src/lib/direction-path.ts. */
vec2 weave(float s, float thread, float across, float half_, float ease, float braid, float turned) {
  float u = s / track.z;
  float a = across + ease * (0.05 * sin(u / 205.0 + thread * 2.4) + 0.03 * sin(u / 97.0 + thread * 4.1)
    + 0.03 * sin(u / 330.0 - 0.21 * light.x + thread * 1.3));
  float tilt = turned + 0.1 * ease * sin(u / 520.0 - 0.13 * light.x);
  vec2 open = vec2(a * cos(tilt), a * sin(tilt) + 0.16 * ease * sin(u / 270.0 + across * 2.6));
  if (braid <= 0.0) return open;
  float t = s / track.w;
  float strand = TAU * (t + mod(thread, 3.0) / 3.0);
  float twist = TAU * (t + fract(thread * 0.618034));
  float rope = 0.31 * (0.4 + 0.6 * sqrt(fract((thread + 1.0) * 0.754878)));
  float lay = 0.05 * lane;
  float tight = braid * min(1.0, track.w / ${PLAIT}.0 / half_);
  return open * (1.0 - braid) + vec2(0.66 * sin(strand) + rope * cos(twist) + lay, 0.5 * sin(2.0 * strand) + rope * sin(twist)) * tight;
}

/** A place on the path, and how the ribbon is there: ease, 1, and its gain. */
vec3 onPath(float s, float thread, float across, float aside, out vec3 kind) {
  float k = clamp(s / track.x, 0.0, track.y - 0.001);
  int i = int(k);
  float f = k - float(i);
  vec4 a0 = texelFetch(route, ivec2(i, 0), 0), a1 = texelFetch(route, ivec2(i + 1, 0), 0);
  vec4 a = mix(a0, a1, f);
  vec4 b = mix(texelFetch(route, ivec2(i, 1), 0), texelFetch(route, ivec2(i + 1, 1), 0), f);
  vec4 c = mix(texelFetch(route, ivec2(i, 2), 0), texelFetch(route, ivec2(i + 1, 2), 0), f);
  vec3 side = normalize(b.xyz);
  vec3 onward = normalize(a1.xyz - a0.xyz);
  vec3 off = normalize(cross(side, onward));
  a.xyz += min(0.0, s) * onward; // before its first sample the ribbon is straight
  kind = vec3(b.w, 1.0, c.z);
  vec2 lies = weave(s, thread, across, a.w, b.w, c.x, c.y);
  return a.xyz + side * (a.w * lies.x + aside) + off * (a.w * lies.y);
}

#ifdef CHART
/** A place on the ruled paper, so far to the side of its line. */
vec3 onSheet(float s, float across, float aside) {
  float k = clamp(s / track.x, 0.0, track.y - 0.001);
  int i = int(k);
  float f = k - float(i);
  vec4 a = mix(texelFetch(route, ivec2(i, 0), 0), texelFetch(route, ivec2(i + 1, 0), 0), f);
  vec3 side = normalize(mix(texelFetch(route, ivec2(i, 1), 0).xyz, texelFetch(route, ivec2(i + 1, 1), 0).xyz, f));
  return a.xyz + side * (a.w * across + aside);
}
/** Where a date is: onPaper() in src/lib/direction-chart.ts. */
float onPaper(float chart) {
  int k = clamp(int(chart * 3.0), 0, 2);
  return mix(stops[k], stops[k + 1], chart * 3.0 - float(k));
}
/** A pen that was pushed: out at once, then waves that die away. */
float swings(float t, float lasts) {
  return smoothstep(0.0, 0.04, t) * exp(-3.6 * t) * sin(TAU * t * lasts / paper.w);
}
#endif

vec3 onEye(float angle, float radius) {
  return eyeAt + radius * (cos(angle) * eyeRight - sin(angle) * eyeDown);
}

/** The same for a thread that keeps to its circle at first: placeThread() in direction-path.ts. */
vec3 onWay(float s, float thread, float across, vec4 circle, float exit, float ahead, out vec3 kind) {
  vec3 at = onPath(s + ahead, thread, across, 0.0, kind);
  if (s >= leaves) return at;
  float radius = circle.x + circle.y * lane;
  return mix(onEye(-exit - s / radius, radius), at, smoothstep(0.0, leaves, s));
}

#ifdef WATER
/** From the page to the place it is a picture of, and how many times larger than life things are there. */
vec3 lift(vec3 at, bool stands, out float large) {
  vec2 off = at.xy - vec2(center.x, land.w);
  if (stands || at.y <= land.z) {
    large = land.y;
    return vec3(off.x * large, off.y * large - land.x, -camera.w * large);
  }
  float k = min(track.y - 0.001, at.y / every);
  int i = int(k);
  vec2 there = mix(texelFetch(route, ivec2(i, 3), 0).xy, texelFetch(route, ivec2(i + 1, 3), 0).xy, k - float(i));
  large = land.x * sqrt(1.0 + 1.0 / (there.x * there.x)) / camera.w;
  return vec3(off.x * large, -max(0.0, at.z) * large, there.y - land.x / there.x);
}
#endif

/** On the screen in CSS pixels, and how large things are there. */
vec3 seen(vec3 at) {
  if (mirror > 0.5) at.y = -at.y;
  vec3 p = turn * (at - camera.xyz);
  float scale = camera.w / max(1.0, -p.z);
  return vec3(center + p.xy * scale, -p.z > 1.0 ? scale : 0.0);
}

void main() {
  // Out of sight unless the rest says otherwise.
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  int k = int(own.x * 255.0 + 0.5);
  float thread = float(k);
  bool ofModel = part == 2;
  // Artata's lines are drawn with its model, and only there once there is one.
  if (part == 0 && k == int(model.y)) return;
  vec4 go = pose[k];
  vec4 reel = wind[k];
  vec4 form_ = ring[k];
  float grain = own.z;

  float across = form_.z + form_.w * lane;
  float still = 1.0 - reel.x;
  float reach = 0.5 * grains[k].x; // half a stroke, to see which way it lies
  vec3 at, ahead;
  vec3 kind = vec3(0.0, 1.0, 1.0);
  bool stands = true;
  float way; // along the thread, for the light that runs down it
  float ends = 1.0;
  float strength = go.w * stroke.z;

#ifdef CHART
  float from = onPaper(when.y);
  float s = from;
  if (part == 3) {
    // The line itself, from its repo's first commit to the end of the paper.
    s = mix(from, track.x * track.y, share);
    // Long enough to meet the next: there are ${PENS} to a line.
    reach = 0.6 * (track.x * track.y - from) / ${PENS}.0;
    at = onSheet(s, form_.z, 0.0);
    ahead = onSheet(s + reach, form_.z, 0.0);
  } else if (part == 1) {
    at = onSheet(s, form_.z, 0.0);
    ahead = onSheet(s + reach, form_.z, 0.0);
  } else {
    float lasts = mix(paper.y, paper.z, mark.x);
    float swing = paper.x * mark.x;
    float body = 0.45 * lane;
    float later = 0.3 / lasts;
    s = from + share * lasts;
    at = onSheet(s, form_.z, swing * swings(share, lasts) + body);
    vec3 next = onSheet(s + 0.3, form_.z, swing * swings(share + later, lasts) + body) - at;
    ahead = at + next * reach / max(1e-4, length(next));
  }
  way = s;
#else
  // A thread starts just past the right side of its ring and goes once around, back to there. What has
  // been paid out is its last part.
  float along = fract(share + go.z);
  if (along < still) {
    float angle = (still - along) * TAU - reel.w;
    float radius = form_.x + form_.y * lane;
    at = onEye(angle, radius);
    ahead = onEye(angle - reach / radius, radius);
    way = -(angle + reel.w) * form_.x;
    if (reel.x > 0.0) ends = smoothstep(0.0, 260.0, along * TAU * form_.x);
  } else {
    stands = false;
    float y = (along - still) / max(1e-6, reel.x);
    float s = mix(go.x, go.y, mix(y * (reel.y + (1.0 - reel.y) * y), y, reel.z));
    reach = 0.5 * grains[k].y;
    vec3 other;
    at = onWay(s, thread, across, form_, reel.w, grains[k].z, kind);
    ahead = onWay(s + reach, thread, across, form_, reel.w, grains[k].z, other);
    way = s;
    // An open thread thins out toward its ends, so none of them stops short.
    float taper = min(300.0, 0.3 * (go.y - go.x)) + 1e-3;
    ends = smoothstep(0.0, taper, go.y - s);
    if (reel.x >= 1.0) ends *= smoothstep(0.0, taper, s - go.x);
  }
#endif
#ifdef WATER
  float ignored;
  at = lift(at, stands, kind.y);
  ahead = lift(ahead, stands, ignored);
#endif

  float cool = own.y;
  float boost = 1.0;
  float formed = 0.0;
  // A fifth of the thread's lines stay on it, so it goes on past the model.
  if (ofModel && model.x > 0.0 && fract(grain * 37.0) > 0.2) {
    // The heart fills first and the tips last, each line a little early or late.
    float far_ = length(form.xy);
    float late = 0.62 * far_ + 0.38 * grain;
    formed = smoothstep(0.0, 1.0, model.x * 1.9 - 0.9 * late);
    float grown = mix(0.18, 1.0, smoothstep(0.1, 1.0, model.x * 1.6 - 0.6 * late));
    vec3 to = form * grown;
    // Strokes run along a petal, or around the galaxy.
    vec3 onward = modelKind.x > 0.5 ? vec3(-to.y, to.x, 0.0) : to;
    vec3 on = to + onward / max(length(onward), 0.04) * (0.5 * modelKind.y / model.z);
    vec3 there = modelAt + modelTurn * to * model.z;
    vec3 next = modelAt + modelTurn * on * model.z;
    at = mix(at, there, formed);
    ahead = mix(ahead, next, formed);
    cool = mix(cool, paint.x, formed);
    boost = mix(boost, model.w * (0.25 + 1.5 * paint.y * paint.y) / max(1e-4, strength), formed);
    ends = mix(ends, 1.0, formed);
    kind = mix(kind, vec3(1.0), formed);
  }

  vec3 a = seen(at), b = seen(ahead);
  if (a.z <= 0.0) return;
#ifdef WATER
  // Whatever would be under water isn't there, and the water shows only what is above it.
  if (at.y > 1.0) return;
  if (mirror > 0.5) {
    boost *= smoothstep(6.0, 70.0, -at.y / kind.y) * (part == 1 ? 0.3 : 1.0);
    // Still water isn't a mirror: what lies in it wavers, in longer waves the closer it is.
    float below = max(0.0, a.y - sea.x);
    float near_ = 1.0 / (below + 14.0);
    float sway = min(6.0, 0.03 * below) * (sin(640.0 * near_ + a.x * 0.004 + sea.y * 0.31)
      + 0.6 * sin(1700.0 * near_ - a.x * 0.009 - sea.y * 0.23));
    a.x += sway;
    b.x += sway;
  }
#endif
  if (pointer.z > 0.0 && layer < 0.5) {
    vec2 off = a.xy - pointer.xy;
    float d = max(length(off), 1e-3);
    float most = pointer.z * 16.0 * exp(-d * d / 14400.0);
    a.xy += off / d * most;
    b.xy += off / d * most;
  }
  float margin = 40.0 + 30.0 * a.z;
  if (a.x < -margin || a.x > screen.x + margin || a.y < -margin || a.y > screen.y + margin) return;

  // How far out of focus it is, in CSS pixels.
#ifdef CHART
  float away = mix(abs(s - reading.x), abs(a.y - focus.w), formed);
  float off_ = smoothstep(reading.z, reading.w, away);
  float blur = focus.x * off_ + 14.0 * formed * max(0.0, abs(a.z / focus.y - 1.0) - focus.z);
#else
  float blur = focus.x * max(0.0, abs(a.z / focus.y - 1.0) - focus.z);
#endif
  float coarse = smoothstep(2.0, 3.2, blur);
#ifdef WATER
  // Still water draws lights out toward the viewer, the nearer the longer. Long and soft goes with what is
  // out of focus: on the fine canvas these alone would be nine tenths of all the pixels drawn.
  float drawn = mirror * a.z * 26.0 * (0.5 + grain);
  coarse = max(coarse, smoothstep(8.0, 15.0, drawn));
#endif
  float shown = layer > 0.5 ? coarse : 1.0 - coarse;
  if (shown <= 0.0) return;
  gl_Position = vec4(a.xy / screen * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);

  // Brighter and dimmer in place: half with the whole commit, half by itself.
  float shimmer = 0.5 * (sin(TAU * own.w + light.x * (0.35 + 0.25 * fract(own.w * 7.3)))
    + sin(TAU * grain + light.x * (0.45 + 0.45 * fract(grain * 13.7))));
  boost *= 1.0 + 0.22 * shimmer;

#ifdef WATER
  // Stars aren't equally bright, so neither are their trails: most are faint and a few shine.
  if (part == 0) {
    float trail = steady(floor((lane * 0.5 + 0.5) * grains[k].w) * 5.3 + thread * 17.1);
    boost *= mix(0.5 + 2.6 * trail * trail * trail, 1.0, formed);
  }
#endif

  // Light that runs down the threads: a soft front with a long tail.
  float x = (light.y - way) / light.z + 7.0 * steady(thread + 11.0);
  float which = mod(floor(x), 64.0);
  float since = fract(x) * light.z;
  float lit = step(steady(which * 1.7 + thread), light.w) * (1.0 - formed);
  float glow = lit * exp(-since / pulse.x) * smoothstep(0.0, pulse.y, since) * pulse.z;
  float heat = 0.0;
  boost *= 1.0 + 1.7 * glow;
  heat += 0.5 * glow;

  // As the page opens the light comes up around the rings, oldest commits first.
  float risen = smoothstep(0.0, 0.3, pulse.w * 1.3 - when.x);
  boost *= mix(0.42, 1.0, risen) + 1.6 * risen * (1.0 - risen);
  boost *= kind.z;

#ifdef CHART
  // Read here: sharp and bright. Everywhere else the paper waits.
  float near = exp(-away * away / (reading.y * reading.y)) + 0.2 * exp(-away * away / (36.0 * reading.y * reading.y));
  boost *= mix(1.0, 0.5, off_) + near * (part == 3 ? 5.0 : 2.4);
  heat += 0.4 * near;
  if (part == 3) strength = 0.34 * stroke.z;
#endif

  // Far away there are more of them to a pixel, so each gives less light.
  float size = a.z * ratio * kind.y;
  float thick = part == 1 ? stroke.y * (0.45 + 1.1 * mark.y) : stroke.x * (0.75 + 0.5 * grain) * (1.0 + 0.5 * formed);
  if (part == 1) boost *= stroke.w * mix(1.0, 0.75, kind.x);
  float wide = max(0.5 * thick * size, 0.42);
  boost *= min(1.0, 0.5 * thick * size / wide);
  vec2 to_ = b.xy - a.xy;
  float run = length(to_);
  float long_ = part == 1 ? wide : max(wide, run * ratio);
  float haze = blur * ratio;
  float w = sqrt(wide * wide + haze * haze);
  float l = sqrt(long_ * long_ + haze * haze);
  boost *= part == 1 ? (wide * wide) / (w * w) * mix(1.0, 5.0, coarse) : wide / w;
  if (part == 1) {
    // A light out of focus is round.
    float disc = smoothstep(0.4, 2.0, blur);
    l *= 1.0 - disc;
    w *= 1.0 + 0.3 * disc;
  }
  lie = run > 1e-4 ? vec2(to_.x, -to_.y) / run : vec2(1.0, 0.0);

#ifdef WATER
  if (mirror > 0.5) {
    boost *= (part == 1 ? 0.5 : 0.5 + 0.5 * layer) * l / (l + drawn * ratio);
    lie = vec2(0.0, 1.0);
    w = max(w, 0.8 * ratio);
    l += drawn * ratio;
    // No thinner than the coarse canvas can show.
    float seen_ = max(w, 0.8 * layer);
    boost *= w / seen_;
    w = seen_;
  }
#endif
  float amount = strength * boost * ends * shown;
  if (amount <= 0.0) { gl_Position.x = 2.0; return; }
  // Of the model only what is well in front of the letters covers them.
  behind = at.z < 0.7 * model.z * formed ? 1.0 : 0.0;
  ink = amount * vec4(1.0, clamp(cool, 0.0, 1.0), min(1.0, heat), 1.0 - behind);
  shape = vec3(l, w, 2.0 * (l + 1.5 * w) + 1.0);
  gl_PointSize = shape.z;
}`;

export const strokeFragment = (variant: Variant) => `${head(variant)}
${LETTERS}
uniform vec3 page; // where the canvas's top is on the page, canvas pixels per CSS pixel, its height
flat in vec4 ink;
flat in vec2 lie;
flat in vec3 shape;
flat in float behind;
out vec4 amount;

void main() {
  vec2 p = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y) * shape.z;
  float u = max(0.0, abs(dot(p, lie)) - shape.x);
  float v = dot(p, vec2(-lie.y, lie.x));
  float d = 1.0 - (u * u + v * v) / (2.3 * shape.y * shape.y);
  if (d <= 0.0) discard;
  float a = d * d;
#ifdef LETTERS
  if (behind > 0.5) a *= 1.0 - letter(vec2(gl_FragCoord.x / page.y, page.x + page.z - gl_FragCoord.y / page.y), 0.0);
#endif
  amount = ink * a;
}`;

export const fullVertex = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Half the size, each pixel a soft mean of 16. */
export const downFragment = `#version 300 es
precision highp float;
uniform sampler2D from;
uniform vec2 texel;
in vec2 uv;
out vec4 amount;
void main() {
  amount = 0.25 * (texture(from, uv + texel * vec2(-1.0, -1.0)) + texture(from, uv + texel * vec2(1.0, -1.0))
    + texture(from, uv + texel * vec2(-1.0, 1.0)) + texture(from, uv + texel * vec2(1.0, 1.0)));
}`;

/** Twice the size, softly, and the level that is there already on top. */
export const upFragment = `#version 300 es
precision highp float;
uniform sampler2D from, level;
uniform vec2 texel;
uniform vec2 shares;
in vec2 uv;
out vec4 amount;
void main() {
  vec4 sum = 4.0 * texture(from, uv);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) * 2.0 - 1.0;
    sum += texture(from, uv + texel * o) + 2.0 * texture(from, uv + texel * (i < 2 ? vec2(o.x, 0.0) : vec2(0.0, o.x)));
  }
  amount = texture(level, uv) * shares.x + sum / 16.0 * shares.y;
}`;

/** Turns light into the picture. */
export const finishFragment = (variant: Variant) => `${head(variant)}
${LETTERS}
uniform sampler2D sharp, soft, halo;
uniform vec3 copper, cream, ice; // linear light
uniform vec3 ground, ink; // the page's own color and its letters', as they are on the screen
uniform vec4 tone;       // exposure, glow, how much darker the edges are, contrast
uniform vec4 view;       // the screen on the canvas: its top and height, the canvas's width and height, CSS pixels
uniform vec3 page;       // where the canvas's top is on the page, canvas pixels per CSS pixel, its height
uniform vec4 quiet[8];   // where text sits: left, top, right, bottom on the page
uniform vec2 calm[8];    // the most light it can be read on, and how much of the text is there
uniform float hush;      // over how far it all comes back (CSS pixels)
uniform vec4 lamp;       // letters: how much light they take, their edges, the shadow on them, how well a thread covers them
uniform vec2 shadow;     // the one they cast on what is behind them: how far beside them (CSS pixels), how dark
uniform vec3 sea;        // water: where its far end is on the canvas (CSS pixels), seconds, nothing
uniform vec4 dusk;       // the last light over it: its middle, half its width, its height (CSS pixels), how much
in vec2 uv;
out vec4 result;

vec3 ramp(float cool) {
  float t = clamp(cool, 0.0, 1.0) * 2.0;
  return t < 1.0 ? mix(copper, cream, t) : mix(cream, ice, t - 1.0);
}
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

void main() {
  vec2 at = vec2(uv.x * view.z, (1.0 - uv.y) * view.w); // on the canvas
  vec2 onPage = vec2(at.x, page.x + at.y);
  vec4 near = texture(sharp, uv) + texture(soft, uv);
  vec4 around = texture(halo, uv);
  float mask = 0.0;
  float dark = 0.0;
#ifdef LETTERS
  mask = letter(onPage, 0.0);
  if (mask < 1.0) {
    // Right beside a letter there is less light from behind it, so its edge stands out.
    float level = log2(shadow.x * float(textureSize(words[0], 0).x) / wordsAt[0].z);
    vec2 d = vec2(0.4, -0.4) * shadow.x;
    float beside = letter(onPage + d.xx, level) + letter(onPage + d.xy, level) + letter(onPage + d.yx, level) + letter(onPage + d.yy, level);
    float hidden = (1.0 - mask) * shadow.y * smoothstep(0.0, 2.0, beside);
    near.rgb *= 1.0 - hidden * (1.0 - min(1.0, near.a / max(near.r, 1e-4)));
    around.rgb *= 1.0 - hidden * (1.0 - min(1.0, around.a / max(around.r, 1e-4)));
  }
#endif
  vec4 all = near + tone.y * around;
#ifdef WATER
  float up = (sea.x - at.y) / dusk.z;
  float side = (at.x - dusk.x) / dusk.y;
  float last = dusk.w * exp(-abs(up) * (up > 0.0 ? 1.0 : 1.7)) * exp(-side * side) * (up > 0.0 ? 1.0 : 0.62);
  all += last * vec4(1.0, clamp(0.06 + 0.5 * abs(up) + 0.2 * side * side, 0.0, 0.8), 0.0, 0.0);
#endif

#ifdef LETTERS
  if (mask > 0.0) {
    // Light falls on the letters from the threads around them, most on the edges that face it.
    vec2 px = 1.0 / view.zw;
    vec2 to = vec2(texture(halo, uv + vec2(26.0, 0.0) * px).r - texture(halo, uv - vec2(26.0, 0.0) * px).r,
      texture(halo, uv - vec2(0.0, 26.0) * px).r - texture(halo, uv + vec2(0.0, 26.0) * px).r);
    float e = 3.0;
    vec2 edge = vec2(letter(onPage + vec2(e, 0.0), 1.5) - letter(onPage - vec2(e, 0.0), 1.5),
      letter(onPage + vec2(0.0, e), 1.5) - letter(onPage - vec2(0.0, e), 1.5));
    float faces = max(0.0, dot(-edge, to / (length(to) + 0.02)));
    all += mask * around * (lamp.x + lamp.y * faces);
    // Threads in front of a letter cover it, and leave a soft shadow on it a little lower.
    vec4 over = texture(halo, uv + vec2(0.0, 12.0) * px);
    dark = mask * (1.0 - (1.0 - lamp.z * (1.0 - exp(-2.2 * over.a))) * (1.0 - lamp.w * (1.0 - exp(-5.0 * near.a))));
  }
#endif

  // Darker toward the edges of the screen.
  vec2 corner = vec2(uv.x * 2.0 - 1.0, (at.y - view.x) / view.y * 2.0 - 1.0);
  float shade = 1.0 - tone.z * smoothstep(0.5, 1.42, length(corner * vec2(0.92, 1.0)));
  // However bright it is, it never gets in the way of reading.
  float most = 1e6;
  for (int i = 0; i < 8; i++) {
    vec4 box = quiet[i];
    if (box.z <= box.x) continue;
    vec2 out_ = max(max(box.xy - onPage, onPage - box.zw), 0.0);
    float close = calm[i].y * (1.0 - smoothstep(0.0, hush, length(out_)));
    most = min(most, calm[i].x / max(1e-6, close * close * close));
  }
  float light = all.r * tone.x * shade;
  // Contrast, as film has it: what is dim gets dimmer, and what is bright brighter.
  light = 0.25 * pow(light * 4.0, tone.w);
  light /= 1.0 + light / most;
  if (light <= 0.0 && dark <= 0.0) { result = vec4(0.0); return; }
  float shown = 1.0 - exp(-light);
  float hot = min(1.0, max(0.75 * smoothstep(1.2, 8.0, light), 0.85 * all.b / max(all.r, 1e-4)));
  vec3 color = mix(ramp(all.g / max(all.r, 1e-4)), cream, hot) * shown;
  color = pow(color, vec3(1.0 / 2.2));
  // Less than a shade of steady grain, so the dark parts don't show bands.
  color += (grain(gl_FragCoord.xy) + grain(gl_FragCoord.yx + 31.7) - 1.0) / 255.0;
  // Light is added to the page, not laid over it: only the letters' shadow covers anything. But Safari
  // drops light that has no opacity. So it gets as much as it needs, and brings what that hides with it.
  color = max(color, vec3(0.0));
  vec3 under = mix(ground, ink, mask);
  vec3 needs = (color - dark * under) / (1.0 - under);
  float cover = clamp(max(needs.r, max(needs.g, needs.b)), dark, 1.0);
  result = vec4(min(color + (cover - dark) * under, vec3(cover)), cover);
}`;
