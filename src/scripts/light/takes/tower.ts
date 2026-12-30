/**
 * A concrete office tower at night, for "night shift": heavy walls, windows set deep into them, a few ledges
 * and a blind shaft for the stairs. It's painted as a relief: how bright each spot is in the dark, which way
 * it faces, how far it stands out. So when the light comes by it rakes over the concrete and throws shadows.
 *
 * There's a computer in every window. Its face is drawn here while it's inside.
 */
import type { Plan, Shape } from '../path';
import { UNEASE, type Color, type Renderer } from '../render';
import type { Box, Place } from '../rest';

export const COLUMNS = 7;
export const FLOORS = 15;
export const COMPUTERS = COLUMNS * FLOORS;

/** It's seen a little from its right: how much of what faces right shows, and of what faces the street. */
const TURNED = 0.4;
const FRONT = 0.917;
/** How far out the light flies in front of the wall, in floors. */
const ALOFT = 1.35;
/** What a step of the depth channel is, in floors. */
const DEPTH = 1 / 64;

const VERTEX = `#version 300 es
uniform vec4 uBox;
uniform vec3 uView;
uniform float uDensity;
out vec2 vAt;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vAt = uBox.xy + corner * uBox.zw;
  vec2 origin = floor((uBox.xy - vec2(0., uView.z)) * uDensity + .5) / uDensity;
  vec2 screen = (origin + corner * uBox.zw) / uView.xy;
  gl_Position = vec4(screen.x * 2. - 1., 1. - screen.y * 2., 0., 1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uStone; // how bright it is at night, how far it faces right, how far it stands out, and which window it's in
uniform sampler2D uRooms; // two for each window: its glow, how open the eyes are and where they look; how far down it is, how happy, and if there's a lamp on
uniform vec4 uBox;
uniform vec2 uSize;       // of the picture, in pixels
uniform float uFoot, uPitch, uReach, uClock, uShine, uDensity, uFloor;
uniform int uCount;
uniform vec4 uPass[64];
uniform vec4 uGrid;       // the middle of the first window, and from one to the next
uniform vec2 uOver;       // the top floors stand out: how many, and how far left that puts them
uniform vec2 uPane;       // a window's size
uniform vec3 uColor, uHot, uLight;
uniform float uPool;      // how far the light reaches along the wall
uniform vec3 uOpen[5];    // windows someone leans out of: where, and how much of their light gets out
in vec2 vAt;
out vec4 color;
${UNEASE}
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
vec4 stone(vec2 at) {
  ivec2 px = ivec2(clamp((at - uBox.xy) / uBox.zw * uSize, vec2(0.), uSize - 1.));
  return texelFetch(uStone, px, 0);
}
float outBy(vec4 s) { return (s.b * 255. - 128.) * ${DEPTH.toFixed(5)} * uFloor; }
float box(vec2 p, vec2 half_, float r) {
  vec2 q = abs(p) - half_ + r;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
}
/** Glass takes little light. */
float bareOf(float glass) { return mix(1., .1, glass); }
void main() {
  float row = floor((uFoot - vAt.y) / uPitch);
  float mid = uFoot - (row + .5) * uPitch;
  int i = clamp(int((row + .5) * uPitch / uReach), 0, uCount - 1);
  float old = since(uPass[i], uClock, vAt.x);
  if (old < 0.) discard;
  vec2 at = vec2(vAt.x, mid);
  vec4 here = stone(at);
  if (here.r < .004) discard;
  int id = int(here.a * 255. + .5) - 1;
  float glass = id >= 0 ? 1. : 0.;
  float across = abs(fract((uFoot - vAt.y) / uPitch) - .5) * 2.;
  float bead = 1. - .9 * smoothstep(.42, .72, across);
  float aa = .6 / uDensity;

  // Cast in wooden boards, which it still shows.
  float board = floor(row / 3.);
  float plank = floor((vAt.x + hash(board) * 90.) / (uFloor * 1.9));
  float tone = here.r * (1. + (1. - glass) * (.2 * hash(board * 31. + plank * 7.) - .1));

  // The light in front of the wall, and what's in its way.
  vec2 to = uLight.xy - at;
  float far = length(to);
  float high = ${ALOFT.toFixed(2)} * uFloor;
  float pool = uLight.z * exp(-far * far / (uPool * uPool));
  float lit = 0.;
  if (pool > .004) {
    float deep = outBy(here);
    vec3 faces = normalize(vec3(here.g, 0., 1.02 - here.g));
    vec3 way = normalize(vec3(to, high - deep));
    float facing = max(0., dot(faces, way));
    vec2 u = to / max(far, .001);
    float rise = (high - deep) / max(far, 1.);
    float open = 1.;
    for (int k = 1; k <= 18; k++) {
      float go = float(k) * uFloor * .062;
      if (go > far) break;
      open = min(open, 1. - smoothstep(0., .07 * uFloor, outBy(stone(at + u * go)) - deep - rise * go));
    }
    lit = pool * (.18 + .82 * facing) * open;
  }

  // Around an open window the wall catches some of what's on inside.
  float spill = 0.;
  for (int k = 0; k < 5; k++) {
    if (uOpen[k].z <= 0.) continue;
    float off = max(0., box(at - uOpen[k].xy, uPane * vec2(.72, .8), uFloor * .2));
    spill = max(spill, uOpen[k].z * exp(-off / (uFloor * .42)));
  }
  tone += spill * (.1 + .9 * here.r) * bareOf(glass);

  float heat = exp(-old / .26);
  float fresh = 1. + 1.5 * exp(-old / .7);
  float bare = bareOf(glass);
  vec3 c = uColor * tone * fresh;
  c += mix(uColor, uHot, .5) * lit * 1.15 * bare * (.55 + here.r);
  c = mix(c, uHot * (.35 + here.r) * bare, smoothstep(.03, .7, heat));
  c *= bead;

  if (id >= 0) {
    // The computer in it: a screen in its case, on a foot.
    int column = id % ${COLUMNS}, floor_ = id / ${COLUMNS};
    vec4 room = texelFetch(uRooms, ivec2(column * 2, floor_), 0);
    vec4 mood = texelFetch(uRooms, ivec2(column * 2 + 1, floor_), 0);
    vec2 middle = uGrid.xy + vec2(column, floor_) * uGrid.zw;
    if (float(floor_) < uOver.x) middle.x -= uOver.y;
    float glow = room.r;
    // Ducking, it's behind the sill.
    float down = uPane.y * (.06 + mood.r);
    vec2 q = at - middle - vec2(0., down);
    vec2 size = vec2(uPane.x * .4, uPane.y * .4);
    float rim = uPane.y * .1;
    float body = 1. - smoothstep(-aa, aa, box(q, size, uPane.y * .16));
    float screen = 1. - smoothstep(-aa, aa, box(q + vec2(0., rim * .4), size - vec2(rim * 1.25, rim * 1.5), uPane.y * .08));
    float seen = max(glow, max(.13, lit * .8));
    c = max(c, uColor * bead * ((.16 + .3 * mood.b) * glow + body * (1. - screen) * seen * .85));
    // Its eyes are whole, not rows.
    vec2 looks = (room.ba * 2. - 1.) * vec2(uPane.x * .1, uPane.y * .06) * room.g;
    vec2 e = vec2(vAt.x, vAt.y) - middle - vec2(0., down - uPane.y * .03) - looks;
    float apart = uPane.x * .125;
    float open = room.g;
    vec2 eye = vec2(mix(uPane.x * .066, uPane.x * .055, open), mix(uPane.y * .026, uPane.y * .17, open));
    e.x = abs(e.x) - apart;
    // Happy ones are arcs.
    if (mood.g > .5) { e.y -= e.x * e.x / uPane.x * 1.7 - uPane.y * .04; eye = vec2(uPane.x * .085, uPane.y * .04); }
    float d = box(e, eye, min(eye.x, eye.y));
    float bright = max(glow, lit * .55) * smoothstep(0., .1, max(glow, lit));
    c = max(c, mix(uColor, vec3(1.), .8) * (1. - smoothstep(-aa, aa, d)) * bright);
  }
  color = vec4(c * uShine, 1.);
}`;

export interface Tower extends Shape {
  /** How high a floor is, and how far it is from one window to the next, in page px. */
  floor: number;
  bay: number;
  pitch: number;
  left: number;
  right: number;
  foot: number;
  /** The glass of every window, from the top left. */
  windows: Box[];
}

export interface TowerLook {
  clock: number;
  color: Color;
  shine: number;
  /**
   * Eight bytes a window: its glow, how open the eyes are and where they look, then how far below the sill
   * it is, whether it's happy, whether there's a lamp on, and nothing.
   */
  rooms: Uint8Array;
  /** The windows someone leans out of, and how far. */
  open: { id: number; by: number }[];
}

export function createTower(renderer: Renderer) {
  const { gl } = renderer;
  let shader: ReturnType<typeof renderer.program> | undefined;
  let texture: WebGLTexture | null = null;
  let rooms: WebGLTexture | null = null;
  let made: Tower | undefined;
  let picture = { x: 0, y: 0, width: 1, height: 1, columns: 1, rows: 1 };
  let grid: [number, number, number, number] = [0, 0, 1, 1];
  let over = 0;
  let pane: [number, number] = [1, 1];

  /** Paints it into a room on the page: standing on its floor, in its middle or at its left. */
  function paint(room: Box, density: number, fine: number, middle: boolean) {
    const snap = (value: number) => Math.round(value * density) / density;
    const pitch = Math.max(1, Math.round(fine * density)) / density;
    // In floors: the hall under it, its floors, its parapet, and what sticks up above that.
    const [HALL, PARAPET, ABOVE] = [1.25, 0.6, 0.85];
    const each = Math.floor(
      (room.bottom - room.top) / (HALL + FLOORS + PARAPET + ABOVE) / pitch,
    );
    const floor = each * pitch;
    const rows = (floors: number) => Math.round(floors * each) * pitch;
    const shaft = snap(floor * 1.2);
    const gap = snap(floor * 0.3);
    const side = snap(floor * 1.05);
    const lip = floor * 0.3;
    const rest = shaft + gap + side + lip * 1.4;
    const bay = snap(
      Math.min(floor * 1.32, (room.right - room.left - rest) / COLUMNS),
    );
    const wide = bay * COLUMNS;
    const whole = wide + rest;
    const foot = snap(room.bottom);
    const left = snap(
      middle ? (room.left + room.right - whole) / 2 : room.left,
    );
    const front = left + shaft + gap;
    const corner = front + wide;
    const right = corner + side;
    const hall = foot - rows(HALL);
    const roof = hall - floor * FLOORS;
    const crown = roof - rows(PARAPET);
    const top = crown - rows(ABOVE);

    const edge = 4 * pitch;
    const x = left - edge;
    const y = foot - Math.ceil((foot - top + edge) / pitch) * pitch;
    const columns = Math.ceil((right + lip + edge - x) * density);
    const lines = Math.round((foot + 2 * pitch - y) * density);
    const on = document
      .createElement('canvas')
      .getContext('2d', { willReadFrequently: true });
    if (!on) return;
    on.canvas.width = columns;
    on.canvas.height = lines;
    on.setTransform(density, 0, 0, density, -x * density, -y * density);
    on.fillStyle = 'rgb(0 0 0)';
    on.fillRect(x, y, columns, lines);

    /** How bright, how far it faces right, and how far it stands out (in floors). */
    const stone = (tone: number, faces: number, out: number) =>
      `rgb(${Math.round(tone * 255)} ${Math.round(faces * 255)} ${Math.round(128 + out / DEPTH)})`;
    const slab = (
      from: number,
      high: number,
      to: number,
      low: number,
      tone: number,
      faces = 0,
      out = 0,
    ) => {
      on.fillStyle = stone(tone, faces, out);
      on.fillRect(
        snap(from),
        snap(high),
        snap(to) - snap(from),
        snap(low) - snap(high),
      );
    };
    /** Darkens what's there already, from `high` down to nothing at `low`. */
    const shadow = (
      from: number,
      high: number,
      to: number,
      low: number,
      dark: number,
    ) => {
      const fade = on.createLinearGradient(0, high, 0, low);
      const by = (part: number) =>
        `rgb(${Math.round(255 * (1 - part))} 255 255)`;
      fade.addColorStop(0, by(dark));
      fade.addColorStop(0.45, by(dark * 0.75));
      fade.addColorStop(1, by(0));
      on.globalCompositeOperation = 'multiply';
      on.fillStyle = fade;
      on.fillRect(from, high, to - from, low - high);
      on.globalCompositeOperation = 'source-over';
    };
    /** A slab that runs around the building and stands out by `lip`. */
    const ledge = (high: number, low: number, tone: number, by = lip) => {
      const start = front - by * (TURNED + FRONT);
      const turn = corner + by * (FRONT - TURNED);
      const end = right + by * FRONT;
      slab(start, high, turn, low, tone, 0, by / floor);
      slab(turn, high, end, low, tone * 0.46, 1, 0);
      // Its top edge catches what light there is.
      slab(start, high, turn, high + pitch, tone * 1.45, 0, by / floor);
      slab(turn, high, end, high + pitch, tone * 0.7, 1, 0);
      return { start, turn, end };
    };

    // The shaft, blind but for one slit, and higher than everything else.
    slab(left, top, left + shaft, foot, 0.33);
    slab(left + shaft, top, front + floor, foot, 0.12, 1, -0.3);
    slab(left, top, left + shaft, top + pitch, 0.6);
    const slit = left + shaft * 0.56;
    slab(slit, top + floor, slit + floor * 0.2, foot - floor, 0.03, 0, -0.5);
    slab(slit, top + floor, slit + floor * 0.07, foot - floor, 0.13, 1, -0.2);
    for (let at = hall; at > top + floor; at -= floor)
      slab(slit, at - pitch, slit + floor * 0.2, at, 0.26);
    // Bridges over to it, on every third floor.
    for (let k = 2; k < FLOORS; k += 3) {
      const low = hall - k * floor;
      slab(left + shaft, low - floor * 0.62, front, low, 0.25, 0, -0.12);
      slab(left + shaft, low - floor * 0.62, front, low - floor * 0.5, 0.42);
      shadow(left + shaft, low, front, low + floor * 0.4, 0.7);
    }

    // A plant room on the roof, set back.
    const plant = front + wide * 0.42;
    slab(plant, crown - floor * 0.62, corner - wide * 0.14, crown, 0.22, 0, -1);
    slab(
      corner - wide * 0.14,
      crown - floor * 0.62,
      corner - wide * 0.14 + side * 0.6,
      crown,
      0.1,
      1,
      -1.2,
    );

    // The block: the wall to the street, and the one around the corner.
    slab(front, crown, corner, hall, 0.36);
    slab(corner, crown, right, hall, 0.15, 1, -0.1);

    // The hall under it is open, on four heavy feet.
    slab(front, hall, right, foot, 0.028, 0, -1.4);
    for (let k = 0; k < 4; k++) {
      const at = front + (k * (wide - floor * 0.95)) / 3;
      on.fillStyle = stone(0.34, 0, 0);
      on.beginPath();
      on.moveTo(at, hall);
      on.lineTo(at + floor * 0.95, hall);
      on.lineTo(at + floor * 0.72, foot);
      on.lineTo(at + floor * 0.23, foot);
      on.fill();
      on.fillStyle = stone(0.12, 1, -0.1);
      on.beginPath();
      on.moveTo(at + floor * 0.95, hall);
      on.lineTo(at + floor * 1.3, hall);
      on.lineTo(at + floor * 1.0, foot);
      on.lineTo(at + floor * 0.72, foot);
      on.fill();
    }

    // The top floors stand out over the rest.
    const TOP = 3;
    const lower = roof + floor * TOP;
    {
      const start = front - lip * (TURNED + FRONT);
      const turn = corner + lip * (FRONT - TURNED);
      const end = right + lip * FRONT;
      slab(start, crown, turn, lower, 0.38, 0, 0.3);
      slab(turn, crown, end, lower, 0.17, 1, 0.1);
      slab(start, crown, turn, crown + pitch, 0.62, 0, 0.3);
      slab(turn, crown, end, crown + pitch, 0.3, 1, 0.1);
      slab(start, lower - pitch, turn, lower, 0.5, 0, 0.3);
      shadow(front, lower, right, lower + floor * 0.55, 0.8);
    }
    over = lip * TURNED;

    // Windows, set deep: from here what shows is the wall's thickness on their left.
    const deep = 0.46;
    const [openWide, openTall] = [bay * 0.72, rows(0.64)];
    const above = rows(0.2);
    const windows: Box[] = [];
    for (let level = 0; level < FLOORS; level++)
      for (let column = 0; column < COLUMNS; column++) {
        const shift = level < TOP ? over : 0;
        const out = level < TOP ? 0.3 : 0;
        const from = snap(front + column * bay + (bay - openWide) / 2 - shift);
        const high = snap(roof + level * floor + above);
        const to = snap(from + openWide);
        const low = high + openTall;
        const thick = snap(floor * deep * TURNED);
        slab(from, high, to, low, 0.03, 0, out - deep);
        slab(from, high, from + thick, low, 0.17, 1, out - deep * 0.5);
        shadow(from, high, from + thick, high + openTall * 0.7, 0.85);
        // The sill sticks out a little.
        slab(from - pitch, low, to + pitch, low + pitch, 0.62, 0, out + 0.1);
        shadow(from, low + pitch, to, low + 3 * pitch, 0.4);
        windows.push({ left: from + thick, right: to, top: high, bottom: low });
      }

    // Ledges, and their shadows.
    for (const [level, thick] of [
      [0, 4],
      [5, 3],
    ]) {
      const low = hall - level * floor;
      const { start, end } = ledge(low - thick * pitch, low, 0.44);
      shadow(
        Math.max(front, start),
        low,
        Math.min(right, end),
        low + floor * 0.5,
        0.8,
      );
    }
    // The street.
    slab(left - edge, foot, right + lip, foot + pitch, 0.3, 0, 0.4);

    const { data } = on.getImageData(0, 0, columns, lines);
    for (let k = 3; k < data.length; k += 4) data[k] = 0;
    windows.forEach((box, id) => {
      const [a, b] = [box.left, box.right].map((v) =>
        Math.round((v - x) * density),
      );
      const [c, d] = [box.top, box.bottom].map((v) =>
        Math.round((v - y) * density),
      );
      for (let line = c; line < d; line++)
        for (let k = a; k < b; k++) data[(line * columns + k) * 4 + 3] = id + 1;
    });
    texture ??= gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      columns,
      lines,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(data.buffer),
    );
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, filter, gl.NEAREST);
    picture = {
      x,
      y,
      width: columns / density,
      height: lines / density,
      columns,
      rows: lines,
    };
    // The top floors' own windows are further left, so the others say where the grid is.
    const first = windows[0];
    pane = [first.right - first.left, first.bottom - first.top];
    grid = [
      (first.left + first.right) / 2 + over,
      (first.top + first.bottom) / 2,
      bay,
      floor,
    ];
    made = {
      floor,
      bay,
      pitch,
      left,
      right: right + lip * FRONT,
      foot: foot + pitch,
      top,
      bottom: foot + pitch,
      windows,
      ink: () => [left - edge, right + lip * FRONT],
    };
    return made;
  }

  function middle(id: number): Place {
    const box = made?.windows[id];
    if (!box) return { x: 0, y: 0 };
    return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
  }

  return {
    paint,
    get made() {
      return made;
    },
    middle,
    draw(plan: Plan, look: TowerLook) {
      if (!made || look.clock < 0) return;
      shader ??= renderer.program(VERTEX, FRAGMENT);
      shader.use();
      const { at } = shader;
      gl.activeTexture(gl.TEXTURE1);
      rooms ??= gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, rooms);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        COLUMNS * 2,
        FLOORS,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        look.rooms,
      );
      for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, filter, gl.NEAREST);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(at('uStone'), 0);
      gl.uniform1i(at('uRooms'), 1);
      const { x, y, width, height, columns, rows } = picture;
      gl.uniform4f(at('uBox'), x, y, width, height);
      gl.uniform2f(at('uSize'), columns, rows);
      gl.uniform1f(at('uFoot'), plan.foot);
      gl.uniform1f(at('uPitch'), made.pitch);
      gl.uniform1f(at('uReach'), plan.reach);
      gl.uniform1i(at('uCount'), plan.passes.length);
      const passes = new Float32Array(64 * 4);
      plan.passes.slice(0, 64).forEach((pass, i) => {
        passes.set([pass.at, pass.lasts, pass.from, pass.to], i * 4);
      });
      gl.uniform4fv(at('uPass'), passes);
      gl.uniform1f(at('uClock'), look.clock);
      gl.uniform1f(at('uShine'), look.shine);
      gl.uniform1f(at('uFloor'), made.floor);
      gl.uniform4f(at('uGrid'), ...grid);
      gl.uniform2f(at('uOver'), 3, over);
      gl.uniform2f(at('uPane'), ...pane);
      gl.uniform3f(at('uColor'), ...look.color);
      gl.uniform3f(at('uHot'), ...renderer.hot);
      gl.uniform3f(at('uLight'), ...renderer.lightAt());
      gl.uniform1f(at('uPool'), made.floor * 2.6);
      const open = new Float32Array(15);
      look.open.slice(0, 5).forEach(({ id, by }, i) => {
        const { x, y } = middle(id);
        open.set([x, y, by], i * 3);
      });
      gl.uniform3fv(at('uOpen'), open);
      renderer.quad(at);
    },
  };
}
