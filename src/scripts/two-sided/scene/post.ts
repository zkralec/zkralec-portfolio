import { Group, Vector2, Vector4 } from 'three';
import { seenOn } from '../../../lib/two-sided-lens';
import { postingAt, postOf, type Posting } from '../../../lib/two-sided-letter';
import { matter, Numbers, type Caster } from './light';
import {
  declare,
  linear,
  meshOf,
  type Machine,
  type Making,
  type Shown,
} from './machine';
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

export interface PostState {
  time: number;
  /** The strip on the lines of code it is at: its middle, up from the slab's, and half its height. */
  strip: { middle: number; half: number };
}

export function makePost({
  design,
  palette,
  grain,
  shared,
}: Making): Machine<PostState> {
  const { width: W, height: H, thickness: T, reading } = design;
  const post = postOf(design);
  const { wide, letter, pitch, belt, flag, box, out, sinks } = post;
  /** From the back's left and top to its own x and y. */
  const at = (left: number, top: number): Point => [left - W / 2, H / 2 - top];
  const u = (value: number) => value * (wide ? 1 : 0.55);

  /** Heights over the plate, lower on a phone, where everything is smaller. */
  const k = wide ? 1 : 0.62;
  const high = (from: number, to: number) => ({ from: from * k, to: to * k });
  const level = {
    wheel: high(3, 9),
    pulley: high(9, 13.5),
    belt: high(9.5, 14.5),
    flag: high(8, 13),
    tray: high(15, 21),
    letter: high(18.5, 20.1),
    lintel: high(27, 32),
    box: high(33, 38),
  };

  const numbers = new Numbers();
  const n = numbers.of;
  /** The letter's middle and its upper end on the back, how far the belt is on, the wheel's angle. */
  const live = new Vector4();
  /** How far the tray is down, the flag's angle, and the strip on the code. */
  const lying = new Vector4();

  // ---- the wheel at the slab's edge, and the belt ----
  const upper = at(belt.x, belt.top);
  const lower = at(belt.x, belt.bottom);
  const run = belt.bottom - belt.top;
  const thick = u(6);
  const teeth = wide ? 64 : 42;
  const deep = wide ? 3.4 : 2.4;
  const eyes = { count: 5, ring: post.wheel * 0.72, radius: post.wheel * 0.15 };
  const spokes = {
    count: 5,
    ring: belt.radius * 0.52,
    radius: belt.radius * 0.17,
  };
  const windows = ({ count, ring, radius }: typeof eyes) =>
    Array.from({ length: count }, (_, i) =>
      circle(radius, ...polar(ring, ((i + 0.5) * TURN) / count)),
    );
  const hub = belt.radius - thick;
  const pulley = (pile: Pile) =>
    pile
      .add({
        outline: circle(hub),
        holes: windows(spokes),
        ...level.pulley,
        color: palette.ochre,
        caster: 3,
      })
      .pin(0, 0, level.pulley.to, u(11), u(6));
  const wheel = pulley(
    new Pile().add({
      outline: knurled(post.wheel + deep * 0.36, teeth, deep),
      holes: windows(eyes),
      ...level.wheel,
      color: palette.mustard,
      caster: 1,
      under: true,
    }),
  );
  const second = pulley(new Pile());
  const loop = new Pile().add({
    outline: slot([0, 0], [0, -run], belt.radius + thick / 2),
    holes: [slot([0, 0], [0, -run], belt.radius - thick)],
    ...level.belt,
    color: palette.ink,
    caster: 2,
  });

  // ---- its pins, in four sets: down the letter's side, around, up the other side and over ----
  const stud = u(4.6);
  const tip = level.letter.to - 0.4;
  const studs = (places: Point[]) => {
    const pile = new Pile();
    for (const [x, y] of places)
      pile
        .add({
          outline: circle(stud * 0.8, x, y),
          from: level.belt.to - 0.4,
          to: tip + 0.6,
          color: palette.ochre,
          caster: 4,
          chamfer: 0,
        })
        .pin(x, y, tip, stud, u(5), 4);
    return pile;
  };
  const along = Array.from({ length: Math.round(run / pitch) }, (_, i) => i);
  const around = Math.round((Math.PI * belt.radius) / pitch);
  const step = Math.PI / around;
  const bend = Array.from({ length: around }, (_, i) =>
    polar(belt.radius, -i * step),
  );
  const sets = {
    down: studs(along.map((i) => [belt.radius, -i * pitch])),
    under: studs(bend),
    up: studs(along.map((i) => [-belt.radius, i * pitch])),
    over: studs(bend.map(([x, y]) => [-x, -y])),
  };

  // ---- the letter ----
  const { width: w, height: h } = letter;
  /** Its edge with the holes, which the back has on its left. */
  const strip = belt.x + belt.radius - (post.x - w / 2);
  const holes = Array.from({ length: Math.round(h / pitch) }, (_, i): Point => [
    strip - w / 2,
    h / 2 - (i + 0.5) * pitch,
  ]);
  const paper = (way: 1 | -1) => ({
    outline: rect(-w / 2, -h / 2, w, h, u(4)),
    holes: holes.map(([x, y]) => circle(stud * 1.3, x * way, y)),
  });
  const stamp = {
    x: w / 2 - u(36),
    y: h / 2 - u(40),
    width: u(38),
    height: u(46),
  };
  /** Its edge has the little bites of a stamp torn off a sheet. */
  const torn = ({ x, y, width, height }: typeof stamp): Point[] => {
    const bite = u(2);
    const side = (length: number) => Math.round(length / (bite * 2.9));
    const edge = ([ax, ay]: Point, [bx, by]: Point, count: number): Point[] => {
      const [dx, dy] = [(bx - ax) / count, (by - ay) / count];
      const length = Math.hypot(dx, dy);
      const [nx, ny] = [-dy / length, dx / length];
      return Array.from({ length: count }, (_, i) =>
        [
          [0.16, 0],
          [0.32, 0.8],
          [0.5, 1.05],
          [0.68, 0.8],
          [0.84, 0],
        ].map(([share, deepness]): Point => [
          ax + dx * (i + share) + nx * bite * deepness,
          ay + dy * (i + share) + ny * bite * deepness,
        ]),
      ).flat();
    };
    const [l, r, b, t] = [
      x - width / 2,
      x + width / 2,
      y - height / 2,
      y + height / 2,
    ];
    return [
      ...edge([l, b], [r, b], side(width)),
      ...edge([r, b], [r, t], side(height)),
      ...edge([r, t], [l, t], side(width)),
      ...edge([l, t], [l, b], side(height)),
    ];
  };
  /** The side of a letter with its stamp on. */
  const stamped = (
    { from, to }: { from: number; to: number },
    caster: number,
  ) =>
    new Pile()
      .add({
        ...paper(1),
        from,
        to,
        color: palette.cotton,
        caster,
        chamfer: 0.4,
      })
      .add({
        outline: torn(stamp),
        from: to - 0.2,
        to: to + 0.7,
        color: palette.cotton,
        caster,
        chamfer: 0.2,
      })
      .add({
        outline: rect(
          stamp.x - stamp.width / 2 + u(5),
          stamp.y - stamp.height / 2 + u(5),
          stamp.width - u(10),
          stamp.height - u(10),
        ),
        from: to + 0.4,
        to: to + 0.9,
        color: palette.pine,
        caster,
        chamfer: 0,
      });

  // ---- where it comes out, and where it goes ----
  const [inner, outer] = [post.x - w / 2, post.x + w / 2];
  const lintel = {
    left: inner - u(18),
    right: outer + u(18),
    top: out - u(15),
    bottom: out + u(10),
  };
  const slit = new Pile()
    .add({
      // The reader looks at the letter from the right, so the slit is a little to the left of it.
      outline: rect(
        ...at(inner - u(20), lintel.bottom + u(5)),
        w + u(18),
        u(20),
        u(2),
      ),
      from: 0,
      to: 0.6,
      color: [30, 29, 34],
      chamfer: 0,
    })
    .add({
      outline: rect(
        ...at(lintel.left, lintel.bottom),
        lintel.right - lintel.left,
        lintel.bottom - lintel.top,
        u(6),
      ),
      ...level.lintel,
      color: palette.plaster,
      caster: 6,
    });
  /**
   * The window from behind, with the next letter in it: that lies under the first one, so from here it is
   * the one to be seen. A phone has no room for it.
   */
  const inset = (by: number) => ({
    left: post.x - post.window.width / 2 + by,
    right: post.x + post.window.width / 2 - by,
    top: post.window.y - post.window.height / 2 + by,
    bottom: post.window.y + post.window.height / 2 - by,
  });
  const [frame, opening] = [inset(0), inset(21)];
  const next = { x: post.x - W / 2, y: H / 2 - post.window.y };
  const lies = { floor: 0.6, letter: { from: 0.6, to: 2.2 }, frame: 6 };
  const filled = ({ left, right, top: t, bottom: b }: typeof frame) =>
    rect(...at(left, b), right - left, b - t, 6);
  if (wide) {
    slit
      .add({
        outline: filled(inset(8)),
        from: 0,
        to: lies.floor,
        color: palette.clay,
        chamfer: 0,
      })
      .add({
        outline: filled(frame),
        holes: [filled(opening)],
        from: 0,
        to: lies.frame,
        color: palette.plaster,
        caster: 12,
      });
    for (const [x, y] of [
      [frame.left + 10.5, frame.top + 10.5],
      [frame.right - 10.5, frame.top + 10.5],
      [frame.left + 10.5, frame.bottom - 10.5],
      [frame.right - 10.5, frame.bottom - 10.5],
    ])
      slit.pin(...at(x, y), lies.frame, 5, 3.4);
  }
  for (const x of [lintel.left + u(12), lintel.right - u(12)])
    slit.pin(
      ...at(x, (lintel.top + lintel.bottom) / 2),
      level.lintel.to,
      u(6),
      u(4),
    );

  const pocket = {
    left: post.x - box.width / 2,
    right: post.x + box.width / 2,
    top: box.top,
    bottom: box.top + box.height,
  };
  const notch = u(26);
  const mouth = at(post.x, pocket.top);
  const bin = new Pile()
    .add({
      outline: [
        ...corners([
          [...at(pocket.left, pocket.top), u(8)],
          [...at(pocket.left, pocket.bottom), u(8)],
          [...at(pocket.right, pocket.bottom), u(8)],
          [...at(pocket.right, pocket.top), u(8)],
        ]),
        ...arc(...mouth, notch, TURN, Math.PI),
      ],
      ...level.box,
      color: palette.clay,
      caster: 7,
    })
    .add({
      outline: rect(
        ...at(pocket.left, pocket.bottom),
        pocket.right - pocket.left,
        u(13),
        u(6),
      ),
      from: 0,
      to: level.box.from,
      color: palette.clay,
      caster: 7,
    });
  for (const x of [pocket.left + u(16), pocket.right - u(16)])
    bin.pin(...at(x, pocket.bottom - u(16)), level.box.to, u(6), u(4));

  // ---- what the letter does there: it pushes a tray down, and that swings the flag up ----
  const pivot = at(flag.x, flag.y);
  const swing = Math.asin(sinks / 2 / flag.arm);
  const rests = post.home + h / 2 - sinks;
  const link = u(4);
  const plate = u(14);
  /** Its left end goes up to the lever's pin, which slides in a slot while it turns. */
  const [near, farther] = [flag.arm * Math.cos(swing), flag.arm];
  const line = pivot[1] + sinks / 2;
  const shelf = H / 2 - rests;
  const end = {
    left: pivot[0] + near - link * 2.3,
    right: pivot[0] + farther + link * 2.3,
  };
  const top = line + link * 2.4;
  const inside = at(post.x + box.width / 2 - u(40), 0)[0];
  const tray = new Pile().add({
    outline: corners(
      line > shelf
        ? [
            [end.left, shelf - plate, u(5)],
            [inside, shelf - plate, u(5)],
            [inside, shelf, u(3)],
            [end.right, shelf, u(3)],
            [end.right, top, u(5)],
            [end.left, top, u(5)],
          ]
        : [
            [end.left, line - link * 2.4, u(5)],
            [end.right, line - link * 2.4, u(5)],
            [end.right, shelf - plate, u(3)],
            [inside, shelf - plate, u(5)],
            [inside, shelf, u(3)],
            [end.left, shelf, u(5)],
          ],
    ),
    holes: [
      slot(
        [pivot[0] + near - 0.4, line],
        [pivot[0] + farther + 0.4, line],
        link + 0.6,
      ),
    ],
    ...level.tray,
    color: palette.ochre,
    caster: 8,
  });
  const cloth = {
    from: flag.length * 0.34,
    to: flag.length,
    half: u(17),
  };
  const signal = new Pile()
    .add({
      outline: slot([0, 0], polar(flag.arm, swing + Math.PI / 2), link * 1.8),
      ...level.flag,
      color: palette.signal,
      caster: 9,
      under: true,
    })
    .add({
      outline: slot([0, 0], [cloth.from + 4, 0], link * 1.5),
      ...level.flag,
      color: palette.signal,
      caster: 9,
      under: true,
    })
    .add({
      // A flag with a notch in its end.
      outline: corners([
        [cloth.from, -cloth.half, u(4)],
        [cloth.to, -cloth.half, u(3)],
        [cloth.to - u(13), 0],
        [cloth.to, cloth.half, u(3)],
        [cloth.from, cloth.half, u(4)],
      ]),
      ...level.flag,
      color: palette.signal,
      caster: 9,
      under: true,
    })
    .add({
      outline: circle(link * 0.8, ...polar(flag.arm, swing + Math.PI / 2)),
      from: level.flag.to - 0.4,
      to: level.tray.to + 0.4,
      color: palette.ochre,
      caster: 9,
      chamfer: 0,
    })
    .pin(...polar(flag.arm, swing + Math.PI / 2), level.tray.to, link, u(4), 9)
    .pin(0, 0, level.flag.to, u(7), u(5));

  // ---- the code ----
  const sheet = wide
    ? { left: 560 - W / 2, bottom: 44 - H / 2, width: 724, height: 258 }
    : { left: 14 - W / 2, bottom: 14 - H / 2, width: W - 28, height: 98 };
  const code = new Pile().add({
    outline: rect(sheet.left, sheet.bottom, sheet.width, sheet.height, 3),
    from: 6.8,
    to: reading,
    color: palette.cotton,
    caster: 10,
    chamfer: 0.5,
  });
  const marked = new Pile();
  if (wide)
    marked.add({
      outline: rect(sheet.left - 14, -1, sheet.width + 24, 2),
      from: 7.6,
      to: reading + 0.2,
      color: palette.mark,
      caster: 11,
      chamfer: 0,
    });

  // ---- what stands in the light ----
  const lit = ({ from, to }: { from: number; to: number }) => ({
    from: from.toFixed(2),
    to: to.toFixed(2),
  });
  const A = n(...upper);
  const B = n(...lower);
  const X = n(post.x - W / 2);
  const P = n(...pivot);
  const eyelets = ({ count, ring, radius }: typeof eyes, centre: string) =>
    `disc(slice(turn(p - ${centre}, live.w), ${(TURN / count).toFixed(6)}), vec2(${n(ring)}, 0.), ${n(radius)})`;
  const middleOf = ({ left, right, top: t, bottom: b }: typeof lintel) =>
    at((left + right) / 2, (t + b) / 2);
  const nearestIn = ({ left, right, top: t, bottom: b }: typeof lintel) =>
    `clamp(p.xy, ${n(...at(left, b))}, ${n(...at(right, t))})`;
  const halfOf = ({ left, right, top: t, bottom: b }: typeof lintel): Point => [
    (right - left) / 2,
    (b - t) / 2,
  ];
  const casters: Caster[] = [
    {
      name: 'wheel',
      distance: `max(disc(p, ${A}, ${n(post.wheel - deep * 0.3)}), -${eyelets(eyes, A)})`,
      middle: A,
      ...lit(level.wheel),
      tint: linear(palette.mustard),
    },
    {
      name: 'belt',
      distance: `abs(bar(p, ${A}, ${B}, ${n(belt.radius - thick / 4)})) - ${n(thick * 0.75)}`,
      middle: A,
      ...lit(level.belt),
      tint: linear(palette.ink),
    },
    {
      name: 'pulleys',
      distance: `min(max(disc(p, ${A}, ${n(hub)}), -${eyelets(spokes, A)}), max(disc(p, ${B}, ${n(hub)}), -${eyelets(spokes, B)}))`,
      middle: A,
      ...lit(level.pulley),
      tint: linear(palette.ochre),
    },
    {
      name: 'studs',
      distance: `studded(p - ${A})`,
      middle: 'p.xy',
      from: level.belt.to.toFixed(2),
      to: (tip + u(4)).toFixed(2),
      tint: 'vec3(.4, .2, .03)',
    },
    {
      name: 'letter',
      distance: `max(box(p, vec2(${X}, live.x), ${n(w / 2, h / 2)}, ${n(u(4))}), p.y - ${n(H / 2 - out)})`,
      middle: `vec2(${X}, live.x)`,
      ...lit(level.letter),
      tint: linear(palette.cotton),
    },
    {
      name: 'lintel',
      distance: `box(p, ${n(...middleOf(lintel))}, ${n(...halfOf(lintel))}, ${n(u(5))})`,
      middle: nearestIn(lintel),
      ...lit(level.lintel),
      tint: linear(palette.plaster),
    },
    {
      name: 'bin',
      distance: `max(box(p, ${n(...middleOf(pocket))}, ${n(...halfOf(pocket))}, ${n(u(7))}), -disc(p, ${n(...mouth)}, ${n(notch)}))`,
      middle: nearestIn(pocket),
      ...lit(level.box),
      tint: linear(palette.clay),
    },
    {
      name: 'tray',
      distance: `min(box(p + vec2(0., lying.x), ${n((end.left + inside) / 2, shelf - plate / 2)}, ${n((inside - end.left) / 2, plate / 2)}, 3.), box(p + vec2(0., lying.x), ${n((end.left + end.right) / 2, (Math.max(top, shelf) + Math.min(shelf - plate, line - link * 2.4)) / 2)}, ${n((end.right - end.left) / 2, (Math.max(top, shelf) - Math.min(shelf - plate, line - link * 2.4)) / 2)}, 3.))`,
      middle: n((end.left + inside) / 2, shelf),
      ...lit(level.tray),
      tint: linear(palette.ochre),
    },
    {
      name: 'signal',
      distance: `flagged(turn(p - ${P}, lying.y))`,
      middle: P,
      ...lit(level.flag),
      tint: linear(palette.signal),
    },
    {
      name: 'sheet',
      distance: `box(p, ${n(sheet.left + sheet.width / 2, sheet.bottom + sheet.height / 2)}, ${n(sheet.width / 2, sheet.height / 2)}, 3.)`,
      middle: n(sheet.left + sheet.width / 2, sheet.bottom + sheet.height / 2),
      from: '6.8',
      to: reading.toFixed(2),
      tint: linear(palette.cotton),
    },
    {
      name: 'strip',
      distance: wide
        ? `box(p, vec2(${n(sheet.left + sheet.width / 2 - 2)}, lying.z), vec2(${n(sheet.width / 2 + 12)}, lying.w), 0.)`
        : '1e3',
      middle: wide ? `vec2(${n(sheet.left)}, lying.z)` : 'vec2(0.)',
      from: '7.6',
      to: (reading + 0.2).toFixed(2),
      tint: linear(palette.mark),
    },
    ...(wide
      ? [
          {
            name: 'frame_',
            distance: `max(box(p, ${n(...middleOf(frame))}, ${n(...halfOf(frame))}, 6.), -box(p, ${n(...middleOf(opening))}, ${n(...halfOf(opening))}, 6.))`,
            middle: nearestIn(frame),
            from: '0.',
            to: lies.frame.toFixed(2),
            tint: linear(palette.plaster),
          },
          {
            name: 'waiting',
            distance: `box(p, ${n(next.x, next.y)}, ${n(w / 2, h / 2)}, 4.)`,
            middle: n(next.x, next.y),
            ...lit(lies.letter),
            tint: linear(palette.cotton),
          },
        ]
      : []),
  ];
  const glsl = `
    uniform vec4 live, lying;
    __N__
    vec2 slice(vec2 p, float part) { float a = atan(p.y, p.x); a -= part * (floor(a / part) + .5); return length(p) * vec2(cos(a), sin(a)); }
    // The pins on the letter's side of the belt.
    float studded(vec2 p) {
      float y = p.y + live.z * ${n(pitch)}, i = clamp(floor(y / ${n(pitch)} + .5), ${(-along.length + 1).toFixed(1)}, 0.);
      return length(vec2(p.x - ${n(belt.radius)}, y - i * ${n(pitch)})) - ${n(stud)};
    }
    float flagged(vec2 q) {
      return min(box(q, ${n((cloth.from + cloth.to) / 2 - u(3), 0)}, ${n((cloth.to - cloth.from) / 2 - u(3), cloth.half)}, 3.), bar(q, vec2(0.), ${n(cloth.from, 0)}, ${n(link * 1.5)}));
    }`;

  const uniforms = {
    live: { value: live },
    lying: { value: lying },
  };
  const matterOf = (clip?: string) => {
    const material = matter(
      shared,
      grain,
      { half: new Vector2(W / 2, H / 2), thickness: T },
      casters,
      { glsl: glsl.replace('__N__', () => declare(numbers)), clip },
    );
    Object.assign(material.uniforms, uniforms, { N: { value: numbers.list } });
    return material;
  };
  const edge = n(H / 2 - out);
  const material = matterOf();
  const cut = matterOf(`vP.y > ${edge}`);

  const group = new Group();
  const put = (pile: Pile, name: string, of = material) => {
    const part = meshOf(pile, of, name);
    group.add(part);
    return part;
  };
  const parts = {
    bin: put(bin, 'bin'),
    slit: put(slit, 'slit'),
    down: put(sets.down, 'pins-down'),
    letter: put(stamped(level.letter, 5), 'letter', cut),
    ...(wide && { waiting: put(stamped(lies.letter, 13), 'waiting') }),
    tray: put(tray, 'tray'),
    under: put(sets.under, 'pins-under'),
    up: put(sets.up, 'pins-up'),
    over: put(sets.over, 'pins-over'),
    loop: put(loop, 'belt'),
    flag: put(signal, 'flag'),
    wheel: put(wheel, 'wheel'),
    second: put(second, 'second'),
    strip: put(marked, 'strip'),
    code: put(code, 'code'),
  };
  parts.wheel.position.set(...upper, 0);
  parts.loop.position.set(...upper, 0);
  parts.over.position.set(...upper, 0);
  parts.second.position.set(...lower, 0);
  parts.under.position.set(...lower, 0);
  parts.flag.position.set(...pivot, 0);
  parts.waiting?.position.set(next.x, next.y, 0);

  // ---- the front: the letter's other side in a window, and the next letter under it ----
  const front = T / 2;
  const window: Point = [W / 2 - post.x, H / 2 - post.window.y];
  const body = { left: -w / 2, right: w / 2 - strip * 2 };
  const centre = (body.left + body.right) / 2;
  const point = h * 0.08;
  const seal = { y: u(16) - point, radius: u(17) };
  /** What it is made of, from the table up: its sheet, the folds, the flap and the seal. */
  const [sheetHigh, foldHigh, flapHigh, sealHigh] = [1.6, 2.3, 3.6, 5.2].map(
    (height) => height * k,
  );
  const envelope = (base: number, caster: number) =>
    new Pile()
      .add({
        ...paper(-1),
        from: base,
        to: base + sheetHigh,
        color: palette.cotton,
        caster,
        chamfer: 0.4,
      })
      .add({
        outline: corners([
          [body.left + u(3), -h / 2 + u(2), u(5)],
          [body.right - u(3), -h / 2 + u(2), u(5)],
          [centre, h * 0.02, u(16)],
        ]),
        from: base + sheetHigh,
        to: base + foldHigh,
        color: palette.cotton,
        caster,
        chamfer: 0.3,
      })
      .add({
        outline: corners([
          [body.right - u(1), h / 2 - u(1), u(5)],
          [body.left + u(1), h / 2 - u(1), u(5)],
          [centre, -point, u(18)],
        ]),
        from: base + foldHigh,
        to: base + flapHigh,
        color: palette.cotton,
        caster: caster + 1,
        chamfer: 0.4,
      })
      .add({
        outline: circle(seal.radius, centre, seal.y),
        from: base + flapHigh,
        to: base + sealHigh,
        color: palette.signal,
        caster: caster + 2,
        chamfer: 0.9 * k,
      });
  /** Deep enough that the letter goes under the window's edge with its seal on. */
  const first = front - 1 - sealHigh;
  const under = first - 0.4 - sealHigh;
  const waits: Point = [window[0] + u(2.5), window[1] - u(3)];
  const posted = new Vector2(...window);
  const shown: Shown[] = [
    {
      name: 'floor',
      pile: new Pile().add({
        outline: rect(
          window[0] - post.window.width / 2 - 6,
          window[1] - post.window.height / 2 - 6,
          post.window.width + 12,
          post.window.height + 12,
        ),
        from: under - 3,
        to: under - 0.6,
        color: palette.clay,
        chamfer: 0,
      }),
    },
    {
      name: 'next-letter',
      pile: envelope(under, 5),
      move: (mesh) => mesh.position.set(...waits, 0),
    },
    {
      name: 'letter-front',
      pile: envelope(first, 2),
      move: (mesh) => {
        posted.y = H / 2 - now.front;
        mesh.position.set(posted.x, posted.y, 0);
      },
    },
  ];
  /** The three things on a letter that throw a shadow. `place` is its middle, in GLSL. */
  const stands = (
    name: string,
    place: string,
    base: number,
    seam?: number,
  ): Caster[] =>
    (
      [
        ['', 'lies', 0, sheetHigh, palette.cotton],
        ['Flap', 'folded', sheetHigh, flapHigh, palette.cotton],
        ['Seal', 'sealed', flapHigh, sealHigh, palette.signal],
      ] as const
    ).map(([part, shape, from, to, color]) => ({
      name: name + part,
      distance: `${shape}(p - ${place})`,
      middle: place,
      from: (base - front + from).toFixed(2),
      to: (base - front + to).toFixed(2),
      tint: linear(color),
      seam: part ? undefined : seam,
    }));
  // The flap's edge runs from its point up to both of its corners.
  const slope = polar(
    1,
    Math.atan2((body.left - body.right) / 2, h / 2 + point),
  );
  const f = (...values: number[]) =>
    values.map((value) => value.toFixed(3)).join();

  let now: Posting = postingAt(post, 0);
  const machine: Machine<PostState> = {
    group,
    material,
    holes: [
      {
        x: window[0],
        y: window[1],
        radius: 6,
        size: [post.window.width, post.window.height],
      },
    ],
    shown,
    over: {
      casters: [
        // Its upper edge is on the next letter, in full light.
        ...stands('posted', 'letterAt', first, 0.62),
        ...stands('next', `vec2(${f(...waits)})`, under),
      ],
      glsl: `
        uniform vec2 letterAt;
        float lies(vec2 q) { return box(q, vec2(0.), vec2(${f(w / 2, h / 2)}), 3.); }
        float folded(vec2 q) { return max(dot(vec2(abs(q.x - ${f(centre)}), q.y + ${f(point)}), vec2(${f(...slope)})), q.y - ${f(h / 2)}); }
        float sealed(vec2 q) { return disc(q, vec2(${f(centre, seal.y)}), ${f(seal.radius)}); }`,
      uniforms: { letterAt: { value: posted } },
    },
    outside: [parts.wheel, parts.flag],

    set({ time, strip: marker }) {
      now = postingAt(post, time);
      const y = H / 2 - now.back;
      live.set(y, 0, now.belt, -now.turned);
      parts.letter.position.set(post.x - W / 2, y, 0);
      const go = now.belt * pitch;
      parts.down.position.set(upper[0], upper[1] - go, 0);
      parts.up.position.set(lower[0], lower[1] + go, 0);
      parts.under.rotation.z = parts.over.rotation.z = -now.belt * step;
      parts.wheel.rotation.z = parts.second.rotation.z = -now.turned;
      parts.tray.position.y = -now.tray;
      lying.set(now.tray, -Math.PI / 2 - now.flag, marker.middle, marker.half);
      parts.flag.rotation.z = lying.y;
      parts.strip.position.y = marker.middle;
      parts.strip.scale.y = Math.max(0.01, marker.half);
    },

    labels(eye) {
      const [x, y] = [post.x - W / 2, H / 2 - now.back];
      const height = level.letter.to;
      const see = (line_: number, from: number) =>
        seenOn(line_, eye.y, eye.distance, from, height);
      const covered = y + h / 2 - see(H / 2 - lintel.bottom, level.lintel.from);
      const taken = see(mouth[1], level.box.to) - (y - h / 2);
      return {
        letter: {
          x,
          y,
          height,
          hidden: [Math.max(0, covered), 0, Math.max(0, taken)],
        },
        box: {
          x,
          y: H / 2 - box.top - box.height / 2,
          height: level.box.to,
        },
      };
    },
  };
  machine.set({ time: 0, strip: { middle: 0, half: 1 } });
  return machine;
}
