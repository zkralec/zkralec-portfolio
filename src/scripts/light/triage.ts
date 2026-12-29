/**
 * Ticket Triage. The light writes a ticket's three sentences and reads each one. The two that didn't decide
 * it fade, and it takes the one that did to the middle, where it grows, and runs on to the team's name.
 */
import { inkOf } from './ink';
import { build, entry, goTo, light, type Build, type Script } from './light';
import { passOver, type Crossing } from './path';
import {
  block,
  drawBlock,
  endOf,
  extentOf,
  find,
  measure,
  piece,
  show,
  wipe,
  type Block,
  type Frame,
} from './piece';
import type { Again, Renderer } from './render';
import type { Box } from './rest';
import { view, within } from './view';

/** How long a line of it takes to its new place, and how much later than the last the first one leaves. */
const MOVES = 0.44;
const TRAILS = 0.07;
/** There's a lot to do in three seconds, so the light hurries between its jobs. */
const HURRY = 2.8;

export function createTriage(renderer: Renderer) {
  const words = block('triage', 'words', 0.34);
  const sentences = ['first', 'second', 'third'].map((ink) =>
    block('triage', ink, 0.12),
  );
  /** The third again, as it ends up: large, in the middle. */
  const decided = block('triage', 'third', 0.3);
  const team = block('triage', 'team', 0.42, { big: true });
  const made = piece(renderer, 'triage', [words, ...sentences, decided, team]);
  const ticket = find('[data-ticket]');

  /** The light reads: a crossing for each line of text. */
  const read: Build & { lines: Crossing[] } = {
    lines: [],
    clock: -1,
    done: false,
  };
  /** Which of those lines are a sentence's own. */
  const linesOf = ({ letters }: Block) =>
    read.lines.filter(({ box }) => letters?.ink.lines.includes(box));

  /** Seconds since the sentence set off for the middle, or -1. */
  let moved = -1;
  /**
   * Each word's way there. Words that share a line on both ends go together. Those that come round from the
   * end of one line to the start of the next go dark on the way, since they pass through others.
   */
  let ways: { from: Box; to: Box; late: number; round: boolean }[] = [];
  function measureWays() {
    const from = sentences[2].letters?.ink.words ?? [];
    const to = decided.letters?.ink.words ?? [];
    let group = 0;
    ways = to.map((box, i) => {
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
  }
  const between = (a: number, b: number, part: number) => a + (b - a) * part;
  /** Where a word is by now, and how bright. The lines come apart first, then slide and grow. */
  function placed({ from, to, late, round }: (typeof ways)[number]) {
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

  /** What the light leaves on its way to the team's name. It fades, and the two are what stays. */
  const thread: { x: number; y: number; at: number }[] = [];
  let clock = 0;
  function drawThread() {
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

  function drawMoving(frame: Frame) {
    for (const way of ways) {
      const to = placed(way);
      drawBlock(renderer, made, decided, frame, {
        again: kept,
        heat: 0.85,
        // A glow would end at each word's edges.
        halo: 0,
        shine: made.shine * to.shine,
        part: { from: way.to, to },
      });
    }
  }
  /** Read already, all of it. */
  const kept: Again = { clock: 60, rest: 1, tint: 0.62 };

  return Object.assign(made, {
    extent: () => extentOf(made.blocks.map((each) => each.plan)),
    measure() {
      thread.length = 0;
      measure(renderer, words);
      // The three sentences are only ever on the canvas, so the page takes that shape just to be measured.
      ticket.toggleAttribute('data-list', true);
      const inks = sentences.map(({ element }) => inkOf(element, view.density));
      const lines = inks.reduce(
        (sum, ink) => sum + (ink?.lines.length ?? 0),
        0,
      );
      // They're written from the side the reading starts on, and back to it.
      const side = lines % 2 ? 'left' : 'right';
      sentences.forEach((each, i) => {
        each.ends = { from: side, to: side };
        measure(renderer, each, inks[i]);
      });
      Object.assign(
        read,
        passOver(
          sentences.flatMap(({ letters }) => letters?.ink.lines ?? []),
          {
            lasts: (width) => 0.04 + width / 7200,
            // Under the words, the way a finger goes along.
            y: (line) => line.bottom,
          },
        ),
      );
      ticket.toggleAttribute('data-list', false);
      measure(renderer, decided);
      measure(renderer, team);
      measureWays();
    },
    *script(): Script {
      yield* build(words);
      light.vx = -1500;
      for (const each of [...sentences].reverse()) yield* build(each, HURRY);
      yield* build(read, HURRY);
      // The light takes it along by its end.
      wipe(sentences[2]);
      show(decided);
      moved = 0;
      const last = ways[ways.length - 1];
      const end = endOf(decided);
      const offX = light.x - last.from.right;
      const offY = light.y - (last.from.top + last.from.bottom) / 2;
      while (moved < MOVES + TRAILS) {
        const dt = yield;
        moved += dt * light.rate;
        const { right, top, bottom } = placed(last);
        const part = Math.min(1, moved / MOVES);
        const place = within({
          x: right + between(offX, end.x - last.to.right, part),
          y:
            (top + bottom) / 2 +
            between(offY, end.y - (last.to.top + last.to.bottom) / 2, part),
        });
        light.vx = (place.x - light.x) / dt;
        light.vy = (place.y - light.y) / dt;
        light.x = place.x;
        light.y = place.y;
      }
      for (const each of sentences) wipe(each);
      // Straight on to the name, leaving a thread.
      const across = goTo(() => within(entry(team.plan)), 10, HURRY);
      while (true) {
        const dt = yield;
        if (across.next(dt).done) break;
        thread.push({ x: light.x, y: light.y, at: clock });
      }
      yield* build(team);
    },
    finish() {
      for (const each of sentences) wipe(each);
      for (const each of [words, decided, team]) show(each);
      read.done = true;
      moved = 60;
    },
    clear() {
      for (const each of made.blocks) wipe(each);
      wipe(read);
      moved = -1;
      thread.length = 0;
    },
    tick(dt: number) {
      clock += dt;
      for (const each of made.blocks) if (each.done) each.clock += dt;
      if (read.done) read.clock += dt;
      if (moved >= MOVES + TRAILS) moved += dt;
    },
    draw(frame: Frame) {
      drawBlock(renderer, made, words, frame);
      for (const each of sentences)
        drawBlock(renderer, made, each, frame, {
          again:
            read.clock < 0
              ? undefined
              : {
                  lines: linesOf(each),
                  clock: read.clock,
                  rest: 0,
                  tint: 0.62,
                },
        });
      if (moved >= 0 && moved < MOVES + TRAILS) drawMoving(frame);
      else
        drawBlock(renderer, made, decided, frame, {
          again: kept,
          // It cools once it's there.
          heat: 0.85 * Math.exp(-(moved - MOVES - TRAILS) / 0.34),
          halo: 0,
        });
      drawBlock(renderer, made, team, frame);
      drawThread();
    },
  });
}
