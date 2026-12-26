import { Group, Vector2, Vector4 } from 'three';
import { STEPS, stop, WAITING } from '../../../lib/two-sided-loop';
import { matter, Numbers, type Caster } from './light';
import { declare, linear, meshOf, type Machine, type Making } from './machine';
import {
  arc,
  circle,
  corners,
  knurled,
  Pile,
  polar,
  rect,
  slot,
  TURN,
  type Point,
} from './shape';

const STEP = TURN / STEPS;
/** From the driver's axle down to the wheel's. */
const DOWN = (-15 * Math.PI) / 180;
/** Where the current number is read, around the wheel's axle. */
const READ = (105 * Math.PI) / 180;

export interface LoopState {
  /** Half turns of the driver, steps of the wheel, and how far the catch is out, in design units. */
  halfTurns: number;
  steps: number;
  out: number;
}

/** A Geneva wheel, and the rim of the driver that holds it between two steps. */
function geneva(apart: number, pin: number) {
  const reach = apart * Math.sin(STEP / 2);
  const tips = apart * Math.cos(STEP / 2);
  const hold = reach - pin * 3.2;
  const wide = pin * 1.064;
  const deep = apart - reach - pin * 1.16;
  const flare = pin * 0.26;
  const end = Math.sqrt(tips ** 2 - wide ** 2);
  const wheel: Point[] = [];
  for (let k = 0; k < STEPS; k++) {
    const axis = k * STEP;
    const [c, s] = polar(1, axis);
    const at = (along: number, across: number): Point => [
      c * along - s * across,
      s * along + c * across,
    ];
    wheel.push(
      at(end, -wide - flare),
      at(end - flare, -wide),
      ...arc(0, 0, wide, Math.PI * 1.5, Math.PI / 2).map(([x, y]) =>
        at(deep + wide + x, y),
      ),
      at(end - flare, wide),
      at(end, wide + flare),
    );
    const from = Math.asin((wide + flare) / tips);
    const to = STEP - from;
    for (let i = 1; i < 44; i++) {
      const angle = from + ((to - from) * i) / 44;
      const off = angle - STEP / 2;
      const inside = hold ** 2 - (apart * Math.sin(off)) ** 2;
      const near =
        inside > 0
          ? Math.min(tips, apart * Math.cos(off) - Math.sqrt(inside))
          : tips;
      wheel.push(polar(near, axis + angle));
    }
  }
  // Two pegs, so two stretches of the rim are cut away for the wheel's arms to pass.
  const rim: Point[] = [];
  const around = 220;
  const edge = hold - pin * 0.09;
  for (let i = 0; i < around; i++) {
    const angle = (i * TURN) / around;
    const across = apart * Math.abs(Math.sin(angle));
    const clear = tips + pin * 0.16;
    const cut =
      across < clear
        ? apart * Math.abs(Math.cos(angle)) -
          Math.sqrt(clear ** 2 - across ** 2)
        : edge;
    rim.push(polar(Math.min(edge, Math.max(cut, pin * 1.6)), angle));
  }
  return {
    wheel,
    rim,
    reach,
    tips,
    hold: edge,
    clear: tips + pin * 0.16,
    wide,
    deep,
  };
}

/** The black disc: one deep notch where the task waits, and a shallow one for every other step. */
function notched(size: number, deepAt: number) {
  const count = 480;
  const radius = stop.radius * size;
  return Array.from({ length: count }, (_, i): Point => {
    const angle = (i * TURN) / count;
    let r = radius;
    for (let k = 0; k < STEPS; k++) {
      const off = Math.atan2(
        Math.sin(angle - deepAt - k * STEP),
        Math.cos(angle - deepAt - k * STEP),
      );
      const { depth, half } = k ? stop.shallow : stop.deep;
      const in_ = 1 - ((Math.abs(off) * stop.radius) / half) ** 4;
      r = Math.min(r, radius - depth * size * Math.max(0, in_));
    }
    return polar(r, angle);
  });
}

export function makeLoop({
  design,
  palette,
  grain,
  shared,
}: Making): Machine<LoopState> {
  const { width: W, height: H, thickness: T, reading, eye } = design;
  const wide = W > H;
  /** The whole machine is drawn once; a phone's is half the size. */
  const size = wide ? 1 : 0.5;
  const u = (value: number) => value * size;
  const at = (left: number, top: number): Point => [left - W / 2, H / 2 - top];

  const pin = u(9.5);
  const apart = u(284);
  const G = geneva(apart, pin);
  // On a phone its axle is the headline's full stop, and both are lower on a longer screen.
  const driver = wide
    ? ([-398, -44.5] as Point)
    : at(43, 300 + 0.4 * (H - 590));
  const wheel: Point = [
    driver[0] + apart * Math.cos(DOWN),
    driver[1] + apart * Math.sin(DOWN),
  ];
  const rim = wide ? W / 2 + driver[0] + 28 : 147;
  const ring = u(129);
  const face = u(29);
  const deepAt = STEP * (WAITING + 0.5) - (DOWN + Math.PI);

  const numbers = new Numbers();
  const n = numbers.of;
  const D = n(...driver);
  const S = n(...wheel);
  /** Angles of the driver and the wheel, how far the catch is out, and how far down the strip is. */
  const live = new Vector4();

  // ---- the driver: the reader's scrolling turns it, by an edge that shows on both sides ----
  const crank = new Pile()
    .add({
      outline: knurled(rim, wide ? 156 : 92, wide ? 3.6 : 2.8),
      from: u(11),
      to: u(20),
      color: palette.mustard,
      caster: 1,
      under: true,
    })
    .add({
      outline: G.rim,
      from: u(20),
      to: u(30),
      color: palette.ochre,
      caster: 2,
      chamfer: u(0.8),
    });
  for (const way of [1, -1])
    crank
      .add({
        outline: circle(pin, way * G.reach),
        from: u(20),
        to: u(33),
        color: palette.ochre,
        caster: 3,
        chamfer: u(1.4),
      })
      .pin(way * G.reach, 0, u(31.5), pin * 0.99, u(3.4));
  crank.pin(0, 0, u(30), u(9.5), u(6));

  // ---- the wheel with its six stops ----
  const star = new Pile().add({
    outline: G.wheel,
    from: u(21),
    to: u(30),
    color: palette.signal,
    caster: 4,
    chamfer: u(0.8),
  });
  for (let k = 0; k < STEPS; k++) {
    const [x, y] = polar(ring, (k - 0.5) * STEP);
    star.add({
      outline: circle(face, x, y),
      from: u(29.4),
      to: u(31.8),
      color: palette.cotton,
      caster: 5,
      chamfer: u(0.5),
    });
  }
  star
    .add({
      outline: notched(size, deepAt),
      from: u(31),
      to: u(37),
      color: palette.ink,
      caster: 6,
      chamfer: u(0.8),
    })
    .pin(0, 0, u(37), u(10), u(6));

  // ---- the catch: a slide on two pins, with the handle a person pulls ----
  const go = u(stop.deep.depth);
  const nose = wheel[0] + u(stop.radius) - go + u(1);
  const pins = new Pile();
  const casters: Caster[] = [];
  const handle = { x: 0, y: 0, width: 0, height: 0 };
  let slide: Point[];
  const slots: Point[][] = [];
  let latch: string;
  const y = wheel[1];
  if (wide) {
    const x = wheel[0] + 234;
    const top = H / 2 + 3;
    const pinX = x + 8;
    const heights = [wheel[1] + 166, H / 2 - 112];
    const [left, right] = [pinX - go - 17, pinX + 17];
    const eyes = (h: number): [number, number, number][] => [
      [x + 17, h - 27, 8],
      [right, h - 18, 9],
      [right, h + 18, 9],
      [x + 17, h + 27, 8],
    ];
    const back = (h: number): [number, number, number][] => [
      [x - 17, h + 32, 10],
      [left, h + 18, 11],
      [left, h - 18, 11],
      [x - 17, h - 32, 10],
    ];
    slide = corners([
      [nose, y - 5, 3],
      [nose + 30, y - 11],
      [x + 17, y - 16, 17],
      ...eyes(heights[0]),
      ...eyes(heights[1]),
      [x + 17, top - 48, 10],
      [x + 62, top - 48, 8],
      [x + 62, top, 8],
      [x - 62, top, 8],
      [x - 62, top - 48, 8],
      [x - 17, top - 48, 10],
      ...back(heights[1]),
      ...back(heights[0]),
      [x - 17, y + 13, 34],
      [nose + 30, y + 11],
      [nose, y + 5, 3],
    ]);
    for (const h of heights) {
      slots.push(slot([pinX - go, h], [pinX, h], 6.5));
      pins.pin(pinX, h, 37, 10, 6);
    }
    Object.assign(handle, { x, y: top - 24, width: 124, height: 48 });
    const arm = `box(q, ${n((nose + x + 17) / 2, y - 1.5)}, ${n((x + 17 - nose) / 2, 13)}, 5.)`;
    const post = `box(q, ${n(x, (top + y - 16) / 2)}, ${n(17, (top - y + 16) / 2)}, 6.)`;
    const grip = `box(q, ${n(x, top - 24)}, ${n(62, 24)}, 8.)`;
    const eyelets = `box(vec2(q.x, abs(q.y - ${n((heights[0] + heights[1]) / 2)})), ${n((left + right) / 2, (heights[1] - heights[0]) / 2)}, ${n((right - left) / 2, 22)}, 11.)`;
    latch = `min(min(${arm}, ${post}), min(${grip}, ${eyelets}))`;
  } else {
    const right = W / 2 + 1;
    const long = 78;
    const grip = right - long;
    slide = corners([
      [nose, y - 3, 1.5],
      [nose + 14, y - 7],
      [nose + 24, y - 13, 6],
      [grip, y - 13, 6],
      [grip, y - 22, 7],
      [right, y - 22, 7],
      [right, y + 22, 7],
      [grip, y + 22, 7],
      [grip, y + 13, 6],
      [nose + 24, y + 13, 6],
      [nose + 14, y + 7],
      [nose, y + 3, 1.5],
    ]);
    const pinX = grip - 9;
    slots.push(slot([pinX - go, y], [pinX, y], 4));
    pins.pin(pinX, y, u(37), 6, 4);
    Object.assign(handle, { x: right - long / 2, y, width: long, height: 44 });
    latch = `min(box(q, ${n((nose + grip) / 2 + 6, y)}, ${n((grip - nose) / 2, 11)}, 5.), box(q, ${n(right - long / 2, y)}, ${n(long / 2, 22)}, 7.))`;
  }
  const lever = new Pile().add({
    outline: slide,
    holes: slots,
    from: u(31),
    to: u(37),
    color: palette.pine,
    caster: 7,
  });

  // ---- a loop round the current number, and its name ----
  const read: Point = [
    wheel[0] + ring * Math.cos(READ),
    wheel[1] + ring * Math.sin(READ),
  ];
  // It is higher than the number, so it stands a little toward the eye to look centered on it.
  const raise = u(14) / (eye.distance - u(46));
  const sign: Point = [
    read[0] + (eye.x - read[0]) * raise,
    read[1] + (eye.y - read[1]) * raise,
  ];
  const loop = u(41);
  const plate = wide
    ? { width: 196, height: 42, up: 82, stem: 9, knob: 11, over: 32 }
    : { width: 160, height: 30, up: 45, stem: 6, knob: 7, over: 15 };
  const half = plate.width / 2;
  const [low, high] = [
    plate.up - plate.height / 2,
    plate.up + plate.height / 2,
  ];
  const opens = Math.asin(plate.stem / loop);
  const pointer = new Pile()
    .add({
      outline: [
        ...arc(0, 0, loop, Math.PI / 2 + opens, Math.PI / 2 - opens + TURN),
        ...corners([
          [plate.stem, low],
          [half, low, 5],
          [half, high, 5],
          [plate.knob, high],
        ]),
        ...arc(0, high + plate.over, plate.knob, 0, Math.PI),
        ...corners([
          [-plate.knob, high],
          [-half, high, 5],
          [-half, low, 5],
          [-plate.stem, low],
        ]),
      ],
      holes: [circle(u(32.5))],
      from: u(41),
      to: u(46),
      color: palette.cotton,
      caster: 8,
    })
    .pin(0, high + plate.over, u(46), plate.knob * 0.56, wide ? 4 : 2.6);

  // ---- the same six steps, as the lines of code that set them ----
  const card = wide
    ? { left: 150, bottom: -H / 2 + 44, width: W / 2 - 194, height: 518 }
    : { left: 14 - W / 2, bottom: 14 - H / 2, width: W - 28, height: 118 };
  const paper = new Pile().add({
    outline: rect(card.left, card.bottom, card.width, card.height, 3),
    from: 6.8,
    to: reading,
    color: palette.cotton,
    caster: 9,
    chamfer: 0.5,
  });
  const strip = new Pile();
  const row = 82;
  const first = card.bottom + card.height - 13 - row / 2;
  if (wide)
    strip.add({
      outline: corners([
        [card.left + card.width + 10, -row / 2, 2],
        [card.left + card.width + 10, row / 2, 2],
        [card.left - 6, row / 2],
        [card.left - 24, 0, 2],
        [card.left - 6, -row / 2],
      ]),
      from: 7.6,
      to: reading + 0.2,
      color: palette.mark,
      caster: 10,
      chamfer: 0.3,
    });

  const height = (value: number) => u(value).toFixed(2);
  casters.push(
    {
      name: 'wheelEdge',
      distance: `disc(p, ${D}, ${n(rim - 1.6)})`,
      middle: D,
      from: height(11),
      to: height(20),
      tint: linear(palette.mustard),
    },
    {
      name: 'rim',
      distance: `held(turn(p - ${D}, live.x))`,
      middle: D,
      from: height(20),
      to: height(30),
      tint: linear(palette.ochre),
    },
    {
      name: 'pegs',
      distance: `disc(vec2(abs(turn(p - ${D}, live.x).x), turn(p - ${D}, live.x).y), vec2(${n(G.reach)}, 0.), ${n(pin)})`,
      middle: D,
      from: height(20),
      to: height(34),
      tint: linear(palette.ochre),
    },
    {
      name: 'star',
      distance: `geneva(turn(p - ${S}, live.y))`,
      middle: S,
      from: height(21),
      to: height(30),
      tint: linear(palette.signal),
    },
    {
      name: 'faces',
      distance: `disc(sixth(turn(p - ${S}, live.y)), ${n(...polar(ring, STEP / 2))}, ${n(face)})`,
      middle: S,
      from: height(29.4),
      to: height(31.8),
      tint: linear(palette.cotton),
    },
    {
      name: 'stop_',
      distance: `disc(p, ${S}, ${n(u(stop.radius) - 0.4)})`,
      middle: S,
      from: height(31),
      to: height(37),
      tint: linear(palette.ink),
    },
    {
      name: 'latch',
      distance: `latched(p - vec2(live.z, 0.))`,
      middle: n(handle.x, (handle.y + y) / 2),
      from: height(31),
      to: height(37),
      tint: linear(palette.pine),
    },
    {
      name: 'sign_',
      distance: `named(p - ${n(...sign)})`,
      middle: n(sign[0], sign[1] + plate.up / 2),
      from: height(41),
      to: height(46),
      tint: linear(palette.cotton),
    },
    {
      name: 'card',
      distance: `box(p, ${n(card.left + card.width / 2, card.bottom + card.height / 2)}, ${n(card.width / 2, card.height / 2)}, 3.)`,
      middle: n(card.left + card.width / 2, card.bottom + card.height / 2),
      from: '6.8',
      to: reading.toFixed(2),
      tint: linear(palette.cotton),
    },
    {
      name: 'strip',
      distance: wide
        ? `box(p, vec2(${n(card.left + card.width / 2 - 1)}, live.w), ${n(card.width / 2 + 11, row / 2)}, 2.)`
        : '1e3',
      middle: wide ? `vec2(${n(card.left)}, live.w)` : 'vec2(0.)',
      from: '7.6',
      to: (reading + 0.2).toFixed(2),
      tint: linear(palette.mark),
    },
  );
  // The wheel has twelve mirrored parts: a point is folded onto the first of them, between the middle of
  // one slot and the middle of one hollow, and measured there.
  const glsl = `
    uniform vec4 live;
    __N__
    vec2 fold(vec2 p, vec2 across) { return p - 2. * max(dot(p, across), 0.) * across; }
    vec2 sixth(vec2 p) { return fold(abs(p), vec2(-.8660254, .5)); }
    float geneva(vec2 p) {
      p = fold(sixth(p), vec2(-.5, .8660254));
      float cut = bar(p, vec2(${n(G.deep + G.wide)}, 0.), vec2(${n(apart)}, 0.), ${n(G.wide)});
      return max(length(p) - ${n(G.tips)}, -min(cut, disc(p, vec2(.8660254, .5) * ${n(apart)}, ${n(G.hold)})));
    }
    float held(vec2 p) {
      return max(length(p) - ${n(G.hold)}, ${n(G.clear)} - length(vec2(abs(p.x) - ${n(apart)}, p.y)));
    }
    float latched(vec2 q) { return ${latch}; }
    float named(vec2 q) {
      return min(
        min(abs(length(q) - ${n(u(36.8))}) - ${n(u(4.2))}, box(q, vec2(0., ${n(plate.up)}), ${n(half, plate.height / 2)}, 5.)),
        bar(q, vec2(0., ${n(loop)}), vec2(0., ${n(high + plate.over)}), ${n(plate.knob * 0.9)}));
    }`;

  const material = matter(
    shared,
    grain,
    { half: new Vector2(W / 2, H / 2), thickness: T },
    casters,
    { glsl: glsl.replace('__N__', declare(numbers)) },
  );
  material.uniforms.N = { value: numbers.list };
  material.uniforms.live = { value: live };

  const group = new Group();
  const parts = {
    pointer: meshOf(pointer, material, 'pointer'),
    lever: meshOf(lever, material, 'lever'),
    pins: meshOf(pins, material, 'pins'),
    star: meshOf(star, material, 'star'),
    crank: meshOf(crank, material, 'crank'),
    strip: meshOf(strip, material, 'strip'),
    card: meshOf(paper, material, 'card'),
  };
  if (!wide) parts.strip.visible = false;
  group.add(...Object.values(parts));
  parts.pointer.position.set(...sign, 0);
  parts.star.position.set(...wheel, 0);
  parts.crank.position.set(...driver, 0);

  // ---- the end of an axle, for the headline's full stop: the wheel's, or on a phone the driver's ----
  const axle = wide
    ? { x: -wheel[0], y: wheel[1], radius: 50 }
    : { x: -driver[0], y: driver[1], radius: 21.5 };
  const front = T / 2 - 2.5;
  const cap = new Pile()
    .add({
      outline: circle(axle.radius * 0.948),
      holes: [
        Array.from({ length: 6 }, (_, k) =>
          polar(axle.radius * 0.5, ((k + 0.5) * TURN) / 6 + DOWN),
        ),
      ],
      from: front - 11,
      to: front,
      color: [37, 37, 43],
      chamfer: axle.radius * 0.048,
    })
    .add({
      outline: circle(axle.radius + 4),
      from: front - 16,
      to: front - 11,
      color: [10, 10, 13],
      chamfer: 0.4,
    });

  const state: LoopState = { halfTurns: 0, steps: 0, out: 0 };
  const machine: Machine<LoopState> = {
    group,
    material,
    holes: [axle],
    shown: [
      {
        name: 'axle',
        pile: cap,
        move: (mesh) => {
          mesh.position.set(axle.x, axle.y, 0);
          mesh.rotation.z = -(wide ? live.y : live.x);
        },
      },
    ],
    outside: [parts.crank],
    faces: {
      mesh: parts.star,
      ring,
      size: face,
      height: u(31.8),
      turned: DOWN + Math.PI,
    },
    set(next) {
      Object.assign(state, next);
      live.set(
        DOWN + Math.PI * (state.halfTurns + 0.5),
        DOWN + Math.PI - STEP * (state.steps + 0.5),
        u(state.out),
        first - row * state.steps,
      );
      parts.crank.rotation.z = live.x;
      parts.star.rotation.z = live.y;
      parts.lever.position.x = live.z;
      parts.strip.position.y = live.w;
    },
    labels: () => ({
      approve: { x: handle.x + live.z, y: handle.y, height: u(37) },
      pointer: { x: sign[0], y: sign[1] + plate.up, height: u(46) },
    }),
  };
  machine.set(state);
  return machine;
}
