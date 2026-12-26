import { Group, Vector2, Vector4 } from 'three';
import { seenOn } from '../../../lib/two-sided-lens';
import {
  parted,
  pinAt,
  planOf,
  sortingAt,
  stuckAt,
  tickets,
  windowOf,
  type Sorting,
  type Spot,
} from '../../../lib/two-sided-sorter';
import { matter, Numbers, type Caster } from './light';
import {
  declare,
  linear,
  meshOf,
  type Label,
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

export interface SorterState {
  time: number;
  /** The strip on the lines of code it is at: its middle, up from the slab's, and half its height. */
  strip: { middle: number; half: number };
}

/** Teeth on the wheel at the slab's edge and on the one it turns. */
const TEETH = { wide: [50, 121], tall: [44, 92] };

export function makeSorter({
  design,
  palette,
  grain,
  shared,
}: Making): Machine<SorterState> {
  const { width: W, height: H, thickness: T, reading } = design;
  const plan = planOf(design);
  const { wide, pitch, reach, apart, stud, travel, ticket, pocket, hang } =
    plan;
  const throw_ = travel / 2;
  const middle: Point = [plan.x - W / 2, H / 2 - plan.y];
  /** From across and along to the side's own x and y, first as a direction, then as a place. */
  const way = ([across, along]: Spot): Point =>
    wide ? [across, -along] : [along, -across];
  const at = (spot: Spot): Point => {
    const [x, y] = way(spot);
    return [middle[0] + x, middle[1] + y];
  };
  const turned = (angle: number) => (wide ? -angle : angle);
  /** A wide part and a high one: ticket and pocket sizes as the reader sees them. */
  const size = ([across, along]: Spot): Point =>
    wide ? [across, along] : [along, across];

  /** Heights over the plate, lower on a phone, where everything is smaller. */
  const k = wide ? 1 : 0.62;
  const high = (from: number, to: number) => ({ from: from * k, to: to * k });
  const level = {
    wheel: high(3, 9),
    crank: high(9, 15.5),
    bar: high(10, 15),
    guide: high(19.5, 22.5),
    slip: high(23, 24.4),
    ticket: high(25, 26.6),
    pocket: high(35, 40),
  };
  /** One ticket on another. */
  const LAYER = 1.8 * k;

  const numbers = new Numbers();
  const n = numbers.of;
  /** The wheels' angles, how far the bar is out, how many tickets are on the pile. */
  const live = new Vector4();
  /** The ticket on its way: its middle, its turn, how high it is. */
  const card = new Vector4();
  /** For each team, whether its ticket is there; how far the question is out. */
  const done = new Vector4();
  const ups = new Vector4();
  const mark = new Vector4();

  // ---- the wheel at the slab's edge, and the one with the crank that moves the bar ----
  const [few, many] = wide ? TEETH.wide : TEETH.tall;
  const deep = wide ? 3.4 : 2.4;
  const hub = at(plan.wheel.spot);
  const thumb = at(plan.thumb.spot);
  const teeth = (radius: number, count: number) =>
    knurled(radius + deep * 0.36, count, deep);
  const windows = (count: number, ring: number, radius: number, from = 0.5) =>
    Array.from({ length: count }, (_, i) =>
      circle(radius, ...polar(ring, ((i + from) * TURN) / count)),
    );
  const [eyes, smallEyes] = [
    {
      count: 6,
      ring: plan.wheel.radius * 0.52,
      radius: plan.wheel.radius * 0.17,
    },
    {
      count: 4,
      ring: plan.thumb.radius * 0.56,
      radius: plan.thumb.radius * 0.17,
    },
  ];
  const edgeWheel = new Pile()
    .add({
      outline: teeth(plan.thumb.radius, few),
      holes: windows(smallEyes.count, smallEyes.ring, smallEyes.radius),
      ...level.wheel,
      color: palette.mustard,
      caster: 1,
      under: true,
    })
    .pin(0, 0, level.wheel.to, wide ? 10 : 6.5, wide ? 6 : 4);
  const boss = wide ? 9.5 : 6;
  const wheel = new Pile()
    .add({
      outline: teeth(plan.wheel.radius, many),
      holes: windows(eyes.count, eyes.ring, eyes.radius),
      ...level.wheel,
      color: palette.mustard,
      caster: 2,
    })
    .add({
      outline: circle(boss, throw_),
      ...level.crank,
      color: palette.ochre,
      caster: 3,
      chamfer: k,
    })
    .pin(throw_, 0, level.crank.to - 0.5, boss * 0.72, 2.8 * k)
    .pin(0, 0, level.wheel.to, wide ? 12 : 7.5, wide ? 7 : 4.5);
  /** Where the crank is when the bar is at the teams, and how the small wheel's teeth meet the big one's. */
  const rest = wide ? -Math.PI / 2 : 0;
  const meet = ((many / 2 - 1.36) * TURN) / few;

  // ---- the bar: one slot for the crank, and one for each pin to slide in ----
  const { behind } = plan.wheel;
  const reachOut = apart + pitch;
  const [over, side] = wide ? [18, 25] : [11.5, 15];
  const play = stud + (wide ? 1.2 : 0.8);
  const from = (spot: Spot) => way(spot);
  const bar = new Pile().add({
    outline: corners(
      (
        [
          [-reachOut - side, over],
          [reachOut + side, over],
          [reachOut + side, -behind - over],
          [-reachOut - side, -behind - over],
        ] as Spot[]
      ).map((spot) => [...from(spot), over * 0.55]),
    ),
    holes: [
      slot(from([-reachOut, 0]), from([-apart, 0]), play),
      slot(from([apart, 0]), from([reachOut, 0]), play),
      circle(play),
      slot(from([-throw_, -behind]), from([throw_, -behind]), boss + 1),
    ],
    ...level.bar,
    color: palette.ochre,
    caster: 4,
  });

  // ---- the table the tickets lie on, with three legs that part toward the teams ----
  const half = wide ? 18 : 10.5;
  const rim = wide ? 9 : 6;
  const edge = ticket[1] / 2 + rim;
  const end = reach + travel + (wide ? 22 : 13);
  const line = (rule: number, off: number, first: number, last: number) => {
    const points: Spot[] = [];
    for (let along = first; along < last + 0.01; along += (last - first) / 64) {
      const { by, slope } = parted(plan, along - reach);
      const lean = (rule - 1) * slope;
      const length = Math.hypot(1, lean);
      points.push([
        (rule - 1) * (apart + by) + off / length,
        along - (off * lean) / length,
      ]);
    }
    return points;
  };
  const leg = (rule: number) => {
    const sides = [half, -half].map((off) => {
      const all = line(rule, off, 0, end);
      const first = all.findIndex(([, along]) => along > edge);
      const [a, b] = [all[first - 1], all[first]];
      const share = (edge - a[1]) / (b[1] - a[1]);
      return [
        [a[0] + (b[0] - a[0]) * share, edge] as Spot,
        ...all.slice(first),
      ];
    });
    const [tip] = [sides[0].at(-1)!];
    const round = arc(tip[0] - half, tip[1], half, 0, Math.PI) as Spot[];
    return [...sides[0], ...round.slice(1, -1), ...sides[1].reverse()];
  };
  const [left, right] = [-pitch - ticket[0] / 2 - rim, ticket[0] / 2 + rim];
  const table = new Pile().add({
    outline: [
      ...corners([
        [left, edge, 8 * k],
        [left, -edge, 8 * k],
        [right, -edge, 8 * k],
        [right, edge, 8 * k],
      ]),
      ...leg(2),
      ...leg(1),
      ...leg(0),
    ].map((spot) => at(spot as Spot)),
    holes: [
      ...[0, 1, 2].map((rule) => {
        const [a, b] = [play, -play].map((off) =>
          line(rule, off, reach, reach + travel),
        );
        const [head, foot] = [a[0], a.at(-1)!];
        return [
          ...a,
          ...(arc(foot[0] - play, foot[1], play, 0, Math.PI) as Spot[]).slice(
            1,
            -1,
          ),
          ...b.reverse(),
          ...(
            arc(head[0] - play, head[1], play, Math.PI, TURN) as Spot[]
          ).slice(1, -1),
        ].map((spot) => at(spot as Spot));
      }),
      slot(at([hang[0] - pitch, hang[1]]), at(hang), (wide ? 4.6 : 3) + 0.8),
    ],
    ...level.guide,
    color: palette.plaster,
    caster: 5,
  });

  // ---- the pins ----
  const rise = level.guide.to - 0.4;
  const pins = [0, 1, 2].map(() =>
    new Pile()
      .add({
        outline: circle(stud * 0.72),
        from: -12 * k,
        to: 0.5,
        color: palette.ochre,
        caster: 6,
        chamfer: 0.2,
      })
      .pin(0, 0, 0, stud, 5.4 * k, 6),
  );
  const bringer = new Pile()
    .add({
      outline: circle((wide ? 4.6 : 3) * 0.7),
      from: -12 * k,
      to: 0.5,
      color: palette.ochre,
      chamfer: 0.2,
    })
    .pin(0, 0, 0, wide ? 4.6 : 3, 4 * k);

  // ---- the tickets, each with a hole for every rule it matches ----
  const [wideTicket, highTicket] = size(ticket);
  const cut = 17 * (wide ? 1 : 0.7);
  const paper = (rules: number[]): Point[][] => [
    corners([
      [-wideTicket / 2, -highTicket / 2, 2.5],
      [wideTicket / 2, -highTicket / 2, 2.5],
      [wideTicket / 2, highTicket / 2, 2.5],
      [-wideTicket / 2 + cut, highTicket / 2],
      [-wideTicket / 2, highTicket / 2 - cut],
    ]),
    ...rules.map((rule) =>
      circle(stud * 1.4, ...way([(rule - 1) * apart, reach])),
    ),
  ];
  const thick = level.ticket.to - level.ticket.from;
  const cards = tickets.map(({ rules }) => {
    const [outline, ...holes] = paper(rules);
    return new Pile().add({
      outline,
      holes: [...holes, circle(wide ? 6.2 : 4, ...way(hang))],
      from: 0,
      to: thick,
      color: palette.cotton,
      caster: 8,
      chamfer: 0.4,
    });
  });

  // ---- one pocket for each team, with tickets in it from before ----
  const pockets = new Pile();
  const older = new Pile();
  const notch = wide ? 21 : 11;
  /** How far the old tickets look out of a pocket, and half of what there is of them. */
  const peek = wide ? 13 : 9;
  const old = Math.min(ticket[1], pocket[1] + peek - 8) / 2;
  [-1, 0, 1].forEach((team) => {
    const [x, y] = at([team * pitch, plan.far]);
    /** From the pocket's middle: `a` and `b` are across and along, so its mouth is at the least b. */
    const spot = (a: number, b: number): Point => {
      const [u, v] = way([a, b]);
      return [x + u, y + v];
    };
    const [a, b] = [pocket[0] / 2, pocket[1] / 2];
    const mouth = arc(0, -b, notch, 0, Math.PI).map(([u, v]) => spot(u, v));
    pockets
      .add({
        outline: [
          ...corners([
            [...spot(-a, -b), 7 * k],
            [...spot(-a, b), 7 * k],
            [...spot(a, b), 7 * k],
            [...spot(a, -b), 7 * k],
          ]),
          ...mouth,
        ],
        ...level.pocket,
        color: palette.clay,
        caster: 11,
      })
      .add({
        outline: corners([
          [...spot(-a, b - 13 * k)],
          [...spot(a, b - 13 * k)],
          [...spot(a, b), 7 * k],
          [...spot(-a, b), 7 * k],
        ]),
        from: 0,
        to: level.pocket.from,
        color: palette.clay,
        caster: 11,
      });
    for (const way_ of [-1, 1])
      pockets.pin(
        ...spot(way_ * (a - 14 * (wide ? 1 : 0.7)), b - 14 * (wide ? 1 : 0.7)),
        level.pocket.to,
        wide ? 6 : 3.8,
        wide ? 4 : 2.6,
      );
    // They lean away from the slot their pocket's tickets come in by.
    const lean = team === 1 ? 1 : -1;
    [0.05, 0.02].forEach((angle, i) => {
      const [c, s] = [Math.cos(angle * lean), Math.sin(angle * lean)];
      const [p, q] = [ticket[0] / 2, old];
      const out = -b + q - peek + i * 5 * k;
      const off = -lean * (i ? 1.5 : 4);
      older.add({
        outline: corners(
          (
            [
              [-p, -q],
              [p, -q],
              [p, q],
              [-p, q],
            ] as Spot[]
          ).map(([u, v]) => [
            ...spot(off + (u * c - v * s) * 0.97, out + u * s + v * c),
            2.5,
          ]),
        ),
        from: level.slip.from + (i ? 0 : -LAYER),
        to: level.slip.to + (i ? 0 : -LAYER),
        color: i ? palette.cotton : [232, 226, 216],
        caster: 9,
        chamfer: 0.4,
      });
    });
  });

  // ---- the question that comes out under a ticket with two matches ----
  const asked = plan.slip;
  // Only its lower edge moves: the upper one is always under the ticket.
  const slip = new Pile().add({
    outline: rect(-asked[0] / 2, 0, asked[0], 1),
    ...level.slip,
    color: palette.mark,
    caster: 10,
    chamfer: 0,
  });
  /** The ticket's middle and its lower edge once it is stuck, and how far past it the question comes. */
  const stuck = at([0, stuckAt(plan)]);
  const under = highTicket / 2 - (wide ? 5 : 3);
  const slipOut = () => now.asks * asked[1];

  // ---- the code ----
  const sheet = wide
    ? { left: 88, bottom: -H / 2 + 44, width: 532, height: 518 }
    : { left: 14 - W / 2, bottom: 14 - H / 2, width: W - 28, height: 136 };
  const code = new Pile().add({
    outline: rect(sheet.left, sheet.bottom, sheet.width, sheet.height, 3),
    from: 6.8,
    to: reading,
    color: palette.cotton,
    caster: 12,
    chamfer: 0.5,
  });
  const strip = new Pile();
  if (wide)
    strip.add({
      outline: rect(sheet.left - 14, -1, sheet.width + 24, 2),
      from: 7.6,
      to: reading + 0.2,
      color: palette.mark,
      caster: 13,
      chamfer: 0,
    });
  const sheetMiddle: Point = [
    sheet.left + sheet.width / 2,
    sheet.bottom + sheet.height / 2,
  ];

  // ---- what stands in the light ----
  const lit = ({ from, to }: { from: number; to: number }) => ({
    from: from.toFixed(2),
    to: to.toFixed(2),
  });
  const D = n(...hub);
  const E = n(...thumb);
  const M = n(...middle);
  const S = n(...stuck);
  const eyelets = (
    { count, ring, radius }: typeof eyes,
    angle: string,
    centre: string,
  ) =>
    `disc(slice(turn(p - ${centre}, ${angle}), ${(TURN / count).toFixed(6)}), vec2(${n(ring)}, 0.), ${n(radius)})`;
  const casters: Caster[] = [
    {
      name: 'thumb',
      distance: `max(disc(p, ${E}, ${n(plan.thumb.radius - deep * 0.3)}), -${eyelets(smallEyes, 'live.x', E)})`,
      middle: E,
      ...lit(level.wheel),
      tint: linear(palette.mustard),
    },
    {
      name: 'wheel',
      distance: `max(disc(p, ${D}, ${n(plan.wheel.radius - deep * 0.3)}), -${eyelets(eyes, 'live.y', D)})`,
      middle: D,
      ...lit(level.wheel),
      tint: linear(palette.mustard),
    },
    {
      name: 'crank',
      distance: `disc(turn(p - ${D}, live.y), vec2(${n(throw_)}, 0.), ${n(boss)})`,
      middle: D,
      ...lit(level.crank),
      tint: linear(palette.ochre),
    },
    {
      name: 'yoke',
      distance: `yoked(way(p) - vec2(0., ${n(reach)} + live.z))`,
      middle: M,
      ...lit(level.bar),
      tint: linear(palette.ochre),
    },
    {
      name: 'guide',
      distance: `guided(way(p))`,
      middle: M,
      ...lit(level.guide),
      tint: linear(palette.plaster),
    },
    {
      name: 'pins_',
      distance: `pinned(way(p))`,
      middle: M,
      from: '0.',
      to: (32 * k).toFixed(2),
      tint: 'vec3(.4, .2, .03)',
    },
    {
      name: 'stack',
      distance: `box(p, ${n(...at([-pitch, 0]))}, ${n(wideTicket / 2, highTicket / 2)}, 2.5) + step(live.w, .1) * 1e3`,
      middle: M,
      from: level.guide.to.toFixed(2),
      to: `(${level.ticket.from.toFixed(2)} + live.w * ${LAYER.toFixed(2)})`,
      tint: linear(palette.cotton),
    },
    {
      name: 'ticket',
      distance: `box(turn(p - card.xy, card.z), vec2(0.), ${n(wideTicket / 2, highTicket / 2)}, 2.5)`,
      middle: 'card.xy',
      from: `(card.w - ${thick.toFixed(2)})`,
      to: 'card.w',
      tint: linear(palette.cotton),
    },
    {
      name: 'older',
      distance: `box(boxed(p), ${n(0, plan.far - pocket[1] / 2 + old - peek + 1)}, ${n(ticket[0] / 2 - 3, old)}, 2.5)`,
      middle: M,
      ...lit(level.slip),
      tint: linear(palette.cotton),
    },
    {
      name: 'question',
      distance: `box(p, ${S} - vec2(0., done.w * .5), vec2(${n(asked[0] / 2)}, done.w * .5), 1.) + step(done.w, 1.) * 1e3`,
      middle: S,
      ...lit(level.slip),
      tint: linear(palette.mark),
    },
    {
      name: 'pockets',
      distance: `max(box(boxed(p), vec2(0., ${n(plan.far)}), ${n(pocket[0] / 2, pocket[1] / 2)}, ${n(6 * k)}), -disc(boxed(p), vec2(0., ${n(plan.far - pocket[1] / 2)}), ${n(notch)}))`,
      middle: M,
      ...lit(level.pocket),
      tint: linear(palette.clay),
    },
    {
      name: 'sheet',
      distance: `box(p, ${n(...sheetMiddle)}, ${n(sheet.width / 2, sheet.height / 2)}, 3.)`,
      middle: n(...sheetMiddle),
      from: '6.8',
      to: reading.toFixed(2),
      tint: linear(palette.cotton),
    },
    {
      name: 'strip',
      distance: wide
        ? `box(p, vec2(${n(sheet.left + sheet.width / 2 - 2)}, mark.x), vec2(${n(sheet.width / 2 + 12)}, mark.y), 0.)`
        : '1e3',
      middle: wide ? `vec2(${n(sheet.left)}, mark.x)` : 'vec2(0.)',
      from: '7.6',
      to: (reading + 0.2).toFixed(2),
      tint: linear(palette.mark),
    },
    {
      name: 'arrived',
      distance: `box(boxed(p), ${n(0, travel)}, ${n(ticket[0] / 2, ticket[1] / 2)}, 2.5) + (1. - there(p)) * 1e3`,
      middle: M,
      ...lit(level.ticket),
      tint: linear(palette.cotton),
    },
  ];
  const most = pitch / (plan.zone - plan.ramp);
  const glsl = `
    uniform vec4 live, card, done, ups, mark;
    __N__
    // Across the slab and along the way of the bar, from the middle of the ticket that is read.
    vec2 way(vec2 p) { p -= ${M}; return ${wide ? 'vec2(p.x, -p.y)' : 'vec2(-p.y, p.x)'}; }
    // The same, with the three teams on top of each other.
    vec2 boxed(vec2 p) { p = way(p); return vec2(p.x - ${n(pitch)} * clamp(floor(p.x / ${n(pitch)} + .5), -1., 1.), p.y); }
    float there(vec2 p) { float a = way(p).x / ${n(pitch)}; return a < -.5 ? done.x : a < .5 ? done.y : done.z; }
    vec2 slice(vec2 p, float part) { float a = atan(p.y, p.x); a -= part * (floor(a / part) + .5); return length(p) * vec2(cos(a), sin(a)); }
    vec2 parted(float along) {
      float w = clamp(along - ${n(plan.start)}, 0., ${n(plan.zone)}), r = ${n(plan.ramp)}, k = ${n(most)}, e = ${n(plan.zone)} - w;
      return w < r ? vec2(k * w * w / (2. * r), k * w / r) : e < r ? vec2(${n(pitch)} - k * e * e / (2. * r), k * e / r) : vec2(k * (w - r * .5), k);
    }
    float yoked(vec2 q) {
      float a = abs(q.x);
      return max(
        box(q, vec2(0., ${n(-behind / 2)}), ${n(reachOut + side, behind / 2 + over)}, ${n(over * 0.5)}),
        -min(min(bar(vec2(a, q.y), vec2(${n(apart)}, 0.), vec2(${n(reachOut)}, 0.), ${n(play)}), length(q) - ${n(play)}),
          bar(vec2(a, q.y), vec2(0., ${n(-behind)}), ${n(throw_, -behind)}, ${n(boss + 1)})));
    }
    float guided(vec2 q) {
      vec2 s = parted(q.y - ${n(reach)});
      float legs = min(abs(q.x), abs(abs(q.x) - ${n(apart)} - s.x) / sqrt(1. + s.y * s.y)) - ${n(half)};
      return min(max(legs, max(q.y - ${n(end + half)}, -q.y)), box(q, ${n((left + right) / 2, 0)}, ${n((right - left) / 2, edge)}, ${n(6 * k)}));
    }
    float pinned(vec2 q) {
      vec3 lost = (1. - ups.xyz) * 60.;
      float l = ${n(reach)} + live.z, s = ${n(apart)} + parted(live.z).x;
      return min(min(disc(q, vec2(-s, l), ${n(stud)}) + lost.x, disc(q, vec2(0., l), ${n(stud)}) + lost.y), disc(q, vec2(s, l), ${n(stud)}) + lost.z);
    }`;

  const material = matter(
    shared,
    grain,
    { half: new Vector2(W / 2, H / 2), thickness: T },
    casters,
    { glsl: glsl.replace('__N__', () => declare(numbers)) },
  );
  Object.assign(material.uniforms, {
    N: { value: numbers.list },
    live: { value: live },
    card: { value: card },
    done: { value: done },
    ups: { value: ups },
    mark: { value: mark },
  });

  const group = new Group();
  const put = (pile: Pile, name: string) => {
    const part = meshOf(pile, material, name);
    group.add(part);
    return part;
  };
  const parts = {
    pockets: put(pockets, 'pockets'),
    cards: cards.map((pile, i) => put(pile, `ticket-${i}`)),
    slip: put(slip, 'question'),
    older: put(older, 'older'),
    pins: pins.map((pile, i) => put(pile, `pin-${i}`)),
    bringer: put(bringer, 'bringer'),
    table: put(table, 'table'),
    bar: put(bar, 'bar'),
    wheel: put(wheel, 'wheel'),
    thumb: put(edgeWheel, 'thumb'),
    strip: put(strip, 'strip'),
    code: put(code, 'code'),
  };
  parts.wheel.position.set(...hub, 0);
  parts.thumb.position.set(...thumb, 0);

  // ---- the front: the ticket in a window, and a light for each team ----
  const front = T / 2;
  const pane = windowOf(plan, design);
  const seen: Point = [pane.x - W / 2, H / 2 - pane.y];
  const top = front - pane.deep;
  const reel = tickets.map((_, i): Shown => {
    const [outline] = paper([]);
    return {
      name: `shown-${i}`,
      pile: new Pile().add({
        outline,
        from: top - 1.6,
        to: top,
        color: palette.cotton,
        chamfer: 0.4,
      }),
      move: (mesh) => {
        const off = i - now.shown;
        mesh.visible &&= Math.abs(off) < 1;
        mesh.position.set(
          seen[0] + off * pane.next[0],
          seen[1] - off * pane.next[1],
          0,
        );
      },
    };
  });
  const light = pane.radius;
  const lights = pane.lights.map(({ x, y }) => ({
    x: x - W / 2,
    y: H / 2 - y,
    radius: light,
  }));
  /** Behind each light a slip slides down: first clay, then green with a check. */
  const step = light * 2 + 8;
  const check = (y: number): Point[] => {
    const s = light / 23;
    return (
      [
        [-11, 0.5],
        [-7, 4.5],
        [-2.6, 0.2],
        [7.4, 10.4],
        [11.4, 6.4],
        [-2.6, -7.8],
      ] as Point[]
    ).map(([u, v]) => [u * s, y + (v - 0.8) * s]);
  };
  const flags = lights.map(({ x, y }, team): Shown => {
    const wide_ = light + 3;
    return {
      name: `light-${team}`,
      pile: new Pile()
        .add({
          outline: rect(-wide_, -wide_, wide_ * 2, wide_ + step / 2),
          from: front - 9,
          to: front - 7,
          color: palette.clay,
          chamfer: 0,
        })
        .add({
          outline: rect(-wide_, step / 2, wide_ * 2, wide_ + step / 2),
          from: front - 9,
          to: front - 7,
          color: palette.pine,
          chamfer: 0,
        })
        .add({
          outline: check(step),
          from: front - 7,
          to: front - 6,
          color: palette.cotton,
          chamfer: 0.3,
        }),
      move: (mesh) => mesh.position.set(x, y - step * now.taken[team], 0),
    };
  });
  const floor: Shown = {
    name: 'floor',
    pile: new Pile().add({
      outline: rect(
        seen[0] - pane.size[0] / 2 - 6,
        seen[1] - pane.size[1] / 2 - 6,
        pane.size[0] + 12,
        pane.size[1] + 12,
      ),
      from: front - 16,
      to: front - 14,
      color: palette.clay,
      chamfer: 0,
    }),
  };

  /**
   * The question comes out between the ticket and the window's lower edge and lies down on the front,
   * where it covers the ways to the teams. One piece is on the front, the other one still in the window.
   */
  const lip = seen[1] - pane.size[1] / 2;
  const lying_ = new Vector4();
  const GAP = 8;
  const tongue: Shown = {
    name: 'answer',
    pile: new Pile().add({
      outline: rect(-asked[0] / 2, 0, asked[0], 1),
      from: front + 1.4 * k,
      to: front + 3.2 * k,
      color: palette.mark,
      caster: 2,
      chamfer: 0,
    }),
    move: (mesh) => {
      const out = Math.max(0, now.asks * (asked[1] + GAP) - GAP);
      mesh.visible = out > 0;
      mesh.position.set(seen[0], lip - out, 0);
      mesh.scale.y = Math.max(0.01, out);
      lying_.set(seen[0], out > 0 ? lip - out / 2 : 1e5, asked[0] / 2, out / 2);
    },
  };
  const inside: Shown = {
    name: 'answer-inside',
    pile: new Pile().add({
      outline: rect(-asked[0] / 2, 0, asked[0], 40),
      from: top - 3.4,
      to: top - 2,
      color: palette.mark,
      chamfer: 0,
    }),
    move: (mesh) => {
      const out = now.asks * (asked[1] + GAP) - GAP;
      mesh.visible = now.asks > 0;
      mesh.position.set(seen[0], lip - Math.min(0, out) - 1, 0);
    },
  };

  // ---- one moment ----
  let now: Sorting = sortingAt(plan, 0);
  /** The ticket that is on its way, or was last. */
  const current = () => Math.max(0, Math.ceil(now.shown));
  const lying = (i: number) =>
    level.ticket.from + (tickets.length - 1 - i) * LAYER * now.tickets[i].pile;

  const machine: Machine<SorterState> = {
    group,
    material,
    holes: [{ x: seen[0], y: seen[1], radius: 6, size: pane.size }, ...lights],
    shown: [floor, inside, ...reel, ...flags, tongue],
    over: {
      casters: [
        {
          name: 'answered',
          distance: 'box(p, answer.xy, answer.zw, 1.)',
          middle: 'answer.xy',
          from: (1.4 * k).toFixed(2),
          to: (3.2 * k).toFixed(2),
          tint: linear(palette.mark),
        },
      ],
      glsl: 'uniform vec4 answer;',
      uniforms: { answer: { value: lying_ } },
    },
    outside: [parts.thumb],

    set({ time, strip: line }) {
      now = sortingAt(plan, time);
      const index = current();
      const spin = rest - now.turns * TURN;
      live.set(
        meet - (spin * many) / few,
        spin,
        now.bar,
        tickets.length - 1 - index,
      );
      parts.thumb.rotation.z = live.x;
      parts.wheel.rotation.z = live.y;
      parts.bar.position.set(...at([0, reach + now.bar]), 0);
      parts.pins.forEach((part, rule) => {
        const [x, y] = at(pinAt(plan, rule, now.bar));
        part.position.set(x, y, rise + (now.up[rule] * 10.4 - 5.4) * k);
      });
      const [x, y] = at([hang[0] - pitch * (1 - now.feed.way), hang[1]]);
      parts.bringer.position.set(x, y, rise + (now.feed.up * 11.6 - 4) * k);
      ups.set(now.up[0], now.up[1], now.up[2], 0);

      parts.cards.forEach((part, i) => {
        const { at: spot, turn } = now.tickets[i];
        part.position.set(...at(spot), lying(i));
        part.rotation.z = turned(turn);
      });
      const { position, rotation } = parts.cards[index];
      card.set(position.x, position.y, rotation.z, position.z + thick);
      // From the ticket's middle down to the slip's lower edge.
      done.set(0, 0, 0, now.asks > 0 ? under + slipOut() : 0);
      tickets.forEach(({ rules }, i) => {
        if (rules.length === 1 && i < index) done.setComponent(rules[0], 1);
      });
      // Until it is asked, the question is inside the slab.
      parts.slip.position.set(
        stuck[0],
        stuck[1] - done.w,
        now.asks > 0 ? 0 : -T / 2,
      );
      parts.slip.scale.y = Math.max(0.01, done.w);
      mark.set(line.middle, line.half, 0, 0);
      parts.strip.position.y = line.middle;
      parts.strip.scale.y = Math.max(0.01, line.half);
    },

    labels(eye) {
      const labels: Record<string, Label> = {};
      const index = current();
      const mouth = at([0, plan.far - pocket[1] / 2]);
      now.tickets.forEach(({ at: spot, turn }, i) => {
        const [x, y] = at(spot);
        const height = lying(i) + thick;
        const seenAt = (point: number, from: number, over = level.pocket.to) =>
          seenOn(point, from, eye.distance, over, height);
        // A pocket stands over the ticket in it, so its edge covers more than what is under it.
        const inside = wide
          ? seenAt(mouth[1], eye.y) - (y - highTicket / 2)
          : x + wideTicket / 2 - seenAt(mouth[0], eye.x);
        // The next one on the pile shows as far as the one that is brought has left it.
        const [across, along_] = now.tickets[index].at;
        const left_ = along_ > 0 ? pitch : pitch + across;
        const buried =
          i <= index ? 0 : i > index + 1 ? highTicket * 2 : ticket[0] - left_;
        const hidden = [Math.max(0, inside), Math.max(0, buried)];
        // On its way to a team it leaves under a corner of the next one.
        const next = i === index ? now.tickets[i + 1] : undefined;
        const [nextX, nextY] = next ? at(next.at) : [0, 0];
        const near =
          Math.abs(nextX - x) < wideTicket + 9 &&
          Math.abs(nextY - y) < highTicket + 9;
        labels[`ticket-${i}`] = {
          x,
          y,
          height,
          turn: turned(-turn),
          hidden: wide ? [0, hidden[1], hidden[0]] : [0, hidden[0], hidden[1]],
          under:
            next && near && turn
              ? [
                  [-1, 1],
                  [1, 1],
                  [1, -1],
                  [-1, -1],
                ].map(([right, up]) => [
                  seenAt(
                    nextX + (right * wideTicket) / 2,
                    eye.x,
                    lying(i + 1) + thick,
                  ),
                  seenAt(
                    nextY + (up * highTicket) / 2,
                    eye.y,
                    lying(i + 1) + thick,
                  ),
                ])
              : undefined,
        };
      });
      [-1, 0, 1].forEach((team, i) => {
        const [x, y] = at([team * pitch, plan.far]);
        labels[`team-${i}`] = { x, y, height: level.pocket.to };
      });
      labels.question = {
        x: stuck[0],
        y: stuck[1] - done.w + asked[1] / 2,
        height: level.slip.to,
        hidden: [asked[1] - slipOut(), 0, 0],
      };
      return labels;
    },
  };
  machine.set({ time: 0, strip: { middle: 0, half: 1 } });
  return machine;
}
