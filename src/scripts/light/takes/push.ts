/**
 * CMMC audit program, "push them in". The rows that need attention stick out like drawers, and the light goes
 * where the visitor points and pushes them back in. Some go in at once. One pops out again, one sends another
 * out in its place and one is stiff. Once all are in line a wave runs through them, and a while later the next
 * check finds others: it runs every weekday.
 */
import type { Stage } from '../director';
import { build, goTo, light, wait, type Script } from '../light';
import { find } from '../piece';
import { pointer } from '../pointer';
import type { Renderer } from '../render';
import type { Place } from '../rest';
import { within } from '../view';
import { COMPUTERS, createFleet } from './fleet';

type Mood = 'easy' | 'stubborn' | 'swaps' | 'stiff';
/** The first check always finds the same ones. */
const FIRST: [row: number, mood: Mood][] = [
  [11, 'swaps'],
  [37, 'stubborn'],
  [58, 'stiff'],
  [86, 'easy'],
];
/** Seconds all of them stay in line before the next check. */
const PEACE = 4.5;

export function createPush(renderer: Renderer, stage: Stage) {
  const base = createFleet(renderer, { out: [40, 58] });
  const { made, rows, fleet, check, right, middle } = base;
  const plain = { ...made };
  const reach = find<HTMLButtonElement>("[data-reach='push']");
  const status = find('[data-status]');

  /** The rows that need attention now, and whether each has been all the way out since it was last in. */
  const open = new Map<number, { mood: Mood; tries: number; been: boolean }>();
  /** Things that happen a moment later. */
  let soon: { at: number; run: () => void }[] = [];
  let clock = 0;
  const later = (seconds: number, run: () => void) => {
    soon.push({ at: clock + seconds, run });
  };
  /** The row the light waits beside. */
  let beside = FIRST[FIRST.length - 1][0];
  let pushing = false;
  let focused = false;
  let peace = 0;

  /** What a check has found. */
  function pickOut(list: [number, Mood][]) {
    open.clear();
    for (const row of rows) {
      row.open = false;
      row.want = 0;
      Object.assign(row, { pull: 430, calm: 7 });
    }
    for (const [row, mood] of list) {
      open.set(row, { mood, tries: 0, been: false });
      rows[row].open = true;
    }
    beside = Math.max(...open.keys());
  }
  /** A row slides out, with a start. */
  function popOut(i: number, speed = 760) {
    const row = rows[i];
    row.want = base.out();
    row.pull = 330;
    row.calm = 11;
    row.speed += speed;
    row.held = 0;
  }
  /** What the others feel of it. */
  function knock(i: number, speed: number) {
    for (let far = 1; far < 9; far++)
      for (const k of [i - far, i + far])
        if (rows[k]) rows[k].speed += speed * Math.exp(-far / 2.6);
  }
  function settle(i: number) {
    open.delete(i);
    Object.assign(rows[i], { open: false, want: 0, pull: 430, calm: 9 });
    rows[i].heat = 1.1;
    knock(i, -330);
    const left = [...open.keys()];
    if (left.length)
      beside = left.reduce((a, b) =>
        Math.abs(b - i) < Math.abs(a - i) ? b : a,
      );
    status.textContent = left.length ? `${left.length} to go` : 'All in line';
    if (!left.length) {
      beside = i;
      peace = 0;
      if (!stage.still.matches) later(0.3, () => stage.perform(made, cheer()));
    }
  }
  /** It's all the way in. Whether it stays there is up to the row. */
  function goneIn(i: number) {
    const own = open.get(i);
    if (!own) return;
    own.tries++;
    own.been = false;
    if (own.mood === 'stubborn' && own.tries < 3) {
      rows[i].want = 0;
      rows[i].heat = 0.8;
      knock(i, -260);
      later(own.tries === 1 ? 0.5 : 0.85, () => {
        popOut(i, 1500);
        status.textContent = 'It popped back out';
      });
      return;
    }
    // Another one nearby goes instead.
    const near = [-9, 8, -7, 10, 12].map((by) => i + by);
    const next =
      own.mood === 'swaps'
        ? near.find((k) => rows[k] && !open.has(k))
        : undefined;
    if (next !== undefined) {
      open.set(next, { mood: 'easy', tries: 1, been: false });
      rows[next].open = true;
      later(0.12, () => popOut(next, 1400));
    }
    settle(i);
    if (next !== undefined) beside = next;
  }

  /** They're all in line. The light rides a wave up the side. */
  function* cheer(): Script {
    const last = () => ({ x: right() + 22, y: middle(COMPUTERS - 1) });
    yield* goTo(() => within(last()), 10, 1.8);
    let front = COMPUTERS - 1;
    let done = front + 1;
    let crest = 0;
    while (front > 0) {
      const dt = yield;
      front = Math.max(0, front - dt * 135 * light.rate);
      while (done > front && done > 0) {
        const row = rows[--done];
        row.speed += 640;
        row.heat = 0.9;
      }
      const { top } = base.places[0];
      const { off } = rows[Math.min(COMPUTERS - 1, Math.round(front) + 4)];
      crest += (Math.max(0, off) - crest) * (1 - Math.exp(-dt * 30));
      const place = within({
        x: right() + crest + 17,
        y: top + (front + 0.5) * (middle(1) - middle(0)),
      });
      light.vx = (place.x - light.x) / dt;
      light.vy = (place.y - light.y) / dt;
      light.x = place.x;
      light.y = place.y;
    }
    beside = 0;
    // It flies off the top and comes back down.
    light.vy = -900;
    light.vx = 120;
    for (let t = 0; t < 0.5;) {
      const dt = yield;
      t += dt;
      light.vy += 3900 * dt;
      light.x += light.vx * dt;
      light.y += light.vy * dt;
      Object.assign(light, within(light));
    }
    yield* wait(0.05);
  }
  /** The next check finds others. */
  function* another(): Script {
    const picked: number[] = [];
    while (picked.length < 4) {
      const row = 5 + Math.floor(Math.random() * 90);
      if (picked.every((other) => Math.abs(other - row) > 13)) picked.push(row);
    }
    const moods: Mood[] = ['easy', 'stubborn', 'swaps', 'stiff'];
    check.done = false;
    check.clock = -1;
    for (const row of rows) row.seen = false;
    pickOut(picked.map((row, i) => [row, moods[(i + Math.floor(clock)) % 4]]));
    yield* build(check, 2);
    status.textContent = `${open.size} to go`;
  }
  /** The light takes a run at a row and pushes it in. */
  function* push(i: number): Script {
    const end = () => right() + rows[i].off;
    yield* goTo(() => within({ x: end() + 40, y: middle(i) }), 7, 2.4);
    light.vx = light.vy = 0;
    pushing = true;
    for (let t = 0; t < 0.4 && light.x > right() + 8;) {
      const dt = yield;
      t += dt;
      light.vx = Math.max(-1500, light.vx - 14000 * dt);
      light.x += light.vx * dt;
      light.y = middle(i);
    }
    light.vx = 420;
    pushing = false;
    yield* wait(0.04);
  }

  reach.addEventListener('click', (event) => {
    if (!stage.here(made) || made.state !== 'built') return;
    const out = [...open.keys()].filter((i) => rows[i].want > 0);
    if (!out.length) return;
    // With the keyboard, the next one down. Otherwise the one that was meant.
    const at = event.detail === 0 ? NaN : event.clientY + scrollY;
    const meant = Number.isNaN(at)
      ? out.sort((a, b) => a - b)[0]
      : out.reduce((a, b) =>
          Math.abs(middle(b) - at) < Math.abs(middle(a) - at) ? b : a,
        );
    if (Math.abs(middle(meant) - at) > 44) return;
    beside = meant;
    if (!stage.still.matches) {
      stage.perform(made, push(meant));
      return;
    }
    // Without motion it's just in.
    settle(meant);
    plain.finish();
  });
  reach.addEventListener('focus', () => {
    focused = reach.matches(':focus-visible');
  });
  reach.addEventListener('blur', () => {
    focused = false;
  });

  /** Beside the end of a row, close enough to give it a push. */
  function next(): Place {
    const { off } = rows[beside];
    return { x: right() + Math.max(0, off) + 21, y: middle(beside) };
  }

  pickOut(FIRST);
  return Object.assign(made, {
    measure() {
      plain.measure();
      const [first] = base.places;
      if (!first) return;
      const { top, left } = made.element.getBoundingClientRect();
      Object.assign(reach.style, {
        left: `${first.left - left - scrollX - 20}px`,
        top: `${first.top - top - scrollY - 16}px`,
        width: `${right() - first.left + base.out() + 60}px`,
        height: `${base.places[COMPUTERS - 1].bottom - first.top + 32}px`,
      });
    },
    *script(): Script {
      yield* plain.script();
      light.vx = -1200;
      yield* build(fleet);
      yield* build(check);
    },
    rest: next,
    lead(): Place | undefined {
      if (focused) return next();
      const [first] = base.places;
      if (pointer.on < 0.4 || !first) return;
      const { x, y } = pointer;
      const inside =
        x > first.left - 40 &&
        x < right() + base.out() + 44 &&
        y > first.top - 24 &&
        y < base.places[COMPUTERS - 1].bottom + 24;
      return inside ? { x, y } : undefined;
    },
    /** The visitor has scrolled on in the middle of something. */
    keep() {
      if (!check.done && !rows[0].known) return false;
      pushing = false;
      plain.finish();
      return true;
    },
    finish() {
      soon = [];
      plain.finish();
    },
    clear() {
      soon = [];
      pickOut(FIRST);
      plain.clear();
      status.textContent = '';
    },
    tick(dt: number, now: number) {
      plain.tick(dt, now);
      clock += dt;
      if (fleet.clock < 0) return;
      const mine = made.state === 'built' && stage.here(made);
      base.move(dt, pushing || (mine && !stage.busy() && !stage.still.matches));
      for (const [i, own] of open) {
        const row = rows[i];
        if (row.want === 0 && own.tries === 0 && row.seen) popOut(i);
        if (own.mood === 'stiff' && row.want > 0 && check.done) {
          // It stays where it's put.
          row.pull = row.off > row.want - 6 && row.held === 0 ? 330 : 0;
          row.calm = 30;
        }
        if (row.off > base.out() * 0.6) own.been = true;
        if (check.done && own.been && row.off < 8) goneIn(i);
      }
      const due = soon.filter(({ at }) => at <= clock);
      soon = soon.filter(({ at }) => at > clock);
      for (const { run } of due) run();
      peace = open.size || !mine || stage.busy() ? 0 : peace + dt;
      if (peace > PEACE && !stage.still.matches) stage.perform(made, another());
    },
  });
}
