/** Ticket Triage: the light writes out a ticket, goes back over the sentence that decided it, and runs to the team. */
import { build, entry, follow, goTo, light, wait, type Script } from './light';
import type { Pass } from './path';
import { block, drawBlock, piece, type Frame } from './piece';
import type { Renderer } from './render';
import { within } from './view';

export function createTriage(renderer: Renderer) {
  const words = block('triage', 'words', 0.36);
  const ticket = block('triage', 'ticket', 0.98);
  const team = block('triage', 'team', 0.42, { big: true });
  const made = piece(renderer, 'triage', [words, ticket, team]);
  const text = { ...made };

  /** The sentence that decided, line by line from the top: a second pass over letters already there. */
  const again = { passes: [] as Pass[], clock: -1, seconds: 0, dim: 0 };
  function measureAgain() {
    const lines = ticket.letters?.ink.marked ?? [];
    let at = 0;
    let from = 0;
    again.passes = lines.map((marked, i) => {
      // Ends on the right, where the team's name is.
      const goesRight = (lines.length - i) % 2 === 1;
      if (i === 0) from = goesRight ? marked.left - 8 : marked.right + 8;
      const next = lines[i + 1] ?? marked;
      const to = goesRight
        ? Math.max(marked.right, next.right) + 10
        : Math.min(marked.left, next.left) - 10;
      const lasts = 0.065 + Math.abs(to - from) / 6400;
      const pass = {
        at,
        lasts,
        from,
        to,
        y: (marked.top + marked.bottom) / 2,
      };
      at += lasts;
      from = to;
      return pass;
    });
    again.seconds = at;
  }

  /** What the light leaves on its way to the team's name. */
  const thread: { x: number; y: number; at: number }[] = [];
  let clock = 0;
  function drawThread() {
    for (let i = 4; i < thread.length; i += 4) {
      const a = thread[i - 4];
      const b = thread[i];
      const heat =
        (0.34 + 0.66 * Math.exp(-(clock - b.at) / 0.45)) * made.shine;
      renderer.stroke(a.x, a.y, b.x, b.y, 0.75, 0.75, heat, heat);
    }
    renderer.drawStrokes(made.color, 0);
  }

  return Object.assign(made, {
    measure() {
      // Under the ticket, as on a phone, the team's name is entered from its right: the thread stays clear of it.
      team.startRight =
        team.element.getBoundingClientRect().left <
        ticket.element.getBoundingClientRect().right - 40;
      thread.length = 0;
      text.measure();
      measureAgain();
    },
    *script(): Script {
      yield* build(words);
      light.vx = 1500;
      yield* build(ticket);
      yield* wait(0.06);
      light.vx = 700;
      const [first] = again.passes;
      if (first) {
        yield* goTo(() => within({ x: first.from, y: first.y }));
        again.clock = 0;
        yield* follow(
          { passes: again.passes, foot: 0, reach: 1, seconds: again.seconds },
          again,
        );
      }
      // Straight on across to the name, leaving a thread.
      light.vx = 2600;
      const across = goTo(() => within(entry(team.plan)), 10);
      while (true) {
        const dt = yield;
        if (across.next(dt).done) break;
        thread.push({ x: light.x, y: light.y, at: clock });
      }
      yield* build(team);
    },
    finish() {
      text.finish();
      again.clock = 60;
    },
    clear() {
      text.clear();
      again.clock = -1;
      again.dim = 0;
      thread.length = 0;
    },
    tick(dt: number, now: number) {
      text.tick(dt, now);
      clock += dt;
      if (again.clock < 0) return;
      if (again.clock >= again.seconds) again.clock += dt;
      again.dim += (1 - again.dim) * (1 - Math.exp(-dt * 5));
    },
    draw(frame: Frame) {
      drawBlock(renderer, made, words, frame);
      drawBlock(renderer, made, ticket, frame, {
        again:
          again.clock >= 0
            ? { plan: again.passes, clock: again.clock, dim: again.dim }
            : undefined,
      });
      drawBlock(renderer, made, team, frame);
      drawThread();
    },
  });
}
