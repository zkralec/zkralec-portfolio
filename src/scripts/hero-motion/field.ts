// Draws the particle field with WebGL2. Every position is worked out in the vertex shader from the
// arrays in src/lib/hero-motion.ts plus a few numbers per frame, so a frame costs the main thread
// next to nothing. Particles are painted exactly as scripts/poster/render.ts paints them: at rest,
// the canvas and the poster are the same picture.
import { hexToRgb } from '../../lib/color';
import type { Arrivals, LoadIn, Stage } from '../../lib/hero-motion';
import { viewAxes } from '../../lib/hero-views';
import type { FieldData, FieldSet } from './messages';

/** How far around the pointer particles give way, in CSS pixels; they move up to 0.3 of it. */
const REACH = 110;

const vertex = `#version 300 es
precision highp float;
precision highp int;

layout(location = 0) in vec2 rest;   // radius, angle
layout(location = 1) in float speed; // radians a second
layout(location = 2) in float size;  // disc radii
layout(location = 3) in vec4 color;
layout(location = 4) in vec2 from;   // radius, angle relative to rest
layout(location = 5) in float start; // seconds
layout(location = 6) in float travel; // seconds

uniform int part; // 0 lines, 1 halos, 2 glows, 3 stars
uniform float time, turned, finale, slowing;
uniform bool waitsInView;
uniform vec2 band;
uniform vec3 pointer; // where on the disc, and how strongly it pushes
uniform float reach;
uniform vec2 right, up, toward;
uniform float bend, radius, ratio;
uniform vec2 center, viewport;
uniform float leastSize, halo, leastHalo;

out vec3 tint;
out float strength, core, edge, extent, fresh;

/** Moves r to q, slowing down so it never gets past the limit. */
float hold(float r, float q, float limit) {
  float room = max(abs(limit - r), 1e-4);
  return r + sign(q - r) * room * (1.0 - exp(-abs(q - r) / room));
}

/** The closing pulse: up in a tenth of a second, gone in one, never below zero. */
float pulse(float since) {
  float x = max(since, 0.0) / 0.1;
  return x * exp(1.0 - x);
}

void main() {
  float age = time - start;
  if (age < 0.0 && !waitsInView) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }

  float t = clamp(age / travel, 0.0, 1.0);
  float eased = waitsInView
    ? t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
    : 1.0 - pow(1.0 - t, slowing);
  float r = mix(from.x, rest.x, eased);
  // It starts at the last ring to close and runs outward. The swell fades to nothing at the rim,
  // so the disc never outgrows its place on the page.
  float beat = finale > 0.0 ? pulse(time - finale - 0.35 * (r - band.x)) : 0.0;
  r += 0.024 * beat * (band.y - r) / (band.y - band.x);
  float angle = rest.y + from.y * (1.0 - eased) + speed * turned;
  vec2 at = r * vec2(sin(angle), cos(angle));

  if (pointer.z > 0.0) {
    vec2 away = at - pointer.xy;
    float d = max(length(away), 1e-4);
    vec2 moved = at + away / d * pointer.z * 0.3 * reach * exp(-d * d / (reach * reach));
    float q = length(moved);
    at = moved / q * hold(r, q, q < r ? band.x : band.y);
  }

  float near = 1.0 / (1.0 - bend * dot(toward, at));
  vec2 pixel = center + vec2(dot(right, at), -dot(up, at)) * near * radius;
  gl_Position = vec4(pixel / viewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);

  tint = color.rgb;
  fresh = max(waitsInView ? 0.0 : exp(-4.5 * age), 0.55 * beat);
  // A star on a long run stays bright until it slows down.
  if (part > 0 && !waitsInView) fresh = max(fresh, min(0.6, -0.6 * from.y) * (1.0 - t));
  strength = waitsInView ? smoothstep(0.0, 0.5, time) : smoothstep(0.0, 0.12, age);
  float scale = radius * near;
  core = 0.5 * max(leastSize * ratio, size * scale);
  edge = max(halo * scale, leastHalo * ratio);
  if (part > 0) core *= 1.0 + 0.7 * fresh;
  if (part == 2) edge *= 1.0 + 3.0 * fresh;
  extent = 2.0 * (part == 1 || part == 2 ? core + edge : core + 0.5) + 1.0;
  gl_PointSize = extent;
}`;

const fragment = `#version 300 es
precision highp float;
precision highp int;

uniform int part;
uniform vec3 canvas;
uniform float lineAlpha, glow;

in vec3 tint;
in float strength, core, edge, extent, fresh;
out vec4 result;

void main() {
  float d = length(gl_PointCoord - 0.5) * extent;
  float disc = clamp(core + 0.5 - d, 0.0, 1.0);
  float a = part == 0 ? disc * min(1.0, lineAlpha * (1.0 + 2.0 * fresh))
    : part == 1 ? clamp((core + edge - d) / (0.5 * edge), 0.0, 1.0)
    : part == 2 ? glow * pow(clamp(1.0 - (d - core) / edge, 0.0, 1.0), 2.0)
    : disc;
  a *= strength;
  if (a <= 0.0) discard;
  result = vec4((part == 1 ? canvas : tint) * a, a);
}`;

export interface Moment {
  /** Seconds since the load-in began. */
  time: number;
  /** Seconds the rings have been turning. */
  turned: number;
  /** The pointer on the disc's plane, in disc radii, and how strongly it pushes, 0 to 1. */
  pointer: [number, number, number];
}

export interface Field {
  setLoadIn(load: LoadIn): void;
  /** Fits the drawing to the stage at `ratio` canvas pixels per CSS pixel. */
  fit(stage: Stage, ratio: number): void;
  draw(moment: Moment): void;
  dispose(): void;
}

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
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
export function createField(canvas: HTMLCanvasElement, data: FieldData): Field {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
  if (!gl) throw new Error('No WebGL2');
  const program = compile(gl);
  gl.useProgram(program);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const buffers: WebGLBuffer[] = [];

  const attribute = (
    location: number,
    size: number,
    values?: Float32Array | Uint8Array,
  ) => {
    const buffer = gl.createBuffer();
    buffers.push(buffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (values) gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(location);
    const isBytes = values instanceof Uint8Array;
    gl.vertexAttribPointer(
      location,
      size,
      isBytes ? gl.UNSIGNED_BYTE : gl.FLOAT,
      isBytes,
      0,
      0,
    );
    return buffer;
  };
  const upload = (set: FieldSet) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    attribute(0, 2, set.rest);
    attribute(1, 1, set.speed);
    attribute(2, 1, set.sizes);
    attribute(3, 4, set.colors);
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

  const { paint } = data;
  gl.uniform2f(uniform('band'), ...data.band);
  const [r, g, b] = hexToRgb(paint.canvas).map((channel) => channel / 255);
  gl.uniform3f(uniform('canvas'), r, g, b);
  gl.uniform1f(uniform('lineAlpha'), paint.lineAlpha);
  gl.uniform1f(uniform('glow'), paint.glow);
  gl.uniform1f(uniform('halo'), paint.halo);
  gl.uniform1f(uniform('leastHalo'), paint.haloFloor);
  // Colors are premultiplied, which is also what the page expects of a canvas.
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const part = uniform('part');
  const leastSize = uniform('leastSize');
  const time = uniform('time');
  const turned = uniform('turned');
  const slowing = uniform('slowing');
  const pointer = uniform('pointer');
  let ready = false;

  return {
    setLoadIn(load) {
      const fill = (
        set: typeof lines,
        { from, start, travel, slowing }: Arrivals,
      ) => {
        set.slowing = slowing;
        gl.bindBuffer(gl.ARRAY_BUFFER, set.from);
        gl.bufferData(gl.ARRAY_BUFFER, from, gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, set.start);
        gl.bufferData(gl.ARRAY_BUFFER, start, gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, set.travel);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          typeof travel === 'number'
            ? new Float32Array(set.count).fill(travel)
            : travel,
          gl.DYNAMIC_DRAW,
        );
      };
      fill(lines, load.lines);
      fill(stars, load.stars);
      gl.uniform1i(uniform('waitsInView'), Number(load.waitsInView));
      gl.uniform1f(uniform('finale'), load.finale ?? 0);
      ready = true;
    },

    fit(stage, ratio) {
      canvas.width = Math.round(stage.width * ratio);
      canvas.height = Math.round(stage.height * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uniform('viewport'), canvas.width, canvas.height);
      gl.uniform2f(uniform('center'), stage.x * ratio, stage.y * ratio);
      gl.uniform1f(uniform('radius'), stage.radius * ratio);
      gl.uniform1f(uniform('ratio'), ratio);
      gl.uniform1f(uniform('reach'), REACH / stage.radius);
      const { right, up, toward } = viewAxes(stage.crop);
      gl.uniform2f(uniform('right'), right[0], right[1]);
      gl.uniform2f(uniform('up'), up[0], up[1]);
      gl.uniform2f(uniform('toward'), toward[0], toward[1]);
      const { distance } = stage.crop;
      gl.uniform1f(uniform('bend'), distance ? 1 / distance : 0);
    },

    draw(moment) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!ready) return;
      gl.uniform1f(time, moment.time);
      gl.uniform1f(turned, moment.turned);
      gl.uniform3f(pointer, ...moment.pointer);

      gl.bindVertexArray(lines.array);
      gl.uniform1i(part, 0);
      gl.uniform1f(slowing, lines.slowing);
      gl.uniform1f(leastSize, paint.lineFloor);
      gl.drawArrays(gl.POINTS, 0, lines.count);

      // All halos before any glow or star, so none covers a neighbor.
      gl.bindVertexArray(stars.array);
      gl.uniform1f(slowing, stars.slowing);
      gl.uniform1f(leastSize, paint.starFloor);
      for (const each of [1, 2, 3]) {
        gl.uniform1i(part, each);
        gl.drawArrays(gl.POINTS, 0, stars.count);
      }
    },

    dispose() {
      for (const buffer of buffers) gl.deleteBuffer(buffer);
      gl.deleteVertexArray(lines.array);
      gl.deleteVertexArray(stars.array);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
