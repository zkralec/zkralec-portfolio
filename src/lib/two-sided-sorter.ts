import { clamp, smooth, type Design, type Eye } from './two-sided-lens.ts';

/**
 * The machine behind Ticket Triage at /lab/two-sided. The real code asks three rules about a ticket and
 * names a team only when one of them matches. Here a ticket has a hole for every rule it matches. Three
 * pins, one for each rule, come up under it, and one bar moves them along slots that part toward the
 * three teams. A pin that finds its hole takes the ticket along. With two in their holes the slots pull
 * it two ways, so it stays where it is, and a question comes out instead.
 *
 * A wheel moves the bar there and back, once around for every ticket. `along` is the way the bar goes
 * and `across` the way the teams are apart: down and right on a wide slab, right and down on a tall one.
 */

/** What the code asks when a ticket matches the rules for the network and for a managed device. */
export const question =
  'Do other devices on the same network also disconnect when the managed device does?';

/**
 * Made up, and short enough for a card. `rules` and `returned` are what the repository's own code (commit
 * d949a2e) gives for them as a ticket's description: the rules that match, and the object it returns.
 */
export const tickets = [
  {
    words: ['VPN drops only', 'on my managed', 'laptop'],
    rules: [1],
    returned: [
      ['status', 'recommended'],
      ['team', 'Endpoint Support'],
      ['evidence', 'VPN drops only on my managed laptop'],
      [
        'rationale',
        'Endpoint Support owns VPN failures isolated to a managed device or client.',
      ],
    ],
  },
  {
    words: ['Five people on', 'office Wi-Fi', 'lost connection'],
    rules: [0],
    returned: [
      ['status', 'recommended'],
      ['team', 'Network Operations'],
      ['evidence', 'Five people on office Wi-Fi lost connection'],
      [
        'rationale',
        'Network Operations owns connectivity disruptions affecting multiple people on a shared network.',
      ],
    ],
  },
  {
    words: ['MFA enrollment', 'fails after an', 'account reset'],
    rules: [2],
    returned: [
      ['status', 'recommended'],
      ['team', 'Identity & Access'],
      ['evidence', 'MFA enrollment fails after an account reset'],
      [
        'rationale',
        'Identity & Access owns MFA enrollment failures after account resets.',
      ],
    ],
  },
  {
    words: [
      'Office Wi-Fi is',
      'down. My VPN',
      'drops only on a',
      'managed laptop',
    ],
    rules: [0, 1],
    returned: [
      ['status', 'conflict'],
      [
        'competingEvidence',
        'Network Operations: Office Wi-Fi is down.',
        'Endpoint Support: My VPN drops only on a managed laptop',
      ],
      ['question', question],
    ],
  },
];

export type Spot = [across: number, along: number];

export interface Plan {
  wide: boolean;
  /** Where a ticket is read: its middle, from the back's top left corner. */
  x: number;
  y: number;
  /** From one team to the next, and from one ticket to the next. */
  pitch: number;
  /** Sizes are across, then along. */
  ticket: Spot;
  pocket: Spot;
  /** The slip with the question: how wide and how high, as one reads it. */
  slip: [width: number, height: number];
  /** Where a pocket's middle is, along. */
  far: number;
  /** From a ticket's middle: the hole it is moved to its place by, and the first line of rule holes. */
  hang: Spot;
  reach: number;
  /** Between two rules' holes, and a pin's radius. */
  apart: number;
  stud: number;
  /** How far the bar goes, and where on that way the slots part: from, for how long, how softly. */
  travel: number;
  start: number;
  zone: number;
  ramp: number;
  /** The wheel that moves the bar, and the one at the slab's edge that turns it. */
  wheel: { spot: Spot; radius: number; behind: number };
  thumb: { spot: Spot; radius: number };
  /** Where the front has a light for each team, along. */
  light: number;
}

export function planOf({ width, height }: Design): Plan {
  return width > height
    ? {
        wide: true,
        x: 392,
        y: 219,
        pitch: 214,
        ticket: [188, 142],
        pocket: [194, 194],
        slip: [184, 118],
        far: 426,
        hang: [0, -57],
        reach: 53,
        apart: 52,
        stud: 7,
        travel: 382,
        start: 6,
        zone: 255,
        ramp: 60,
        wheel: { spot: [0, 214], radius: 230, behind: 30 },
        thumb: { spot: [-325, 214], radius: 95 },
        light: 338,
      }
    : {
        wide: false,
        x: 87,
        y: 285 + (height - 590) / 2,
        pitch: 90,
        ticket: [76, 126],
        pocket: [80, 98],
        slip: [126, 104],
        far: 208,
        hang: [-32, -8],
        reach: 51,
        apart: 24,
        stud: 4.5,
        travel: 190,
        start: 3,
        zone: 93,
        ramp: 24,
        wheel: { spot: [0, 128], radius: 115, behind: 18 },
        thumb: { spot: [0, -42], radius: 55 },
        light: 121,
      };
}

/**
 * The window in the front, over the same place: it shows one ticket after another. From the front's top
 * left corner; `next` is from one ticket to the one after it, and `deep` how far under the surface they are.
 */
export function windowOf(plan: Plan, { width }: Design) {
  const size = (spot: Spot): [number, number] =>
    plan.wide ? spot : [spot[1], spot[0]];
  const [w, h] = size(plan.ticket);
  const gap = plan.wide ? 30 : 20;
  return {
    x: width - plan.x,
    y: plan.y,
    ticket: [w, h] as [number, number],
    size: [w + (plan.wide ? 14 : 10), h + (plan.wide ? 14 : 10)] as [
      number,
      number,
    ],
    next: (plan.wide ? [w + gap, 0] : [0, -h - gap]) as [number, number],
    deep: 9.4,
    /** One light for each team, in the order of the rules. */
    lights: [-1, 0, 1].map((team) => {
      const [x, y] = size([team * plan.pitch, plan.light]);
      return { x: width - plan.x - x, y: plan.y + y };
    }),
    radius: plan.wide ? 23 : 12,
  };
}

/**
 * What the eye sees of something under the front's window, laid out as if it were on the surface: how much
 * smaller it looks, and how far to the right and down.
 */
export function underWindow(plan: Plan, design: Design, eye: Eye) {
  const { x, y, deep } = windowOf(plan, design);
  const scale = eye.distance / (eye.distance + deep);
  return {
    scale,
    across: (eye.x + design.width / 2 - x) * (1 - scale),
    down: (design.height / 2 - y - eye.y) * (1 - scale),
  };
}

/** How far a slot has left its first line after so much of the bar's way, and how fast it leaves it. */
export function parted({ pitch, start, zone, ramp }: Plan, along: number) {
  const most = pitch / (zone - ramp);
  const way = clamp(along - start, 0, zone);
  if (way < ramp)
    return { by: (most * way ** 2) / (2 * ramp), slope: (most * way) / ramp };
  if (way > zone - ramp)
    return {
      by: pitch - (most * (zone - way) ** 2) / (2 * ramp),
      slope: (most * (zone - way)) / ramp,
    };
  return { by: most * (way - ramp / 2), slope: most };
}

/** Where a rule's pin is, from the middle of the ticket that is read. */
export const pinAt = (plan: Plan, rule: number, along: number): Spot => [
  (rule - 1) * (plan.apart + parted(plan, along).by),
  plan.reach + along,
];

/** How far two pins can take a ticket before their slots pull it apart: the play of its holes. */
export function stuckAt({ pitch, start, zone, ramp, stud }: Plan) {
  return start + Math.sqrt((ramp * stud * (zone - ramp)) / pitch);
}

/** A ticket's time: at 0 the bar is at the teams, at a half it is under the ticket, at 1 it is back. */
const FEED = [0.08, 0.42];
const UP = [0.46, 0.53];
const DOWN = [0.985, 1.02];
const ASK = [0.66, 0.9];

const between = ([from, to]: number[], time: number) => smooth(from, to, time);
/** The bar's way back to the ticket and out to the teams again, as the wheel's crank gives it. */
const crank = (time: number) => (1 + Math.cos(2 * Math.PI * time)) / 2;

export type Answer = 'reading' | 'one' | 'more';

export interface Sorting {
  /** How far around the wheel is, in turns. */
  turns: number;
  /** How far the bar is out, in design units. */
  bar: number;
  /** For each rule's pin: 0 is under a ticket, 1 is through its hole. */
  up: number[];
  /** The pin that brings the next ticket: where it is on its way, 0 to 1, and how far it is up. */
  feed: { way: number; up: number };
  tickets: {
    at: Spot;
    /** Radians, from across toward along. */
    turn: number;
    /** 1 on the pile, 0 where it is read and in a pocket. */
    pile: number;
  }[];
  /** For each team, how far the ticket that was just read has got to it. */
  taken: number[];
  /** Which ticket the front shows: 0.5 is halfway from the first to the second. */
  shown: number;
  /** What the code does with the ticket, and the ticket that it does it with. */
  answer: Answer;
  about: number;
  asks: number;
}

/** The whole machine at one moment. `time` counts tickets: 1.5 is halfway through the second one. */
export function sortingAt(plan: Plan, time: number): Sorting {
  const now = clamp(time, 0, tickets.length);
  const index = Math.min(tickets.length - 1, Math.floor(now));
  const age = now - index;
  const { travel, start, reach } = plan;
  const stuck = stuckAt(plan);
  const bar = travel * crank(now);

  /** How far a ticket's pins have taken it. */
  const wayOf = (i: number) => {
    const own = now - i;
    if (own <= 0.5) return 0;
    return own >= 1 ? travel : travel * crank(own);
  };
  /** The pins of a ticket with two matches slip out of it as soon as they pull it two ways. */
  const slipOf = (way: number) => smooth(stuck - 2, stuck + 5, way);

  const up = [0, 1, 2].map((rule) =>
    Math.max(
      ...tickets.map(({ rules }, i) => {
        if (!rules.includes(rule)) return 0;
        const own = now - i;
        const through = between(UP, own) - between(DOWN, own);
        return rules.length > 1 ? through * (1 - slipOf(wayOf(i))) : through;
      }),
    ),
  );

  // The code still has the last ticket until the next one starts to come.
  const about = age < FEED[0] && index ? index - 1 : index;
  const reading = about === index && age < UP[0];

  // The bringing pin goes back for the next ticket while the bar takes this one along.
  const next = index + 1 < tickets.length;
  const brought = between(FEED, age);
  const home = next ? between([0.58, 0.92], age) : 0;
  const feed = {
    way: age < 0.5 ? brought : 1 - home,
    up: between([0.02, 0.07], age) - between([0.43, 0.48], age),
  };

  return {
    turns: now,
    bar,
    up,
    feed,
    tickets: tickets.map(({ rules }, i) => {
      const own = now - i;
      const come = between(FEED, own);
      const way = wayOf(i);
      const one = rules.length === 1;
      const side = one ? rules[0] - 1 : 0;
      // It slides over the ones under it, and comes down when it has left them.
      const pile = 1 - smooth(0.88, 1, come);
      if (way <= 0) return { at: [-plan.pitch * (1 - come), 0], turn: 0, pile };
      if (!one) {
        const moved = Math.min(way, stuck);
        return {
          at: [0, moved],
          turn: 0.03 * smooth(stuck + 2, stuck + 30, way),
          pile,
        };
      }
      // It hangs on one pin, so it trails a little behind it.
      const swing = Math.sin(
        Math.PI * clamp((way - start) / (plan.zone + start * 2)),
      );
      const turn = -side * 0.085 * swing;
      const [across, along] = pinAt(plan, rules[0], way);
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const hole = side * plan.apart;
      return {
        at: [across - (hole * c - reach * s), along - (hole * s + reach * c)],
        turn,
        pile,
      };
    }),
    taken: [0, 1, 2].map((team) =>
      Math.max(
        ...tickets.map(({ rules }, i) => {
          if (!rules.includes(team)) return 0;
          const own = now - i;
          const way = wayOf(i) / travel;
          // With two matches both teams start to show, and neither one does in the end.
          if (rules.length > 1)
            return (
              0.3 * (smooth(0, stuck / travel, way) - between([0.6, 0.72], own))
            );
          return smooth(0.12, 0.8, way) * (1 - between([1.08, 1.24], own));
        }),
      ),
    ),
    shown: index - 1 + brought,
    answer: reading
      ? 'reading'
      : tickets[about].rules.length > 1
        ? 'more'
        : 'one',
    about,
    asks: tickets[index].rules.length > 1 ? between(ASK, age) : 0,
  };
}

/**
 * Where scrolling has the machine. The first ticket goes to its team while the slab arrives, so whoever gets
 * there sees an answer; the others come in its hold.
 */
const FIRST = 0.92;
export const sortTime = (arrived: number, held: number) =>
  FIRST * smooth(0.3, 1, arrived) +
  (tickets.length - FIRST) * clamp(held / 0.94);
