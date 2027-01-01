/** Sprint Start Pro: hold, wait for the light to flash, let go. It builds the visitor's time in big numbers. */
import type { Stage } from './director';
import { inkOf } from './ink';
import { build, light, type Script } from './light';
import {
  block,
  endOf,
  extentOf,
  find,
  measure,
  piece,
  show,
  wipe,
} from './piece';
import type { Renderer } from './render';
import type { Place } from './rest';
import { view } from './view';

/** Seconds the last time stays after a press, in case the finger only wants to scroll, and takes to go dark. */
const STAYS = 0.1;
const CLEARS = 0.2;

export function createSprint(
  renderer: Renderer,
  { still, here, busy, perform }: Stage,
) {
  const words = block('sprint', 'words', 0.42);
  const time = block('sprint', 'time', 0.72, { big: true });
  const made = piece(renderer, 'sprint', [words, time]);
  const text = { ...made };
  const track = find<HTMLButtonElement>('[data-track]');
  track.hidden = false;
  /** Where the light waits: on the lowest row of the number it's about to build. */
  const waiting: Place = { x: 0, y: 0 };

  let held = false;
  let armed = false;
  let goAt = Infinity;
  let flashAt = -Infinity;
  let flashed = false;
  let clearing = false;
  /** It has been on the screen since it got the focus. Until then, the page may still be scrolling to it. */
  let seen = false;
  /** 0 to 1: how tightly the light holds itself together before the flash. */
  let tension = 0;

  function press() {
    if (held || !here(made)) return;
    held = true;
    armed = flashed = false;
    goAt = Infinity;
  }
  function release(at: number) {
    if (!held) return;
    held = false;
    const took = at - flashAt;
    const fair = flashed && took >= 100;
    armed = flashed = false;
    goAt = Infinity;
    write(fair ? (took / 1000).toFixed(3) : 'False start', !fair);
  }
  function write(verdict: string, isFalse: boolean) {
    time.element.textContent = verdict;
    if (!isFalse) {
      const unit = document.createElement('span');
      unit.className = 'sr-only';
      unit.textContent = ' seconds';
      time.element.append(unit);
    }
    time.element.toggleAttribute('data-false', isFalse);
    clearing = false;
    time.out = 0;
    time.seconds = isFalse ? 0.5 : 0.72;
    time.ends = { start: isFalse ? undefined : light.x };
    measure(renderer, time);
    if (still.matches) {
      show(time);
      return;
    }
    wipe(time);
    perform(made, build(time));
  }
  /** Gives up without a verdict, when the browser takes the touch for a scroll or the window loses focus. */
  function drop() {
    held = armed = flashed = false;
    goAt = Infinity;
    if (!clearing) return;
    // Then the last time is still there, and stays.
    clearing = false;
    time.out = 0;
    time.done = true;
  }

  track.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    track.setPointerCapture(event.pointerId);
    press();
  });
  // A click doesn't take the focus, so its ring only shows for people who tab here.
  track.addEventListener('mousedown', (event) => event.preventDefault());
  track.addEventListener('pointerup', (event) => release(event.timeStamp));
  track.addEventListener('pointercancel', drop);
  track.addEventListener('contextmenu', (event) => event.preventDefault());
  addEventListener('blur', drop);
  // The keys are the test's only while it has the focus. Everywhere else the space bar scrolls.
  const isHold = ({ code }: KeyboardEvent) =>
    code === 'Space' || code === 'Enter';
  track.addEventListener('keydown', (event) => {
    if (!isHold(event) || event.metaKey || event.ctrlKey || event.altKey)
      return;
    event.preventDefault();
    if (!event.repeat) press();
  });
  track.addEventListener('keyup', (event) => {
    if (held && isHold(event)) release(event.timeStamp);
  });
  track.addEventListener('focus', () => {
    seen = false;
  });
  track.addEventListener('blur', drop);

  return Object.assign(made, {
    /** What the light shows of the test: the flash, 0 to 1, and how it waits. */
    test: {
      flash: (now: number) =>
        flashed ? 0.16 + 0.84 * Math.exp(-(now - flashAt) / 150) : 0,
      tension: () => tension,
      ready: () => made.state === 'built' && !time.done,
    },
    /** The light has left while it was building someone's time. That's theirs, however fast they left. */
    keep() {
      if (!words.done) return false;
      show(time);
      return true;
    },
    extent(): [number, number] {
      const [top, bottom] = extentOf([words.plan, time.plan]);
      return [top, Math.max(bottom, waiting.y)];
    },
    measure() {
      measure(renderer, words);
      const shown = time.element.textContent;
      if (!shown) time.element.textContent = '0.000';
      const ink = inkOf(time.element, 1);
      waiting.x = view.width / 2;
      waiting.y = (ink?.bottom ?? 0) - 6;
      if (shown) measure(renderer, time);
      else time.element.textContent = '';
    },
    *script(): Script {
      yield* build(words);
    },
    rest: () => (time.done ? endOf(time) : waiting),
    finish: () => show(words),
    clear: () => wipe(words),
    tick(dt: number, now: number) {
      text.tick(dt, now);
      if (held && time.done && !busy()) {
        time.done = false;
        time.out = -STAYS / CLEARS;
        clearing = true;
      }
      if (clearing) {
        time.out = Math.min(1, time.out + dt / CLEARS);
        if (time.out === 1 || still.matches) {
          clearing = false;
          time.clock = -1;
          time.out = 0;
        }
      }
      const [top, bottom] = made.extent();
      if (bottom >= view.scroll && top <= view.scroll + view.tall) seen = true;
      else if (seen && !here(made) && document.activeElement === track)
        // Scrolled on, so the space bar scrolls again. Tab still goes on from here.
        track.blur();
      if (held && !here(made)) drop();
      const there = Math.hypot(light.x - waiting.x, light.y - waiting.y) < 6;
      if (held && !armed && !busy() && !clearing && there) {
        armed = true;
        goAt = now + 1100 + Math.random() * 2300;
      }
      if (armed && !flashed && now >= goAt) {
        flashed = true;
        flashAt = now;
      }
      tension +=
        ((held && !flashed ? 1 : 0) - tension) * (1 - Math.exp(-dt * 9));
    },
  });
}
