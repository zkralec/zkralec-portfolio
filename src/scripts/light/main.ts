/**
 * /lab/light. There is one light. This decides where it goes: down the page to the next piece as the visitor
 * scrolls, through that piece's rows once at its own speed, then to rest at the end of the last line, or
 * under a link. Scroll position is only read.
 */
import { createArtata } from './artata';
import { createBay } from './bay';
import { createCmmc } from './cmmc';
import {
  build,
  drawTrail,
  entry,
  gatherTrail,
  leaveTrail,
  light,
  wait,
  type Script,
} from './light';
import { createLinks } from './links';
import { block, colorOf, find, piece, type Frame, type Piece } from './piece';
import { followPointer, pointer, watchPointer } from './pointer';
import { createRenderer, type Color, type Renderer } from './render';
import { clearOf, type Place } from './rest';
import { createSprint } from './sprint';
import { createTriage } from './triage';
import { view, within } from './view';

const canvas = document.querySelector<HTMLCanvasElement>('[data-light-canvas]');
const renderer = canvas && createRenderer(canvas);
/** Without its canvas the page is its HTML again. */
const unlight = () => document.documentElement.classList.remove('lit');
if (canvas && renderer)
  start(canvas, renderer).catch((error: unknown) => {
    unlight();
    throw error;
  });
else unlight();

/** The fonts a piece's text is in. */
function fontsOf({ blocks }: Piece) {
  return blocks.flatMap(({ element }) =>
    [element, ...element.querySelectorAll('*')].map((each) => {
      const { fontWeight, fontFamily } = getComputedStyle(each);
      return `${fontWeight} 40px ${fontFamily}`;
    }),
  );
}

async function start(canvas: HTMLCanvasElement, renderer: Renderer) {
  const root = document.documentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  canvas.addEventListener('webglcontextlost', unlight);

  // ------------------------------------------------------------------------------------ The pieces
  let script: Script | null = null;
  const title = block('name', 'title', 1.36, { big: true });
  const line = block('name', 'line', 0.26, { from: 'right' });
  const name = Object.assign(piece(renderer, 'name', [title, line]), {
    *script(): Script {
      yield* wait(0.26);
      yield* build(title);
      light.vx = 900;
      yield* build(line);
    },
  });
  const sprint = createSprint(
    renderer,
    still,
    () => active === sprint,
    () => script !== null,
    (next) => {
      running = sprint;
      script = next;
    },
  );
  const ways = block('contact', 'all', 0.7);
  const contact = Object.assign(piece(renderer, 'contact', [ways]), {
    // The page ends with the light under the email.
    under: () => ways.letters?.ink.links[0],
  });
  const pieces: Piece[] = [
    name,
    createArtata(renderer),
    createTriage(renderer),
    sprint,
    createCmmc(renderer),
    createBay(renderer),
    piece(renderer, 'experience', [block('experience', 'all', 0.8)]),
    piece(renderer, 'more', [block('more', 'all', 0.7)]),
    contact,
  ];
  const links = createLinks(find('.menu'), pieces);
  let running: Piece = name;
  let active: Piece = name;

  /** Pieces whose letters aren't known yet, or only from before the page changed its size. */
  const stale = new Set<Piece>();
  const known = () => pieces.filter((item) => !stale.has(item));
  function layout() {
    view.width = canvas.clientWidth;
    view.height = canvas.clientHeight;
    view.density = Math.min(devicePixelRatio, 2);
    renderer.resize(view.width, view.height, view.density);
    view.scroll = scrollY;
    view.tall = innerHeight;
    for (const item of pieces) {
      const { top, height } = item.element.getBoundingClientRect();
      item.top = top + scrollY;
      item.tall = height;
      stale.add(item);
    }
    links.measure();
    prepare(false);
  }
  /**
   * Takes pieces' letters off the page. That's a good few milliseconds each, so only those near the screen
   * are done at once. The others follow one a frame while the light holds still, which it first does just
   * before it sets off.
   */
  function prepare(spare: boolean) {
    for (const item of stale) {
      const below = item.top - (view.scroll + view.tall);
      const above = view.scroll - (item.top + item.tall);
      if (Math.max(below, above) > view.tall / 2) {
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
    pieces.findLast((item) => item.top <= view.scroll + view.tall * LEAVES) ??
    name;

  /** The share of a piece's drawing that's on screen, or of the screen if that's the smaller. */
  function inView(item: Piece) {
    const [top, bottom] = item.extent();
    return (
      (Math.min(view.scroll + view.tall, bottom + 8) -
        Math.max(view.scroll, top - 8)) /
      Math.min(view.tall, bottom - top + 16)
    );
  }
  /** How fast the page is scrolling, in px a second. */
  let pace = 0;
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
      (share > (asked ? 0.3 : 0.66) && pace < 260)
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
  /** Where the light is when there's nothing to build. Once the page holds still, never on text. */
  function idle(): Place {
    const goal = within(
      active.state === 'built' ? active.rest() : travel(active),
      14,
      26,
    );
    if (pace > 60) return goal;
    const written = known().flatMap(({ blocks }) =>
      blocks.flatMap(({ done, letters }) =>
        done && letters ? letters.ink.lines : [],
      ),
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
    turn(item, item === sprint && sprint.keep() ? 'built' : 'fading');
  }

  function direct(dt: number) {
    const at = scrollY;
    pace += (Math.abs(at - view.scroll) / dt - pace) * (1 - Math.exp(-dt * 10));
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
  const color: Color = [...name.color];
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
    const flash = sprint.test.flash(now);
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
    const tension = sprint.test.tension();
    const ready = active === sprint && !script && sprint.test.ready();
    const want = links.underlining() || (ready ? 7.4 - 4 * tension : 4.6);
    light.wide += (want - light.wide) * eased(20);
    const breath = look.still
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
  // The letters are drawn from the page's fonts, so those come first.
  await Promise.race([
    Promise.all(
      [...new Set(pieces.flatMap(fontsOf))].map((font) =>
        document.fonts.load(font),
      ),
    ),
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]);
  layout();
  root.dataset.light = 'on';
  if (still.matches) pieces.forEach(finish);
  active = nearest();
  Object.assign(light, within(entry(active.first()), 14, 26));
  gatherTrail();
  last = performance.now();
  requestAnimationFrame(frame);

  let size = '';
  new ResizeObserver(() => {
    const now = `${canvas.clientWidth} ${canvas.clientHeight} ${devicePixelRatio}`;
    if (!size) size = now;
    if (now === size) return;
    size = now;
    if (script) {
      finish(running);
      script = null;
    }
    layout();
  }).observe(canvas);
  still.addEventListener('change', () => {
    script = null;
    pieces.forEach(finish);
  });
}
