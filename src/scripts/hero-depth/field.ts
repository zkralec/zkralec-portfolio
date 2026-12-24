// Draws the field for /lab/hero-depth. It starts from src/scripts/hero-motion/field.ts, the home
// page's: same particles, same painting, same load-in. New here are a shimmer, which changes only how
// bright a particle is, and the three ways a pose (src/lib/hero-depth.ts) can move a ring. At the
// rest pose every particle lands on the same pixel as in the poster, turned as far as its ring has.
import type { Pose } from '../../lib/hero-depth';
import type { Arrivals, LoadIn, Stage } from '../../lib/hero-motion';
import type { FieldData, FieldSet } from '../hero-motion/messages';

/** How far around the pointer particles give way, in CSS pixels; they move up to 0.3 of it. */
const REACH = 110;
/** The viewer's distance when the disc tilts, and the depth from its inner to its outer ring. */
const DISTANCE = 2.6;
const BOWL = 0.75;
/** How near the text a particle starts to slow down, in CSS pixels. */
const GUARD = 18;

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
uniform float time, turned, alive, clock, slowing;
uniform vec2 band;
uniform vec2 innermost;      // middle radius and speed of the innermost ring
uniform float fly, unroll;
uniform mat3 turn;
uniform float bowl, away, regain;
uniform vec2 shelf;          // where the flattened band starts and how tall it is, disc radii
uniform float radius, ratio;
uniform vec2 disc, center, viewport; // where the disc rests, and where the pose has it
uniform vec4 text;           // the headline's box: center and half size, canvas pixels
uniform float guard;
uniform vec3 pointer;        // canvas pixels, and how strongly it pushes
uniform float reach;
uniform float leastSize, halo, leastHalo;

out vec3 tint;
out float strength, core, edge, extent, fresh, shimmer;

const float PI = 3.14159265359;

/** How far outside the text's box a point is, and the shortest way out of it. */
float outside(vec2 pixel, out vec2 way) {
  vec2 corner = vec2(min(text.z, text.w) * 0.12);
  vec2 side = pixel - text.xy;
  vec2 q = abs(side) - text.zw + corner;
  way = q.x > 0.0 && q.y > 0.0 ? normalize(q) : q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  way *= vec2(side.x < 0.0 ? -1.0 : 1.0, side.y < 0.0 ? -1.0 : 1.0);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner.x;
}

float sinc(float x) {
  return abs(x) < 1e-3 ? 1.0 - x * x / 6.0 : sin(x) / x;
}

void main() {
  // Out of sight unless the rest says otherwise.
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  float age = time - start;
  if (age < 0.0) return;

  float t = clamp(age / travel, 0.0, 1.0);
  float eased = 1.0 - pow(1.0 - t, slowing);
  float r = mix(from.x, rest.x, eased);
  float angle = rest.y + from.y * (1.0 - eased) + speed * turned;

  // Brighter and dimmer in place: half with the whole commit, half by itself. Neighbors keep their
  // own time, so no wave of light runs along a ring, which could look like it turning the other way.
  float own = fract(sin(dot(rest, vec2(127.1, 311.7))) * 43758.5);
  shimmer = alive * 0.5 * (
    sin(2.0 * PI * color.a + clock * (0.6 + 0.4 * fract(color.a * 7.3))) +
    sin(2.0 * PI * own + clock * (0.8 + 0.8 * fract(own * 13.7))));

  // Each ring has one speed, so the speed says which ring this is.
  float middle = innermost.x * pow(innermost.y / speed, 2.0 / 3.0);
  float outward = clamp((middle - innermost.x) / (1.0 - innermost.x), 0.0, 1.0);

  // Unrolling keeps the ring's lowest point below the headline and every length along it. The
  // outer rings go first, so an inner ring is never crossed.
  float across = clamp((r - band.x) / (band.y - band.x), 0.0, 1.0);
  float open = smoothstep(0.0, 1.0, 1.6 * unroll - 0.6 * (1.0 - across));
  float along = -(mod(angle, 2.0 * PI) - PI) * r;
  float bend = (1.0 - open) * along / r;
  float rise = sinc(0.5 * bend);
  vec2 at = vec2(along * sinc(bend), 0.5 * along * bend * rise * rise);
  at.y -= mix(r, shelf.x + shelf.y * across, open);

  // Flying: every ring is as wide as the tunnel, so the smaller it looks, the farther it is. Stars
  // float a little in front of their lines.
  float depth = innermost.x / middle * (part > 0 ? 0.99 : 1.0);
  float gap = depth - fly;
  if (gap < 0.1 * depth) return;
  float near = depth / gap;
  at *= near;

  // Tilting: the ring is drawn smaller the closer it is, so it looks the same until it turns.
  float z = bowl * (outward + 0.12 * (fract(middle * 61.8) - 0.5)) + (part > 0 ? 0.006 : 0.0);
  float shrink = 1.0 - z / away;
  vec3 solid = turn * vec3(at * shrink, z);
  float zoom = away / (away - solid.z) * regain;
  at = solid.xy * zoom;
  near *= shrink * zoom;

  vec2 pixel = center + vec2(at.x, -at.y) * radius;

  if (pointer.z > 0.0) {
    vec2 off = pixel - pointer.xy;
    float d = max(length(off), 1e-3);
    pixel += off / d * pointer.z * 0.3 * reach * exp(-d * d / (reach * reach));
  }

  // Whatever moved it, no particle comes over the headline: near its box it slows down, then slides
  // along the edge. That only holds back what the pose and the pointer did. Where a ring itself
  // passes close to the text, as on a phone, a particle in its place is let be.
  vec2 way;
  float placed = outside(disc + radius * r * vec2(sin(angle), -cos(angle)), way);
  float least = min(0.0, placed);
  float soft = max(1e-3, min(guard, placed) - least);
  float d = outside(pixel, way) - least;
  if (d < soft)
    pixel += way * ((d > -soft ? (d + soft) * (d + soft) / (4.0 * soft) : 0.0) - d);

  gl_Position = vec4(pixel / viewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);

  tint = color.rgb;
  fresh = exp(-4.5 * age);
  // A star on a long run stays bright until it slows down.
  if (part > 0) fresh = max(fresh, min(0.6, -0.6 * from.y) * (1.0 - t));
  strength = smoothstep(0.0, 0.12, age);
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
in float strength, core, edge, extent, fresh, shimmer;
out vec4 result;

void main() {
  float d = length(gl_PointCoord - 0.5) * extent;
  float disc = clamp(core + 0.5 - d, 0.0, 1.0);
  float a = part == 0 ? disc * min(1.0, lineAlpha * (1.0 + 2.0 * fresh + 0.3 * shimmer))
    : part == 1 ? clamp((core + edge - d) / (0.5 * edge), 0.0, 1.0)
    : part == 2 ? glow * (1.0 + 0.8 * shimmer) * pow(clamp(1.0 - (d - core) / edge, 0.0, 1.0), 2.0)
    : disc * (1.0 + 0.3 * min(0.0, shimmer));
  a *= strength;
  if (a <= 0.0) discard;
  result = vec4((part == 1 ? canvas : tint) * a, a);
}`;

/** A box on the stage, in CSS pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Moment {
  /** Seconds since the load-in began. */
  time: number;
  /** Seconds the rings have been turning. */
  turned: number;
  /** Seconds the particles have been shimmering, and how strongly, 0 to 1. */
  clock: number;
  alive: number;
  pose: Pose;
  /** The pointer on the stage, in CSS pixels, and how strongly it pushes, 0 to 1. */
  pointer: [number, number, number];
}

export interface Field {
  setLoadIn(load: LoadIn): void;
  /** Fits the drawing to the stage at `ratio` canvas pixels per CSS pixel, around the text. */
  fit(stage: Stage, text: Box, ratio: number): void;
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

/** The innermost ring's middle radius and its speed, the highest of all. */
function innermostRing({ rest, speed, count }: FieldSet): [number, number] {
  let top = 0;
  for (let i = 0; i < count; i++) top = Math.max(top, speed[i]);
  let [inner, outer] = [Infinity, 0];
  for (let i = 0; i < count; i++)
    if (speed[i] === top) {
      inner = Math.min(inner, rest[i * 2]);
      outer = Math.max(outer, rest[i * 2]);
    }
  return [(inner + outer) / 2, top];
}

/** Turning by `yaw`, then leaning back by `pitch`, as WebGL wants a matrix: by columns. */
function turning(pitch: number, yaw: number) {
  const [cp, sp, cy, sy] = [
    Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(yaw),
    Math.sin(yaw),
  ];
  return [cy, -sy * sp, -sy * cp, 0, cp, -sp, sy, cy * sp, cy * cp];
}

/** Throws if the browser won't give the canvas a WebGL2 context. */
export function createField(canvas: HTMLCanvasElement, data: FieldData): Field {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
  if (!gl) throw new Error('No WebGL2');
  const program = compile(gl);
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

  const { paint, band } = data;
  gl.uniform2f(uniform('band'), ...band);
  gl.uniform2f(uniform('innermost'), ...innermostRing(data.stars));
  gl.uniform1f(uniform('bowl'), BOWL);
  gl.uniform1f(uniform('away'), DISTANCE);
  const canvasColor = parseInt(paint.canvas.trim().slice(1), 16);
  gl.uniform3f(
    uniform('canvas'),
    (canvasColor >> 16) / 255,
    ((canvasColor >> 8) & 255) / 255,
    (canvasColor & 255) / 255,
  );
  gl.uniform1f(uniform('lineAlpha'), paint.lineAlpha);
  gl.uniform1f(uniform('glow'), paint.glow);
  gl.uniform1f(uniform('halo'), paint.halo);
  gl.uniform1f(uniform('leastHalo'), paint.haloFloor);
  // Colors are premultiplied, which is also what the page expects of a canvas.
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  let ready = false;
  let scale = 1;
  let place = { x: 0, y: 0, hole: 0 };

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
      ready = true;
    },

    fit(stage, text, ratio) {
      scale = ratio;
      canvas.width = Math.round(stage.width * ratio);
      canvas.height = Math.round(stage.height * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uniform('viewport'), canvas.width, canvas.height);
      gl.uniform1f(uniform('radius'), stage.radius * ratio);
      gl.uniform1f(uniform('ratio'), ratio);
      gl.uniform1f(uniform('reach'), REACH * ratio);
      gl.uniform1f(uniform('guard'), GUARD * ratio);
      gl.uniform2f(uniform('disc'), stage.x * ratio, stage.y * ratio);
      const [halfWidth, halfHeight] = [text.width / 2, text.height / 2];
      gl.uniform4f(
        uniform('text'),
        (text.x + halfWidth) * ratio,
        (text.y + halfHeight) * ratio,
        halfWidth * ratio,
        halfHeight * ratio,
      );
      // The band the rings flatten into runs from under the text to the hero's lower edge.
      const top = text.y + text.height - stage.y;
      const bottom = stage.height - stage.y;
      gl.uniform2f(
        uniform('shelf'),
        (top + 8) / stage.radius,
        (bottom - top - 20) / stage.radius,
      );
      place = { x: stage.x, y: stage.y, hole: band[0] * stage.radius };
    },

    draw({ time, turned, clock, alive, pose, pointer }) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!ready) return;
      gl.uniform1f(uniform('time'), time);
      gl.uniform1f(uniform('turned'), turned);
      gl.uniform1f(uniform('alive'), alive);
      gl.uniform1f(uniform('clock'), clock);
      gl.uniform3f(
        uniform('pointer'),
        pointer[0] * scale,
        pointer[1] * scale,
        pointer[2],
      );

      const { fly, pitch, yaw, unroll } = pose;
      gl.uniform1f(uniform('fly'), fly);
      gl.uniform1f(uniform('unroll'), unroll);
      gl.uniformMatrix3fv(uniform('turn'), false, turning(pitch, yaw));
      // A leaning ring looks narrower, so it comes closer by as much and still clears the text.
      const lean = Math.cos(pitch) * Math.cos(yaw);
      gl.uniform1f(uniform('regain'), 1 / lean);
      // In flight the hole outgrows the text, and its middle uses most of that room to sink toward
      // what's below.
      const sink = 0.8 * place.hole * (1 / (1 - fly) - 1);
      gl.uniform2f(
        uniform('center'),
        place.x * scale,
        (place.y + sink) * scale,
      );

      gl.bindVertexArray(lines.array);
      gl.uniform1i(uniform('part'), 0);
      gl.uniform1f(uniform('slowing'), lines.slowing);
      gl.uniform1f(uniform('leastSize'), paint.lineFloor);
      gl.drawArrays(gl.POINTS, 0, lines.count);

      // All halos before any glow or star, so none covers a neighbor.
      gl.bindVertexArray(stars.array);
      gl.uniform1f(uniform('slowing'), stars.slowing);
      gl.uniform1f(uniform('leastSize'), paint.starFloor);
      for (const part of [1, 2, 3]) {
        gl.uniform1i(uniform('part'), part);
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
