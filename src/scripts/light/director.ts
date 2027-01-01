/**
 * There is one light. This decides where it goes: down the page to the next piece as the visitor scrolls,
 * through that piece's rows once at its own speed, then to rest at the end of the last line, or under a link.
 * Scroll position is only read.
 */
import {
  drawTrail,
  entry,
  gatherTrail,
  leaveTrail,
  light,
  type Script,
} from './light';
import { createLinks } from './links';
import { motion, offerPause } from './motion';
import { colorOf, writtenIn, type Frame, type Piece } from './piece';
import { followPointer, pointer, watchPointer } from './pointer';
import { createRenderer, type Color, type Renderer } from './render';
import { clearOf, type Place } from './rest';
import { view, within } from './view';

/** What a piece can ask of the light once it's built. */
export interface Stage {
  still: MediaQueryList;
  /** Whether the light is at a piece, and whether it has something to do. */
  here: (piece: Piece) => boolean;
  busy: () => boolean;
  /** What it has to do is at this piece. */
  doing: (piece: Piece) => boolean;
  /** Has the light do something more there, instead of what it was doing. */
  perform: (piece: Piece, script: Script) => void;
  /** A piece has other letters now, so its links are elsewhere. */
  learn: (piece: Piece) => void;
}
export type Cast = (renderer: Renderer, stage: Stage) => Piece[];

/** Without its canvas the page is its HTML again, and there's no light to send anywhere. */
function unlight() {
  document.documentElement.classList.remove('lit');
  for (const spot of document.querySelectorAll<HTMLButtonElement>('.spot'))
    spot.disabled = true;
  // Nor is there anything to pause or a flash to wait for, and no computer to put to bed or Chessie to call.
  for (const each of document.querySelectorAll<HTMLButtonElement>(
    '[data-pause], [data-reach], [data-sea], [data-track]',
  ))
    each.hidden = true;
}

interface Page {
  /** The page's own links, which the light underlines too. */
  menu?: HTMLElement;
}

/** Has the light build a page's pieces, from the top down. */
export async function direct(cast: Cast, page: Page = {}) {
  const canvas = document.querySelector<HTMLCanvasElement>(
    '[data-light-canvas]',
  );
  const renderer = canvas && createRenderer(canvas);
  if (canvas && renderer)
    try {
      return await start(canvas, renderer, cast, page);
    } catch (error) {
      unlight();
      throw error;
    }
  unlight();
}

/**
 * Waits for the fonts a piece's text is in, but not for longer than anyone would. One that can't be had is fine: the
 * letters are drawn from whatever the page shows. Android and Linux never have Arial, which stands in for ours.
 */
async function fontsOf({ element: whole, blocks }: Piece) {
  const plain = whole.querySelectorAll<HTMLElement>('[data-text]');
  const fonts = [...blocks.map(({ element }) => element), ...plain].flatMap(
    (element) =>
      [element, ...element.querySelectorAll('*')].map((each) => {
        const { fontWeight, fontFamily } = getComputedStyle(each);
        return `${fontWeight} 40px ${fontFamily}`;
      }),
  );
  await Promise.race([
    Promise.allSettled(
      [...new Set(fonts)].map((font) => document.fonts.load(font)),
    ),
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]);
}

async function start(
  canvas: HTMLCanvasElement,
  renderer: Renderer,
  cast: Cast,
  { menu }: Page,
) {
  const root = document.documentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  canvas.addEventListener('webglcontextlost', unlight);

  let script: Script | null = null;
  const pieces = cast(renderer, {
    still,
    here: (item) => item === active,
    busy: () => script !== null,
    doing: (item) => script !== null && item === running,
    perform(item, next) {
      running = item;
      script = next;
    },
    learn: (item) => links.know(item),
  });
  let running = pieces[0];
  let active = pieces[0];
  const links = createLinks(menu, () => pieces);

  /** Pieces whose letters aren't known yet, or only from before the page changed its size. */
  const stale = new Set(pieces);
  const known = () => pieces.filter((item) => !stale.has(item));
  /** Those whose fonts have come. Their letters are drawn from them. */
  const typeset = new Set<Piece>();
  /** Finds out where everything is. */
  function survey() {
    view.width = canvas.clientWidth;
    view.height = canvas.clientHeight;
    view.density = Math.min(devicePixelRatio, 2);
    view.scroll = scrollY;
    view.tall = innerHeight;
    for (const item of pieces) {
      const { top, height } = item.element.getBoundingClientRect();
      item.top = top + scrollY;
      item.tall = height;
      stale.add(item);
    }
  }
  function layout() {
    survey();
    renderer.resize(view.width, view.height, view.density);
    links.measure();
    prepare(false);
  }
  /** On the screen, or no further from it than half of one. */
  const near = ({ top, tall }: Piece) =>
    Math.max(top - (view.scroll + view.tall), view.scroll - (top + tall)) <=
    view.tall / 2;
  /**
   * Takes pieces' letters off the page. That's a good few milliseconds each, so only those near the screen
   * are done at once. The others follow one a frame while the light holds still, which it first does just
   * before it sets off.
   */
  function prepare(spare: boolean) {
    for (const item of stale) {
      if (!typeset.has(item)) continue;
      if (!near(item)) {
        if (!spare) continue;
        spare = false;
      }
      item.measure();
      stale.delete(item);
      links.know(item);
    }
  }

  // ------------------------------------------------------------------------------------- Direction
  /** It sets off for a piece once a good third of it shows. */
  const LEAVES = 0.62;
  const nearest = () =>
    pieces.find((item) => item.state === 'built' && item.asks?.()) ??
    pieces.findLast((item) => item.top <= view.scroll + view.tall * LEAVES) ??
    pieces[0];

  /** The share of a piece's drawing that's on screen, or of the screen if that's the smaller. */
  function inView(item: Piece) {
    const [top, bottom] = item.extent();
    return (
      (Math.min(view.scroll + view.tall, bottom + 8) -
        Math.max(view.scroll, top - 8)) /
      Math.min(view.tall, bottom - top + 16)
    );
  }
  /** How fast the page is scrolling, in px a second, and for how long it has held still. */
  let pace = 0;
  let rests = 0;
  /** Nothing that's on screen has been built. */
  const dark = () =>
    known().every((item) => item.state === 'waiting' || inView(item) < 0.05);
  /**
   * A piece starts once all of it shows, or most of it does and the page is coming to a stop. Not
   * while it's only flying by: then it's built when the visitor comes back.
   */
  function starts(item: Piece) {
    if (item.state !== 'waiting' || !item.ready()) return false;
    const share = inView(item);
    // Someone who tabbed here is asking for it.
    const asked = item.element.contains(document.activeElement);
    return (
      (share > 0.995 && pace < 1300) ||
      (share > (asked ? 0.3 : 0.66) && pace < 260) ||
      // Someone who flew past it and stopped right after would look at nothing but black.
      (rests > 0.5 &&
        share > 0.25 &&
        item.extent()[1] < view.scroll + view.tall &&
        dark())
    );
  }
  function turn(item: Piece, state: Piece['state']) {
    item.state = item.element.dataset.state = state;
  }
  /** Until then the light goes down the page at the visitor's own pace, and arrives as the lowest row does. */
  function travel(item: Piece): Place {
    const first = entry(item.first());
    const before = pieces[pieces.indexOf(item) - 1];
    if (!before || stale.has(before) || !item.first()) return first;
    const from = before.rest();
    const [top, bottom] = item.extent();
    const leaves = item.top - view.tall * LEAVES;
    const begins = Math.min(bottom + 8 - view.tall, top);
    const part = Math.min(
      1,
      Math.max(0, (view.scroll - leaves) / Math.max(1, begins - leaves)),
    );
    const across = part * part * (3 - 2 * part);
    return {
      x: from.x + (first.x - from.x) * across,
      y: from.y + (first.y - from.y) * part,
    };
  }
  /**
   * Where the light is when there's nothing to build. Once the page holds still, never on text, and with reduced
   * motion not before that either, so it doesn't move once more after the page has.
   */
  function idle(): Place {
    const led = active.state === 'built' && active.lead?.();
    if (led) return within(led);
    const goal = within(
      active.state === 'built' ? active.rest() : travel(active),
      14,
      26,
    );
    if (pace > 60 && !still.matches) return goal;
    const written = known().flatMap((item) =>
      writtenIn(item).flatMap(({ lines }) => lines),
    );
    const edge = 14;
    const screen = {
      left: edge,
      right: view.width - edge,
      top: view.scroll + edge,
      bottom: view.scroll + view.tall - edge,
    };
    return clearOf(written, goal, screen, 8);
  }

  /** The light goes on without finishing a piece. */
  function abandon(item: Piece) {
    script = null;
    // It drops what it was doing, and most of the speed it was doing it at.
    light.vx *= 0.12;
    light.vy *= 0.12;
    turn(item, item.keep?.() ? 'built' : 'fading');
  }

  function direct(dt: number) {
    const at = scrollY;
    pace += (Math.abs(at - view.scroll) / dt - pace) * (1 - Math.exp(-dt * 10));
    rests = at === view.scroll ? rests + dt : 0;
    view.scroll = at;
    view.tall = innerHeight;
    active = nearest();
    prepare(pace < 60 && Math.hypot(light.vx, light.vy) < 20);
    if (still.matches) return;
    // It hurries when the visitor is already on the way to the next piece.
    const leaving = script && running !== active && inView(running) < 0.8;
    light.rate = leaving ? 2.2 : 1;
    if (script && running !== active && inView(running) < 0.15)
      abandon(running);
    for (const item of pieces)
      if (item.state === 'fading') {
        item.shine -= dt / 0.25;
        if (item.shine > 0) continue;
        item.clear();
        turn(item, 'waiting');
        item.shine = 1;
      }
    // Where two short ones show at once, the upper one goes first.
    const next = script ? undefined : known().find(starts);
    if (!next) return;
    turn(next, 'building');
    running = next;
    script = next.script();
    script.next(0);
  }

  function finish(item: Piece) {
    item.finish();
    turn(item, 'built');
    item.shine = 1;
  }

  // ----------------------------------------------------------------------------------- Every frame
  let clock = 0;
  let last = performance.now();
  const color: Color = [...active.color];
  const back = colorOf(root, '--color-light-void');

  function frame(now: number) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    clock += dt;
    direct(dt);

    const spare = idle();
    if (still.matches) {
      links.jump(active, spare);
      gatherTrail();
    } else {
      // Small steps, so the light's path and trail are the same at any frame rate.
      const steps = Math.max(1, Math.round(dt * 480));
      for (let i = 0; i < steps; i++) {
        if (script) {
          links.leave(dt / steps);
          if (script.next(dt / steps).done) {
            script = null;
            turn(running, 'built');
          }
        } else links.roam(active, spare, dt / steps);
        leaveTrail();
      }
    }
    for (const item of pieces) item.tick(dt, now);
    const shift = followPointer(dt, still.matches);
    draw(now, { still: still.matches, dt, pointer, shift });
  }

  function draw(now: number, look: Frame) {
    /** How much of a change is made by now, at this many times a second. With reduced motion, all of it. */
    const eased = (rate: number) =>
      look.still ? 1 : 1 - Math.exp(-look.dt * rate);
    for (let i = 0; i < 3; i++)
      color[i] += (active.color[i] - color[i]) * eased(7);
    const { test } = active;
    const flash = test?.flash(now) ?? 0;
    renderer.begin(view.scroll, light, 0.75 + flash * 3, back);
    for (const item of known()) item.draw(look);
    drawTrail(renderer);
    if (flash > 0.02) {
      const wide = 2.4 * flash;
      const { y } = light;
      renderer.stroke(0, y, view.width, y, wide, wide, flash, flash);
    }
    renderer.drawStrokes(color, 0);

    // The light itself.
    const tension = test?.tension() ?? 0;
    const ready = !script && test?.ready();
    const want = links.underlining() || (ready ? 7.4 - 4 * tension : 4.6);
    light.wide += (want - light.wide) * eased(20);
    const breath =
      look.still || motion.paused
        ? 0
        : Math.sin(clock * 2.6) * (ready ? 1.1 * (1 - tension) : 0.22);
    const birth = look.still ? 1 : Math.min(1, clock / 0.16);
    const shake = look.still ? 0 : tension * 0.8;
    const wide = (light.wide + breath) * birth + flash * 74;
    const x = light.x + Math.sin(clock * 91) * shake;
    const y = light.y + Math.sin(clock * 117 + 1) * shake;
    const from = links.tail.out ? links.tail : { x, y };
    renderer.stroke(from.x, from.y, x, y, wide, wide, 1, 1);
    renderer.drawStrokes(color, 74 + flash * 60);
  }

  // ------------------------------------------------------------------------------------------ Begin
  watchPointer();
  // It may have given up on this script by now (LightLayout.astro).
  root.classList.add('lit');
  survey();
  // What's further down can wait for its fonts for longer.
  await Promise.all(
    pieces.map((item) => {
      const fonts = fontsOf(item).then(() => typeset.add(item));
      return near(item) && fonts;
    }),
  );
  // Or while those came.
  root.classList.add('lit');
  layout();
  // The words that showed before the light came stay where the visitor is. It goes over them.
  if (root.classList.replace('early', 'came-late'))
    for (const item of known())
      if (inView(item) > 0)
        for (const each of item.blocks)
          each.there = each.letters && each.element.matches('[data-ink]');
  root.dataset.light = 'on';
  offerPause(still);
  if (still.matches) pieces.forEach(finish);
  active = nearest();
  const first = active.first();
  Object.assign(
    light,
    within(active.opens?.() ?? (first ? entry(first) : active.rest()), 14, 26),
  );
  gatherTrail();
  last = performance.now();
  requestAnimationFrame(frame);

  let size = '';
  const main = document.querySelector('main');
  const watch = new ResizeObserver(() => {
    // The page gets longer when something on it opens, and what's below that moves.
    const now = `${canvas.clientWidth} ${canvas.clientHeight} ${devicePixelRatio} ${main?.offsetHeight}`;
    if (!size) size = now;
    if (now === size) return;
    size = now;
    if (script) {
      finish(running);
      script = null;
    }
    layout();
  });
  watch.observe(canvas);
  if (main) watch.observe(main);
  still.addEventListener('change', () => {
    script = null;
    pieces.forEach(finish);
  });
}
