/**
 * Where Ticket Triage's tickets are read. A scene is a ticket and what came of it. The light writes its
 * sentences, reads them, takes them along to where they end up, and runs on to a team's name with a thread
 * behind it.
 */
import { inkOf } from '../ink';
import { build, goTo, light, steer, type Build, type Script } from '../light';
import { passOver, type Crossing } from '../path';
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
/** What's left of a sentence that didn't decide it: enough to read, with AA's contrast. */
const DIM = 0.9;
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
  team?: Block;
  asks?: Block;
  /**
   * Its opening words, if they can be swapped, and its sentences while they're new: the first one large, as if
   * it decided it.
   */
  who?: { button: HTMLButtonElement; words: Block; large: Block[] };
  known: boolean;
}

const all = (element: HTMLElement, selector: string) => [
  ...element.querySelectorAll<HTMLElement>(selector),
];

export function sceneOf(element: HTMLElement): Scene {
  const says = all(element, '[data-says]');
  const [team] = all(element, '[data-team]');
  const [asks] = all(element, '[data-asks]');
  const button = element.querySelector<HTMLButtonElement>('[data-who]');
  const last = says.map((each) => blockOf(each, 0.3));
  const decided = says.findIndex((each) => each.matches('.decided'));
  return {
    element,
    list: says.map((each) => blockOf(each, 0.12)),
    last,
    decided,
    team: team && blockOf(team, 0.42, { big: true }),
    asks: asks && blockOf(asks, 0.5, { big: true }),
    who: button
      ? {
          button,
          words: blockOf(button, 0.24),
          large: decided < 0 ? says.map((each) => blockOf(each, 0.3)) : last,
        }
      : undefined,
    known: false,
  };
}
/** Everything it can have on the page. What stays comes last, since that's where its links are. */
export const partsOf = ({ list, last, team, asks, who }: Scene): Block[] => [
  ...new Set(
    [
      who?.words ?? [],
      list,
      who?.large.filter((each) => !last.includes(each)) ?? [],
      last,
      team ?? [],
      asks ?? [],
    ].flat(),
  ),
];

/** A word on its way from one place and size to another. */
interface Way {
  from: Box;
  to: Box;
  late: number;
  round: boolean;
}
interface Move {
  to: Block;
  look: Again;
  ways: Way[];
}
type Pair = [from: Block, to: Block];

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
const moveOf = ([from, to]: Pair, look: Again): Move => ({
  to,
  look,
  ways: waysOf(from, to),
});

export function createDesk(renderer: Renderer, made: Piece) {
  let clock = 0;
  /** What the light has read lately. */
  let readings: (Build & { lines: Crossing[] })[] = [];
  let moves: Move[] = [];
  let moved = -1;
  /** They move by themselves, while the light does something else. */
  let slides = false;
  /** Blocks that have arrived where they end up, how they look there, and when they did. */
  const placed = new Map<Block, { look: Again; at: number }>();
  /** Blocks of which only what's below this shows, while the light writes something new above. */
  const lower = new Map<Block, number>();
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
  function begin(pairs: Pair[], next: Move[]) {
    moves = next;
    moved = 0;
    slides = false;
    for (const [from, to] of pairs) {
      desk.fresh([from, to]);
      show(to);
    }
  }
  function arrive() {
    for (const { to, look } of moves) placed.set(to, { look, at: clock });
    moves = [];
    slides = false;
  }

  const desk = {
    /** Takes a scene's letters off the page. */
    learn(scene: Scene) {
      const { element, list, last, who } = scene;
      /** The page takes a shape only the canvas ever shows, just for this. */
      const as = (shape: string, blocks: Block[]) => {
        element.toggleAttribute(shape, true);
        const inks = blocks.map((each) => inkOf(each.element, view.density));
        element.toggleAttribute(shape, false);
        return inks;
      };
      const inks = as('data-list', list);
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
      if (who) {
        const { words, large } = who;
        const some = large === last ? [words] : [words, ...large];
        as('data-large', some).forEach((ink, i) =>
          measure(renderer, some[i], ink),
        );
      }
      for (const each of [...last, scene.team, scene.asks])
        if (each) measure(renderer, each);
      scene.known = true;
    },

    /** The light reads: what's marked stays lit, and the rest goes down a little. */
    *read(blocks: Block[]): Script {
      const next = { ...overLines(blocks, 5600), clock: -1, done: false };
      readings = [...readings.slice(-3), next];
      yield* build(next, HURRY);
    },
    /** It goes over them once more, which changes nothing. */
    *glance(blocks: Block[]): Script {
      yield* build(
        { ...overLines(blocks, 9000), clock: -1, done: false },
        HURRY,
      );
    },

    /** Moves sentences to where they end up when none of them decided it. The light heads somewhere meanwhile. */
    *shift(pairs: Pair[], goal: () => Place): Script {
      begin(
        pairs,
        pairs.map((pair) => moveOf(pair, SPARED)),
      );
      while (moved < MOVES + TRAILS) {
        const dt = yield;
        moved += dt * light.rate;
        steer(goal(), dt, 1.2);
      }
      arrive();
    },
    /** The same, by themselves. */
    slide(pairs: Pair[]) {
      begin(
        pairs,
        pairs.map((pair) => moveOf(pair, SPARED)),
      );
      slides = true;
    },
    /** Takes a sentence to where it ends up, by its end, and others out of its way. */
    *carry([from, to]: Pair, others: Pair[]): Script {
      const first = moveOf([from, to], KEPT);
      begin(
        [[from, to], ...others],
        [first, ...others.map((pair) => moveOf(pair, SPARED))],
      );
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
    /** The same without the way there. It flashes if the light has just found it. */
    put(to: Block, decided: boolean, found = false) {
      show(to);
      placed.set(to, {
        look: decided ? KEPT : SPARED,
        at: found ? clock : clock - 9,
      });
    },

    /**
     * Writes a ticket's new opening words where the old ones were. What comes after them stays, and is there
     * to be read again.
     */
    *write(sentence: Block, words: Block): Script {
      const [line] = words.letters?.ink.lines ?? [];
      show(sentence);
      if (line) lower.set(sentence, line.bottom);
      yield* build(words, HURRY);
      lower.delete(sentence);
    },

    /** What there is of a scene stays for now, though the page has moved on to the next one. */
    hold(blocks: Block[]) {
      if (moves.length) arrive();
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
        lower.delete(each);
        wipe(each);
        each.out = 0;
      }
    },

    /** Runs somewhere, leaving a thread. */
    *run(to: () => Place): Script {
      const thread: (typeof threads)[number] = [];
      threads = [...threads.slice(-2), thread];
      const across = goTo(to, 10, HURRY);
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
      slides = false;
      placed.clear();
      lower.clear();
      threads = [];
      desk.fresh([...lingers, ...leaving]);
    },

    tick(dt: number) {
      clock += dt;
      if (slides) {
        moved += dt;
        if (moved >= MOVES + TRAILS) arrive();
      }
      for (const each of [...readings, ...lingers, ...leaving])
        if (each.done) each.clock += dt;
      for (const each of leaving) {
        each.out = Math.min(1, each.out + dt / LEAVES);
        if (each.out < 1) continue;
        leaving.delete(each);
        placed.delete(each);
        lower.delete(each);
        wipe(each);
        each.out = 0;
      }
    },

    draw(blocks: Block[], frame: Frame) {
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
          const from = lower.get(each);
          const ink = each.letters?.ink;
          const rest = from !== undefined &&
            ink && {
              left: ink.x,
              right: ink.x + ink.width,
              top: from,
              bottom: ink.y + ink.height,
            };
          drawBlock(renderer, made, each, frame, {
            part: rest ? { from: rest, to: rest } : undefined,
            again: read && {
              lines: read.lines.filter(own),
              clock: read.clock,
              rest: DIM,
              tint: 0.62,
            },
          });
        }
      }
      drawThreads();
    },
  };
  return desk;
}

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
