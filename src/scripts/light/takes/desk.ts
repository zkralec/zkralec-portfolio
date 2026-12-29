/**
 * What the takes on Ticket Triage share. A scene is a ticket and what came of it. The light writes the
 * sentences, reads them, takes them along to where they end up, strikes them out, and runs on to a team's
 * name with a thread behind it.
 */
import { inkOf } from '../ink';
import { build, goTo, light, steer, type Build, type Script } from '../light';
import { ease, passOver, type Crossing } from '../path';
import {
  blockOf,
  drawBlock,
  endOf,
  measure,
  show,
  wipe,
  type Block,
  type Frame,
  type Piece,
} from '../piece';
import type { Again, Renderer } from '../render';
import type { Box, Place } from '../rest';
import { view, within } from '../view';

/** How long a line takes to its new place, and how much later than the last the first one leaves. */
const MOVES = 0.44;
const TRAILS = 0.07;
/** The light hurries between its jobs. */
export const HURRY = 2.8;
/** What's left of a sentence that didn't decide it, where it stays: enough to read, with AA's contrast. */
export const DIM = 0.9;
/** How long it takes what's no longer true to go dark. */
const LEAVES = 0.3;

/** What the light found, all of it lit already: the sentence that decided, or one that didn't. */
const KEPT: Again = { clock: 60, rest: 1, tint: 0.62 };
const SPARED: Again = { clock: 60, rest: DIM, tint: 0 };

export interface Scene {
  element: HTMLElement;
  /** Its sentences as they come in, one under the other, and as they end up. */
  list: Block[];
  last: Block[];
  /** The one that decided it, if one did. */
  decided: number;
  /** Two sentences that pull apart, and the teams they pull to. */
  sides: Block[];
  leans: Block[];
  team?: Block;
  asks?: Block;
  acts: Block[];
  known: boolean;
}

const all = (element: HTMLElement, selector: string) => [
  ...element.querySelectorAll<HTMLElement>(selector),
];

export function sceneOf(element: HTMLElement): Scene {
  const says = all(element, '[data-says]');
  const [team] = all(element, '[data-team]');
  const [asks] = all(element, '[data-asks]');
  return {
    element,
    list: says.map((each) => blockOf(each, 0.12)),
    last: says.map((each) => blockOf(each, 0.3)),
    decided: says.findIndex((each) => each.matches('.decided')),
    sides: all(element, '[data-side]').map((each) => blockOf(each, 0.12)),
    leans: all(element, '[data-leans]').map((each) =>
      blockOf(each, 0.1, { big: true }),
    ),
    team: team && blockOf(team, 0.42, { big: true }),
    asks: asks && blockOf(asks, 0.5, { big: true }),
    acts: all(element, '[data-acts]').map((each) => blockOf(each, 0.1)),
    known: false,
  };
}
/** Everything it can have on the page. */
export const partsOf = ({
  list,
  last,
  sides,
  leans,
  team,
  asks,
  acts,
}: Scene): Block[] =>
  [list, last, sides, leans, team ?? [], asks ?? [], acts].flat();

/** A word on its way from one place and size to another. */
interface Way {
  from: Box;
  to: Box;
  late: number;
  round: boolean;
}
interface Move {
  from: Block;
  to: Block;
  look: Again;
  ways: Way[];
}

const between = (a: number, b: number, part: number) => a + (b - a) * part;

/**
 * Each word's way. Words that share a line on both ends go together. Those that come round from the end of
 * one line to the start of the next go dark on the way, since they pass through others.
 */
function waysOf(start: Block, goal: Block): Way[] {
  const from = start.letters?.ink.words ?? [];
  const to = goal.letters?.ink.words ?? [];
  let group = 0;
  const ways = to.map((box, i) => {
    const parts =
      i > 0 &&
      (Math.abs(from[i].top - from[i - 1].top) > 4 ||
        Math.abs(box.top - to[i - 1].top) > 4);
    if (parts) group++;
    const alone = !to.some(
      (other, k) =>
        Math.abs(other.top - box.top) < 4 &&
        Math.abs(from[k].top - from[i].top) > 4,
    );
    const round = !alone && from[i].left > box.left + 20;
    return { from: from[i], to: box, late: group, round };
  });
  // The last line leaves first, with the light, and the others follow it.
  for (const way of ways) way.late = (1 - way.late / (group || 1)) * TRAILS;
  return ways;
}

export function createDesk(renderer: Renderer, made: Piece) {
  let clock = 0;
  /** What the light has read lately, and how bright that leaves what isn't marked. */
  let readings: (Build & { lines: Crossing[]; rest: number })[] = [];
  let moves: Move[] = [];
  let moved = -1;
  /** Blocks that have arrived where they end up, how they look there, and when they did. */
  const placed = new Map<Block, { look: Again; at: number }>();
  /** The lines the light has struck out, each with what it's through. */
  let strikes: (Build & { lines: Crossing[]; through: Block })[] = [];
  /** Blocks of the scene before that are still there, and those on their way out. */
  const lingers = new Set<Block>();
  const leaving = new Set<Block>();
  /** What the light leaves on its way to a name. It fades, and the two are what stays. */
  let threads: { x: number; y: number; at: number }[][] = [];

  /** Where a word is by now, and how bright. The lines come apart first, then slide and grow. */
  function place({ from, to, late, round }: Way) {
    const u = Math.min(1, Math.max(0, (moved - late) / MOVES));
    const part = u * u * u * (u * (6 * u - 15) + 10);
    const middle = between(
      (from.top + from.bottom) / 2,
      (to.top + to.bottom) / 2,
      1 - (1 - u) ** 3,
    );
    const half = between(from.bottom - from.top, to.bottom - to.top, part) / 2;
    return {
      left: between(from.left, to.left, part),
      right: between(from.right, to.right, part),
      top: middle - half,
      bottom: middle + half,
      shine: round ? Math.max(0, Math.abs(2 * part - 1) * 2 - 1) : 1,
    };
  }

  function drawStrikes() {
    const { shine } = made;
    for (const { lines, through, clock: at } of strikes) {
      if (at < 0) continue;
      const size = through.letters?.ink.size ?? 20;
      const wide = Math.min(2.4, Math.max(1.2, size * 0.055));
      const lit = shine * (1 - through.out);
      for (const { pass, box } of lines) {
        const u = (at - pass.at) / pass.lasts;
        if (u <= 0) continue;
        const inside = (x: number) =>
          Math.min(box.right + 5, Math.max(box.left - 5, x));
        const from = inside(pass.from);
        const to = inside(pass.from + (pass.to - pass.from) * ease(u));
        if (Math.abs(to - from) < 1) continue;
        renderer.stroke(from, pass.y, to, pass.y, wide, wide, lit, lit);
      }
    }
    renderer.drawStrokes(made.color, 0);
  }
  function drawThreads() {
    for (const thread of threads)
      for (let i = 4; i < thread.length; i += 4) {
        const a = thread[i - 4];
        const b = thread[i];
        const old = clock - b.at;
        const heat =
          (0.66 * Math.exp(-old / 0.4) + 0.34 * Math.exp(-((old / 1.6) ** 2))) *
          made.shine;
        if (heat > 0.01)
          renderer.stroke(a.x, a.y, b.x, b.y, 0.75, 0.75, heat, heat);
      }
    renderer.drawStrokes(made.color, 0);
  }

  const overLines = (blocks: Block[], haste: number) =>
    passOver(
      blocks.flatMap(({ letters }) => letters?.ink.lines ?? []),
      {
        lasts: (width) => 0.04 + width / haste,
        // Under the words, the way a finger goes along.
        y: (line) => line.bottom,
      },
    );
  const moveOf = (from: Block, to: Block, look: Again): Move => ({
    from,
    to,
    look,
    ways: waysOf(from, to),
  });
  function begin(next: Move[]) {
    moves = next;
    moved = 0;
    for (const { from, to } of moves) {
      desk.fresh([from, to]);
      show(to);
    }
  }
  function arrive() {
    for (const { to, look } of moves) placed.set(to, { look, at: clock });
    moves = [];
  }

  const desk = {
    /** Takes a scene's letters off the page. */
    learn(scene: Scene) {
      const { element, list } = scene;
      // Its sentences as they come in are only ever on the canvas, so the page takes that shape just for this.
      element.toggleAttribute('data-list', true);
      const inks = list.map((each) => inkOf(each.element, view.density));
      const lines = inks.reduce(
        (sum, ink) => sum + (ink?.lines.length ?? 0),
        0,
      );
      // They're written from the side the reading starts on, and back to it.
      const side = lines % 2 ? 'left' : 'right';
      list.forEach((each, i) => {
        each.ends = { from: side, to: side };
        measure(renderer, each, inks[i]);
      });
      element.toggleAttribute('data-list', false);
      for (const each of partsOf(scene))
        if (!list.includes(each)) measure(renderer, each);
      scene.known = true;
    },

    /** The light reads: what's marked stays lit, and the rest goes down to this. */
    *read(blocks: Block[], rest = 0, haste = 7200): Script {
      const next = {
        ...overLines(blocks, haste),
        clock: -1,
        done: false,
        rest,
      };
      readings = [...readings.slice(-3), next];
      yield* build(next, HURRY);
    },
    /** It goes over them once more, which changes nothing. */
    *glance(blocks: Block[], haste = 9000): Script {
      yield* build(
        { ...overLines(blocks, haste), clock: -1, done: false },
        HURRY,
      );
    },

    /** Moves sentences to where they end up when none of them decided it. The light heads somewhere meanwhile. */
    *shift(pairs: [from: Block, to: Block][], goal: () => Place): Script {
      begin(pairs.map(([from, to]) => moveOf(from, to, SPARED)));
      while (moved < MOVES + TRAILS) {
        const dt = yield;
        moved += dt * light.rate;
        steer(goal(), dt, 1.2);
      }
      arrive();
    },
    /** Takes a sentence to where it ends up, by its end, and others out of its way. */
    *carry(
      from: Block,
      to: Block,
      others: [from: Block, to: Block][] = [],
    ): Script {
      const first = moveOf(from, to, KEPT);
      begin([first, ...others.map(([a, b]) => moveOf(a, b, SPARED))]);
      const { ways } = first;
      if (!ways.length) return arrive();
      const last = ways[ways.length - 1];
      const end = endOf(to);
      const offX = light.x - last.from.right;
      const offY = light.y - (last.from.top + last.from.bottom) / 2;
      while (moved < MOVES + TRAILS) {
        const dt = yield;
        moved += dt * light.rate;
        const { right, top, bottom } = place(last);
        const part = Math.min(1, moved / MOVES);
        const at = within({
          x: right + between(offX, end.x - last.to.right, part),
          y:
            (top + bottom) / 2 +
            between(offY, end.y - (last.to.top + last.to.bottom) / 2, part),
        });
        light.vx = (at.x - light.x) / dt;
        light.vy = (at.y - light.y) / dt;
        light.x = at.x;
        light.y = at.y;
      }
      arrive();
    },
    /** The same without the way there. */
    put(to: Block, decided: boolean) {
      show(to);
      placed.set(to, { look: decided ? KEPT : SPARED, at: clock - 9 });
    },

    /** Goes through a sentence's lines, and leaves a line in each. */
    *strike(through: Block): Script {
      const mark = {
        ...passOver(through.letters?.ink.lines ?? [], {
          lasts: (width) => 0.04 + width / 7200,
          y: ({ top, bottom }) => top + (bottom - top) * 0.56,
        }),
        clock: -1,
        done: false,
        through,
      };
      strikes.push(mark);
      yield* build(mark, HURRY);
    },
    /** What there is of a scene stays for now, though the page has moved on to the next one. */
    hold(blocks: Block[]) {
      moves = [];
      for (const each of blocks)
        if (each.clock >= 0 && !leaving.has(each)) lingers.add(each);
    },
    /** What's no longer true goes dark, row by row, while the light goes on. */
    leave(blocks: Block[]) {
      for (const each of blocks) {
        lingers.delete(each);
        if (each.clock >= 0) leaving.add(each);
      }
    },
    /** These are about to be built, even if they were still on their way out. */
    fresh(blocks: Block[]) {
      for (const each of blocks) {
        lingers.delete(each);
        leaving.delete(each);
        placed.delete(each);
        wipe(each);
        each.out = 0;
      }
    },

    /** Runs somewhere, leaving a thread. */
    *run(to: () => Place, near = 10, power = HURRY): Script {
      const thread: (typeof threads)[number] = [];
      threads.push(thread);
      if (threads.length > 3) threads.shift();
      const across = goTo(to, near, power);
      while (true) {
        const dt = yield;
        if (across.next(dt).done) return;
        thread.push({ x: light.x, y: light.y, at: clock });
      }
    },

    clear() {
      readings = [];
      moves = [];
      moved = -1;
      placed.clear();
      strikes = [];
      threads = [];
      desk.fresh([...lingers, ...leaving]);
    },

    tick(dt: number) {
      clock += dt;
      for (const each of [...readings, ...strikes, ...lingers, ...leaving])
        if (each.done) each.clock += dt;
      for (const each of leaving) {
        each.out = Math.min(1, each.out + dt / LEAVES);
        if (each.out < 1) continue;
        leaving.delete(each);
        strikes = strikes.filter(({ through }) => through !== each);
        placed.delete(each);
        wipe(each);
        each.out = 0;
      }
    },

    /** `glow`: how white-hot a block is right now, 0 to 1. */
    draw(blocks: Block[], frame: Frame, glow?: (each: Block) => number) {
      for (const each of new Set([...blocks, ...lingers, ...leaving])) {
        const move = moves.find(({ to }) => to === each);
        const there = placed.get(each);
        if (move)
          for (const way of move.ways) {
            const to = place(way);
            drawBlock(renderer, made, each, frame, {
              again: move.look,
              heat: move.look === KEPT ? 0.85 : 0,
              // A glow would end at each word's edges.
              halo: 0,
              shine: made.shine * to.shine,
              part: { from: way.to, to },
            });
          }
        else if (there)
          drawBlock(renderer, made, each, frame, {
            again: there.look,
            // It cools once it's there.
            heat:
              there.look === KEPT
                ? 0.85 * Math.exp(-(clock - there.at) / 0.34)
                : 0,
            halo: 0,
          });
        else {
          const own = ({ box }: Crossing) =>
            each.letters?.ink.lines.includes(box);
          const read = readings.findLast(
            ({ lines, clock: at }) => at >= 0 && lines.some(own),
          );
          drawBlock(renderer, made, each, frame, {
            heat: glow?.(each) ?? 0,
            again: read && {
              lines: read.lines.filter(own),
              clock: read.clock,
              rest: read.rest,
              tint: 0.62,
            },
          });
        }
      }
      drawStrikes();
      drawThreads();
    },
  };
  return desk;
}
export type Desk = ReturnType<typeof createDesk>;

/** The dot of a question mark at the very end: where the light waits for an answer. */
export function dotOf({ letters }: Block): Place {
  if (!letters) return { x: light.x, y: light.y };
  const { size, baseline, end, ink } = letters.ink;
  const across = ink(baseline - size * 0.09, baseline - size * 0.02);
  return {
    x: (across?.[1] ?? end.x) - size * 0.062,
    y: baseline - size * 0.062,
  };
}
