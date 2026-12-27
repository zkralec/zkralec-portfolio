/**
 * The page with two sides. The browser scrolls it and the HTML is complete without this; the script turns
 * the slabs over, keeps the machines where scrolling has them, and lays the text on the solid it draws.
 */
import {
  clamp,
  eyeAt,
  mix,
  sees,
  sheetMatrix,
  slabAt,
  smooth,
  tabOf,
  turnedTo,
  wallAt,
  type Side,
} from '../../lib/two-sided-lens';
import { postingAt, postOf, postTime } from '../../lib/two-sided-letter';
import {
  catchOut,
  isApproved,
  knock,
  KNOCKED,
  press,
  runLoop,
  startLoop,
  stepShown,
  stepsAt,
  WAITING,
} from '../../lib/two-sided-loop';
import { Driven, Follower, Heavy } from '../../lib/two-sided-motion';
import { placeAt, scrollFor, type Place } from '../../lib/two-sided-scroll';
import {
  planOf,
  sortingAt,
  sortTime,
  type Sorting,
} from '../../lib/two-sided-sorter';
import { still } from '../../lib/two-sided-still';
import { listen, type Hold } from './hand';
import { measure, SPARE, type Layout } from './layout';
import { readPalette } from './palette';
import type { View } from './scene/view';
import { clear, cut, fade, hide, mark, put, reveal, style } from './sheet';
import { Strip } from './strip';
import { TicketWindow } from './window';

const root = document.documentElement;
const main = document.querySelector<HTMLElement>('[data-wall]')!;
const film = main.querySelector<HTMLElement>('[data-film]')!;
const status = document.querySelector('[data-status]')!;
const say = (words: string) => (status.textContent = words);
const all = (selector: string, from: ParentNode = main) => [
  ...from.querySelectorAll<HTMLElement>(selector),
];
let canvas = film.querySelector('canvas')!;
/** Where the scene's script is: components/two-sided/Scene.astro says why not in an import(). */
const sceneScript = document
  .querySelector<HTMLTemplateElement>('template[data-scene]')!
  .content.querySelector('script')!
  .getAttribute('src')!;

/** Less than this much of a turn moves nothing on a slab by a quarter of a pixel. */
const FLAT = 5e-4;
const slabs = all('[data-slab]').map((track) => ({
  track,
  stage: track.querySelector<HTMLElement>('.stage')!,
  front: track.querySelector<HTMLElement>('[data-face=front]')!,
  back: track.querySelector<HTMLElement>('[data-face=back]')!,
  /** What is on the back and does not move. */
  words: track.querySelector<HTMLElement>('[data-words]')!,
  tab: track.querySelector<HTMLButtonElement>('[data-turn]')!,
  /** Words on moving parts, with their sizes in design units. */
  labels: all('[data-label]', track).map((element) => ({
    element,
    name: element.dataset.label!,
    width: 0,
    height: 0,
  })),
  /** The slabs around the one in the middle turn a little after it, and pull their tabs in. */
  lag: new Follower(0, 0.24, FLAT),
  out: new Follower(1, 0.3, 2e-3),
  /** Its back has other words on it than its print. */
  stale: true,
}));
const [hero, triage, contact] = slabs;
const approveButton = main.querySelector<HTMLButtonElement>('[data-approve]')!;
const pointer = main.querySelector<HTMLElement>('[data-pointer]')!;
const steps = all('[data-steps] li');
const names = steps.map((step) => step.querySelector('span')!.textContent);
const answers = all('[data-answer]').map(({ dataset }) => dataset.answer);
const decision = new Strip(all('[data-answer]'));
const returned = all('[data-returned]');
const tickets = new TicketWindow(triage.front);
const letter = new Strip(all('[data-group]'));

/** The scene while it can draw. Without it the page lies flat, as the stylesheet has it. */
let view: View | undefined;
let scene: View | undefined;
let layout: Layout = measure(main, canvas);
let place: Place = placeAt(layout, scrollY);
let side: Side = root.dataset.side as Side;

/** 0 is the front, 1 the back; and the edge that comes toward the reader on the way. */
const turn = new Heavy(side === 'back' ? 1 : 0, 0.4, FLAT);
let lead = 1;
let held = false;
/** How far it was from where the hand would have it, when it was taken. */
let slip = 0;
/** How far it still has to go to lie flat, in turns. */
const left = () => Math.abs(turn.value - Number(side === 'back'));
/** Which edge comes first can only change while it is flat. */
function leads(edge: number) {
  if (left() < 0.004) lead = edge;
}
/** A small turn that comes back: once when the scene is there, and at a corner under the mouse. */
const tilt = new Follower(0, 0.5, FLAT);
const HELLO = { waits: 700, lasts: 1, far: 0.034 };
let hello = 0;
let greeting = 0;
let hint = 0;
/** Scrolling pushes the slab a little, so it shows more of its edge until the page stands still. */
const sway = new Follower(0, 0.7, FLAT);
/**
 * Between these a back shows its print and not the page's own text, because its parts can stand in front
 * of the words. No tilt or sway gets there from either side.
 */
const PRINTED = { from: 0.08, to: 0.95 };

let loop = startLoop();
/** For how long the task has waited for a person, in seconds. */
let waited = 0;
const driver = new Follower(0, 0.16);
const pulled = new Follower(0, 0.14, 0.1);
const sorter = new Driven(0, 0.2, 1.15);
const poster = new Driven(0, 0.2, 0.8);

// ---- which side ----

function show(next: Side, aloud = true) {
  side = next;
  root.dataset.side = next;
  // The front's headline is the page's title. While it is away the back's first heading stands in for it.
  const title = hero.back.querySelector('h2')!;
  if (next === 'back') title.setAttribute('aria-level', '1');
  else title.removeAttribute('aria-level');
  for (const { front, back, words } of slabs) {
    front.toggleAttribute('inert', next === 'back');
    back.toggleAttribute('inert', next === 'front');
    // The next frame does this too, but the next key can come before it.
    if (view) reveal(next === 'back' ? words : front);
  }
  const url = new URL(location.href);
  if (next === 'back') url.searchParams.set('side', 'back');
  else url.searchParams.delete('side');
  if (url.href !== location.href) history.replaceState(history.state, '', url);
  if (aloud)
    say(
      next === 'back'
        ? 'Turned over. This is the back, where the machinery is.'
        : 'Turned over. This is the front.',
    );
}

/** Until its scene is there, or there again, a back is the drawing with its machines where they start. */
function early() {
  if (side !== 'back' || !('live' in root.dataset)) return;
  root.dataset.early = '';
  tellStep(0);
}

/** Nobody has to be shown that the slab turns when they are turning it. */
function noHello() {
  hello = 0;
  clearTimeout(greeting);
}

function turnOver(from: HTMLElement) {
  const next = side === 'back' ? 'front' : 'back';
  leads(1);
  noHello();
  turn.target = next === 'back' ? 1 : 0;
  if (view) {
    show(next);
    wake();
    return;
  }
  // Nothing turns, and a side can be longer than the other: the slab stays where it is, or starts in view.
  const { stage } = slabs.find(({ track }) => track.contains(from))!;
  const before = stage.getBoundingClientRect();
  turn.jump(turn.target);
  show(next);
  early();
  const after = stage.getBoundingClientRect();
  const top =
    after.height === before.height
      ? before.top
      : Math.max(before.top, layout.above);
  if (after.top !== top)
    scrollBy({ top: after.top - top, behavior: 'instant' });
}

// ---- time ----

let frame = 0;
let last = 0;
let lastY = 0;
/** Canvas pixels per CSS pixel. */
let ratio = Math.min(devicePixelRatio, 1.5);

function wake() {
  if (view) frame ||= requestAnimationFrame(tick);
}

function tick(now: number) {
  frame = 0;
  if (!view) return;
  const running = last > 0;
  if (!running) lastY = scrollY;
  const passed = running ? (now - last) / 1000 : 1 / 60;
  // However long a frame took, nothing jumps.
  const seconds = clamp(passed, 0, 0.05);
  // Two frames can have the same time: browsers round it.
  const speed = seconds > 0 ? Math.abs(scrollY - lastY) / seconds : 0;
  last = now;
  lastY = scrollY;
  place = placeAt(layout, scrollY);

  if (!held) turn.step(seconds);
  hello = Math.max(0, hello - seconds);
  tilt.target = hello > 0 ? HELLO.far : hint;
  tilt.step(seconds);
  sway.target = 0.014 * smooth(0, 1800, speed);
  sway.step(seconds);

  const next = runLoop(loop, place.held[0], seconds);
  loop = next.loop;
  tellApproved();
  driver.target = next.halfTurns;
  driver.step(seconds);
  const steps = stepsAt(driver.value);
  const waits = !isApproved(loop) && Math.abs(steps - WAITING) < 0.01;
  waited = waits ? waited + seconds : 0;
  pulled.target = isApproved(loop) ? 30 : catchOut(steps) + knock(waited);
  pulled.step(seconds);
  tellStep(stepShown(steps));
  sorter.follow(sortTime(place.arrived[1], place.held[1]), seconds);
  poster.follow(postTime(place.held[2]), seconds);

  paint(view, seconds);
  const busy =
    held ||
    hello > 0 ||
    loop.ran !== undefined ||
    (waits && waited < KNOCKED) ||
    [
      turn,
      tilt,
      sway,
      driver,
      pulled,
      sorter,
      poster,
      decision,
      letter,
      ...slabs.flatMap(({ lag, out }) => [lag, out]),
    ].some(({ settled }) => !settled);
  if (busy) wake();
  else {
    last = 0;
    ahead();
  }
  if (running) pace(passed);
}

/** Prints the backs while nothing moves, one at a time, so that a turn starts without a wait. */
let printing = 0;
const idle = window.requestIdleCallback ?? ((run) => setTimeout(run, 80));
function ahead() {
  if (!view || !slabs.some(({ stale }) => stale)) return;
  printing ||= idle(() => {
    printing = 0;
    if (frame || !view) return;
    const near = slabs
      .map(({ stale }, index) => ({ stale, index }))
      .filter(({ stale }) => stale)
      .sort((a, b) => Math.abs(a.index - hung) - Math.abs(b.index - hung));
    print(view, near[0].index);
    ahead();
  });
}
function print(shot: View, index: number) {
  const slab = slabs[index];
  slab.stale = false;
  style(slab.words, 'transform', 'none');
  shot.print(index, slab.words, ratio);
}

const LEAST = 0.8;
let slow = 0;
/** What a frame mostly takes, in seconds, and what it took when there were more pixels. */
let usual = 1 / 60;
let before = { usual: Infinity, ratio };
/**
 * Fewer pixels when frames come late, as long as that helps: a phone that saves power draws 30 frames a
 * second whatever is in them. Below 20 with the fewest pixels the drawing takes the place of the scene.
 */
function pace(passed: number) {
  usual += (Math.min(passed, 0.1) - usual) / 8;
  slow = passed > 1 / 42 ? slow + 1 : Math.max(0, slow - 0.5);
  if (slow < 14) return;
  slow = 0;
  const crawls = usual > 1 / 20;
  if (ratio === LEAST) {
    if (crawls) stop();
  } else if (crawls || usual < 0.9 * before.usual) {
    before = { usual, ratio };
    ratio = Math.max(LEAST, ratio * 0.82);
    size();
  } else if (ratio !== before.ratio) {
    ratio = before.ratio;
    before.usual = 0;
    size();
  }
}

/** The machine takes the reader's word back when they scroll to its start. */
function tellApproved() {
  const now = String(isApproved(loop));
  if (approveButton.getAttribute('aria-pressed') !== now)
    approveButton.setAttribute('aria-pressed', now);
}

let step = -1;
function tellStep(next: number) {
  if (next === step) return;
  step = next;
  mark(steps, step);
  pointer.textContent = names[step];
  hero.stale = true;
}

let told: number | undefined;
function tellAnswer({ answer, about }: Sorting) {
  const result = answer === 'reading' ? -1 : about;
  if (result !== told) {
    mark(returned, (told = result));
    triage.stale = true;
  }
  if (decision.tell(answers.indexOf(answer))) triage.stale = true;
}

// ---- one frame ----

function paint(shot: View, seconds: number) {
  const { design, unit, step: apart } = layout;
  const { thickness, width, height } = design;
  const turned = clamp(
    turn.value + (turn.value < 0.5 ? 1 : -1) * (tilt.value + sway.value),
  );
  const eye = eyeAt(design, turned);
  let deepest = turned;

  const poses = slabs.map((slab, index) => {
    slab.lag.target = turn.value;
    slab.lag.step(seconds);
    const drop = index * apart - place.travel;
    const far = Math.abs(drop) / apart;
    slab.out.target = far < 0.4 ? 1 : 0;
    slab.out.step(seconds);
    const own = clamp(mix(turned, slab.lag.value, smooth(0, 1, far)));
    if (Math.abs(own - 0.5) < Math.abs(deepest - 0.5)) deepest = own;
    return {
      matrix: slabAt(design, -drop / unit, { turned: own, lead }),
      near: Math.abs(drop) < layout.height / 2 + layout.slab.height / 2 + 200,
      tab: slab.out.value,
      drop,
      own,
    };
  });
  shoot(
    poses.reduce(
      (best, { drop }, i) =>
        Math.abs(drop) < Math.abs(poses[best].drop) ? i : best,
      0,
    ),
  );

  const plan = planOf(design);
  const sorting = sortingAt(plan, sorter.value);
  tellAnswer(sorting);
  decision.step(seconds);
  if (letter.tell(postingAt(postOf(design), poster.value).leaving ? 0 : 1))
    contact.stale = true;
  letter.step(seconds);

  const printed = poses.map(
    ({ own }) => own > PRINTED.from && own < PRINTED.to,
  );
  slabs.forEach(({ stale }, index) => {
    if (stale && printed[index] && poses[index].near) print(shot, index);
  });
  shot.draw(
    {
      left: -layout.x / unit,
      top: (layout.y + SPARE) / unit,
      eye,
      wall: wallAt(design, deepest),
      slabs: poses,
      loop: {
        halfTurns: driver.value,
        steps: stepsAt(driver.value),
        out: pulled.value,
      },
      sorter: { time: sorter.value, strip: decision.value },
      post: { time: poster.value, strip: letter.value },
    },
    printed,
  );
  // From here on the page's words are on the parts, and no longer where the stylesheet has them.
  root.dataset.canvas ??= '';

  const pull = tabOf(design);
  slabs.forEach(({ front, words, tab, labels }, index) => {
    const { matrix, drop, own, near, tab: out } = poses[index];
    if (!near) return;
    const lay = (
      element: HTMLElement,
      on: Side,
      over: number,
      moved?: { x: number; y: number; turn?: number },
    ) =>
      put(
        element,
        sheetMatrix(design, matrix, eye, unit, drop, {
          side: on,
          left: 0,
          top: 0,
          height: over,
          moved,
        }),
      );
    const rear = sees(matrix, eye, 'back', thickness);
    lay(front, 'front', 0);
    hide(front, !sees(matrix, eye, 'front', thickness), side === 'front');
    const legible = own >= PRINTED.to;
    if (legible) lay(words, 'back', design.reading);
    hide(words, !legible, side === 'back');
    // The tab is thinner than the board, so its other face comes into view a little earlier.
    const face = sees(matrix, eye, 'back', pull.thickness) ? 'back' : 'front';
    const inside = (1 - out) * pull.pulled;
    lay(tab, face, (pull.thickness - thickness) / 2, {
      x: width / 2 + (face === 'back' ? -pull.left - pull.width : pull.left),
      y: height - inside,
    });
    cut(tab, [Math.min(inside, pull.height) * unit, 0, 0]);

    const places = rear ? shot.labels(index, matrix, eye) : {};
    for (const { element, name, width: w, height: h } of labels) {
      const at = places[name];
      const gone = at?.hidden ?? [0, 0, 0];
      if (!at || gone[0] >= h || gone[1] >= w || gone[2] >= h) {
        fade(element, true);
        continue;
      }
      const [c, s] = [Math.cos(at.turn ?? 0), Math.sin(at.turn ?? 0)];
      lay(element, 'back', at.height, {
        x: width / 2 + at.x - (c * w - s * h) / 2,
        y: height / 2 - at.y - (s * w + c * h) / 2,
        turn: at.turn,
      });
      cut(
        element,
        gone.map((part) => part * unit) as typeof gone,
        at.under?.map(([x, y]) => {
          const [across, down] = [x - at.x, at.y - y];
          return [
            (w / 2 + c * across + s * down) * unit,
            (h / 2 - s * across + c * down) * unit,
          ];
        }),
      );
      fade(element, false);
    }
    if (index === 1 && !rear) tickets.show(sorting, plan, layout, matrix, eye);
  });
}

/** The canvas hangs in the place of the nearest slab, so it scrolls with the text on it. */
let hung = -1;
function shoot(index: number) {
  if (index !== hung) {
    hung = index;
    const { track } = slabs[index];
    const computed = getComputedStyle(track);
    film.style.setProperty('--own', computed.getPropertyValue('--own'));
    film.style.setProperty('--before', computed.getPropertyValue('--before'));
    film.style.top = `${track.offsetTop}px`;
  }
  const drop = index * layout.step - place.travel;
  canvas.style.transform = `translateY(${-drop}px)`;
}

// ---- the scene, from its start to its end ----

function size() {
  if (!view) return;
  view.resize(layout.width, layout.height, layout.unit, ratio);
  for (const slab of slabs) slab.stale = true;
  wake();
}

/** Reads where the page has everything. */
function look() {
  layout = measure(main, canvas);
  hung = -1;
  const { unit, slab } = layout;
  canvas.style.left = `${-slab.left}px`;
  canvas.style.top = `${slab.height / 2 - layout.y - SPARE}px`;
  canvas.style.width = `${layout.width}px`;
  for (const { labels } of slabs)
    for (const label of labels) {
      label.width = label.element.offsetWidth / unit;
      label.height = label.element.offsetHeight / unit;
    }
  decision.look(triage.back, unit);
  letter.look(contact.back, unit);
}

/** The machines are where the page is scrolled to. They do not go there first. */
function settle() {
  place = placeAt(layout, scrollY);
  driver.jump(runLoop(loop, place.held[0], 0).halfTurns);
  pulled.jump(isApproved(loop) ? 30 : catchOut(stepsAt(driver.value)));
  sorter.jump(sortTime(place.arrived[1], place.held[1]));
  poster.jump(postTime(place.held[2]));
}

/** Lays the page down as the stylesheet has it. */
function flat() {
  view = undefined;
  held = false;
  hint = 0;
  delete main.dataset.grip;
  delete root.dataset.canvas;
  for (const { front, words, tab, labels } of slabs)
    for (const element of [front, words, tab, ...labels.map((l) => l.element)])
      clear(element);
  tickets.clear();
  turn.jump(side === 'back' ? 1 : 0);
  early();
}

/** The machines stand still, at the moment that the drawing has of them. */
function rest() {
  loop = startLoop();
  tellApproved();
  tellStep(still.loop.steps);
  mark(returned, (told = still.ticket));
  decision.rest(answers.indexOf(still.answer));
  letter.rest(still.code);
}

/** Counts scenes: one that is still being built when the next one starts is not used. */
let count = 0;
function clearAway() {
  count++;
  flat();
  if (!scene) return;
  const old = scene;
  scene = undefined;
  old.dispose();
  // A canvas keeps its context, so the next scene gets a new one.
  const fresh = canvas.cloneNode() as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  canvas = fresh;
}

/** With a scene slabs are held still, so the page is longer. The reader stays at the same slab. */
function live(on: boolean) {
  if (on === 'live' in root.dataset) return;
  const away = slabs.map(({ stage }) => {
    const { top, bottom } = stage.getBoundingClientRect();
    return Math.abs(top + bottom - innerHeight);
  });
  if (on) {
    root.dataset.live = '';
    early();
  } else {
    delete root.dataset.live;
    delete root.dataset.early;
    rest();
  }
  look();
  if (scrollY > 0)
    slabs[away.indexOf(Math.min(...away))].track.scrollIntoView({
      block: 'start',
      behavior: 'instant',
    });
}
function stop() {
  clearAway();
  live(false);
}

const fits = ({ design }: View) =>
  design.width === layout.design.width &&
  design.height === layout.design.height;

/** Puts the scene on the page, if it is still the page's. It can come back after others have been here. */
function draw(mine: View) {
  if (scene !== mine || mine.lost) return;
  live(true);
  if (!fits(mine)) {
    clearAway();
    look();
    void start();
    return;
  }
  view = mine;
  settle();
  size();
  // By then the scene has come in over the drawing.
  setTimeout(() => {
    if (view === mine) delete root.dataset.early;
  }, 1000);
}

async function start() {
  const own = ++count;
  let mine: View;
  try {
    const { View }: typeof import('./scene/view') = await import(
      /* @vite-ignore */ sceneScript
    );
    if (own !== count) return;
    scene = mine = new View(canvas, layout.design, readPalette(), {
      slab: getComputedStyle(main.querySelector('h1')!).fontFamily,
    });
    await mine.build();
  } catch (error) {
    console.warn('No scene, so the page stays as it is drawn.', error);
    if (own === count) stop();
    return;
  }
  if (own !== count) return;
  const { domElement } = mine.renderer;
  let gone = 0;
  domElement.addEventListener('webglcontextlost', () => {
    if (scene !== mine) return;
    flat();
    // It mostly comes back at once. Until it does the page has to do without.
    gone = window.setTimeout(() => {
      if (scene === mine) live(false);
    }, 1500);
  });
  domElement.addEventListener('webglcontextrestored', () => {
    clearTimeout(gone);
    draw(mine);
  });
  draw(mine);
}

/** The scene waits for the page: first the picture on the side that is up, then two frames, then its fonts. */
async function begin() {
  const picture = hero.stage.querySelector<HTMLImageElement>(
    `[data-moment=${side === 'back' ? 'start' : 'front'}] img`,
  )!;
  // Pictures of backs load when they come into view, but the page can open farther down.
  picture.loading = 'eager';
  await picture.decode().catch(() => {});
  await new Promise((done) =>
    requestAnimationFrame(() => requestAnimationFrame(done)),
  );
  await document.fonts.ready;
  look();
  await start();
  greeting = window.setTimeout(() => {
    hello = HELLO.lasts;
    wake();
  }, HELLO.waits);
}

show(side, false);
look();
early();
/** Without a scene a tab goes when its slab leaves over the top, where the scene would pull it in. */
const leaving = new IntersectionObserver(
  (tabs) => {
    for (const { target, isIntersecting, boundingClientRect } of tabs)
      target.toggleAttribute(
        'data-gone',
        !isIntersecting && boundingClientRect.top < innerHeight / 2,
      );
  },
  { rootMargin: '-25% 0px 0px' },
);
for (const { tab } of slabs) leaving.observe(tab);
addEventListener('scroll', wake, { passive: true });
main.addEventListener('click', ({ target }) => {
  const tab = (target as Element).closest<HTMLElement>('[data-turn]');
  if (tab) turnOver(tab);
  if ((target as Element).closest('[data-approve]')) {
    const was = loop;
    loop = press(loop, place.held[0], driver.value);
    if (loop === was) return;
    say(
      isApproved(loop)
        ? 'Approved. The task goes on to its last step.'
        : isApproved(was)
          ? 'Taken back. The task waits at step 3 again.'
          : 'The task goes to step 3 and waits there. Press again to approve it.',
    );
    wake();
  }
});
/**
 * The browser brings what the keyboard gets to into view, but not past a slab that is held in between. So
 * this goes on to where the slab itself is held, after the browser.
 */
main.addEventListener('focusin', ({ target }) => {
  const element = target as HTMLElement;
  if (!('live' in root.dataset) || !element.matches(':focus-visible')) return;
  requestAnimationFrame(() => {
    const index = slabs.findIndex(({ track }) => track.contains(element));
    if (index < 0) return;
    const box = element.getBoundingClientRect();
    const down =
      layout.y -
      layout.slab.height / 2 -
      slabs[index].stage.getBoundingClientRect().top;
    const to = scrollFor(layout, index, scrollY, {
      top: box.top + down,
      bottom: box.bottom + down,
      screen: innerHeight,
    });
    if (Math.abs(to - scrollY) > 1) scrollTo({ top: to });
  });
});
listen(main, {
  middle: () => layout.x,
  corner(x, y) {
    const { slab } = layout;
    const reach = 72 * Math.max(0.8, layout.unit);
    const [dx, dy] = [
      Math.min(Math.abs(x - slab.left), Math.abs(x - slab.right)),
      Math.min(
        Math.abs(y - (layout.y - slab.height / 2)),
        Math.abs(y - (layout.y + slab.height / 2)),
      ),
    ];
    return dx < reach && dy < reach;
  },
  hover(near) {
    if (!view || near === 'grip' in main.dataset) return;
    hint = near ? 0.022 : 0;
    main.toggleAttribute('data-grip', near);
    wake();
  },
  take(hold) {
    // While it is still turning there is nothing to take, but a flick can send it back.
    if (!view || left() > 0.06) return;
    leads(Math.sign(hold.from) * (side === 'back' ? -1 : 1));
    slip = 0;
    slip = turn.value - underHand(hold);
    held = true;
    hint = 0;
    main.dataset.grip = 'held';
    noHello();
  },
  move(hold) {
    if (!held) return;
    turn.jump(underHand(hold));
    wake();
  },
  drop(hold, speed) {
    delete main.dataset.grip;
    const way = speed / layout.slab.width;
    const flick = Math.abs(way) > 0.45;
    if (!held) {
      if (view && flick) turnOver(main);
      return;
    }
    held = false;
    const [now, then] = [0, 0.01].map((seconds) =>
      underHand({ ...hold, moved: hold.moved + speed * seconds }),
    );
    turn.hold(now, (then - now) / 0.01);
    // A flick turns it over when it goes from the hand's edge toward the other one.
    const over = flick
      ? way * hold.from < 0
      : Math.abs(now - Number(side === 'back')) > 0.5;
    if (over) show(side === 'back' ? 'front' : 'back');
    turn.target = Number(side === 'back');
    wake();
  },
});

/** How far the slab has turned when the hand that took it is where it is now. */
function underHand({ from, moved }: Hold) {
  const { design, unit } = layout;
  // Near its middle the least move would turn it over, so it counts as taken farther out.
  const grip =
    (Math.sign(from) || 1) * Math.max(Math.abs(from) / unit, design.width / 4);
  const turned = turnedTo(
    design,
    side === 'back' ? -grip : grip,
    grip + moved / unit,
    lead,
  );
  return clamp(
    turned + slip * smooth(design.width / 5, 0, Math.abs(moved) / unit),
  );
}

let later = 0;
new ResizeObserver(() => {
  look();
  if (!scene || !('live' in root.dataset) || fits(scene)) {
    size();
    return;
  }
  // Another shape of slab needs another solid. The drawing is there until the window rests.
  flat();
  clearTimeout(later);
  later = window.setTimeout(() => {
    clearAway();
    look();
    void start();
  }, 180);
}).observe(main);

matchMedia('(prefers-reduced-motion: reduce)').addEventListener(
  'change',
  ({ matches }) => {
    if (matches) stop();
    else if ('WebGL2RenderingContext' in window) {
      live(true);
      void start();
    }
  },
);

if ('live' in root.dataset) void begin();
