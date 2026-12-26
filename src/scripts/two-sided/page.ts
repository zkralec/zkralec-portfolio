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
  approve,
  catchOut,
  runLoop,
  startLoop,
  stepShown,
  stepsAt,
} from '../../lib/two-sided-loop';
import { Driven, Follower, Heavy } from '../../lib/two-sided-motion';
import { placeAt, type Place } from '../../lib/two-sided-scroll';
import {
  planOf,
  sortingAt,
  sortTime,
  type Sorting,
} from '../../lib/two-sided-sorter';
import { listen } from './hand';
import { measure, SPARE, type Layout } from './layout';
import type { View } from './scene/view';
import { clear, cut, hide, mark, put } from './sheet';
import { Strip } from './strip';
import { TicketWindow } from './window';

const root = document.documentElement;
const main = document.querySelector<HTMLElement>('[data-wall]')!;
const film = main.querySelector<HTMLElement>('[data-film]')!;
const status = document.querySelector('[data-status]')!;
const all = (selector: string, from: ParentNode = main) => [
  ...from.querySelectorAll<HTMLElement>(selector),
];
let canvas = film.querySelector('canvas')!;

const slabs = all('[data-slab]').map((track) => ({
  track,
  front: track.querySelector<HTMLElement>('[data-face=front]')!,
  back: track.querySelector<HTMLElement>('[data-face=back]')!,
  tab: track.querySelector<HTMLButtonElement>('[data-turn]')!,
  /** Words on moving parts, with their sizes in design units. */
  labels: all('[data-label]', track).map((element) => ({
    element,
    name: element.dataset.label!,
    width: 0,
    height: 0,
  })),
  /** The slabs around the one in the middle turn a little after it, and pull their tabs in. */
  lag: new Follower(0, 0.24),
  out: new Follower(1, 0.3),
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
const turn = new Heavy(side === 'back' ? 1 : 0, 0.35);
let lead = 1;
let held = false;
/** A small turn that comes back: once when the scene is there, and at a corner under the mouse. */
const tilt = new Follower(0, 0.5);
const HELLO = { waits: 0.7, lasts: 1.2, far: 0.062 };
let hello = 0;
let hint = 0;
/** Scrolling pushes the slab a little, so it shows more of its edge until the page stands still. */
const sway = new Follower(0, 0.7);

let loop = startLoop();
const driver = new Follower(0, 0.16);
const pulled = new Follower(0, 0.14);
const sorter = new Driven(0, 0.2, 1.15);
const poster = new Driven(0, 0.2, 0.8);

// ---- which side ----

function show(next: Side, say = true) {
  side = next;
  root.dataset.side = next;
  for (const { front, back } of slabs) {
    front.toggleAttribute('inert', next === 'back');
    back.toggleAttribute('inert', next === 'front');
  }
  const url = new URL(location.href);
  if (next === 'back') url.searchParams.set('side', 'back');
  else url.searchParams.delete('side');
  if (url.href !== location.href) history.replaceState(history.state, '', url);
  if (say)
    status.textContent =
      next === 'back'
        ? 'Turned over. This is the back, where the machinery is.'
        : 'Turned over. This is the front.';
}

function turnOver() {
  const next = side === 'back' ? 'front' : 'back';
  lead = 1;
  hello = 0;
  turn.target = next === 'back' ? 1 : 0;
  if (!view) turn.jump(turn.target);
  show(next);
  wake();
}

// ---- time ----

let frame = 0;
let last = 0;
let lastY = 0;
let slow = 0;
let ratio = Math.min(devicePixelRatio, 1.5);

function wake() {
  frame ||= requestAnimationFrame(tick);
}

function tick(now: number) {
  frame = 0;
  const running = last > 0;
  const seconds = running ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
  const speed = running ? Math.abs(scrollY - lastY) / seconds : 0;
  last = now;
  lastY = scrollY;
  place = placeAt(layout, scrollY);

  if (!held) turn.step(seconds);
  hello = Math.max(0, hello - seconds);
  tilt.target = hello > 0 && hello < HELLO.lasts ? HELLO.far : hint;
  tilt.step(seconds);
  sway.target = 0.014 * smooth(0, 1800, speed);
  sway.step(seconds);

  const next = runLoop(loop, place.held[0], seconds);
  loop = next.loop;
  driver.target = next.halfTurns;
  driver.step(seconds);
  pulled.target = loop.approved ? 30 : catchOut(stepsAt(driver.value));
  pulled.step(seconds);
  tellStep(stepShown(stepsAt(driver.value)));
  sorter.follow(sortTime(place.arrived[1], place.held[1]), seconds);
  poster.follow(postTime(place.held[2]), seconds);

  if (view) paint(view, seconds);
  const busy =
    held ||
    hello > 0 ||
    loop.ran !== undefined ||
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
  if (busy && view) wake();
  else last = 0;
  if (running && view) pace(seconds);
}

/** Fewer pixels when frames come late, and the drawing instead of the scene if that does not help. */
function pace(seconds: number) {
  slow = seconds > 1 / 42 ? slow + 1 : Math.max(0, slow - 0.5);
  if (slow < 14) return;
  slow = 0;
  if (ratio > 0.81) {
    ratio = Math.max(0.8, ratio * 0.82);
    size();
  } else if (seconds > 1 / 20) stop();
}

let step = -1;
function tellStep(next: number) {
  if (next === step) return;
  step = next;
  mark(steps, step);
  pointer.textContent = names[step];
  hero.stale = true;
}

let told = -1;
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

  slabs.forEach((slab, index) => {
    if (!slab.stale || poses[index].own === 1) return;
    slab.stale = false;
    shot.print(index, slab.back, ratio);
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
    poses.map(({ own }) => own !== 1),
  );
  // From here on the page's words are on the parts, and no longer where the stylesheet has them.
  root.dataset.canvas ??= '';

  const pull = tabOf(design);
  slabs.forEach(({ front, back, tab, labels }, index) => {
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
    hide(front, !sees(matrix, eye, 'front', thickness));
    hide(back, own !== 1);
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
        hide(element, true);
        continue;
      }
      const [c, s] = [Math.cos(at.turn ?? 0), Math.sin(at.turn ?? 0)];
      lay(element, 'back', at.height, {
        x: width / 2 + at.x - (c * w - s * h) / 2,
        y: height / 2 - at.y - (s * w + c * h) / 2,
        turn: at.turn,
      });
      cut(element, gone.map((part) => part * unit) as typeof gone);
      hide(element, false);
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

/** Lays the page down as the stylesheet has it. */
function flat() {
  view = undefined;
  held = false;
  delete root.dataset.canvas;
  for (const { front, back, tab, labels } of slabs)
    for (const element of [front, back, tab, ...labels.map((l) => l.element)])
      clear(element);
  tickets.clear();
  turn.jump(side === 'back' ? 1 : 0);
}

/** Counts scenes: one that is still being built when the next one starts is not used. */
let count = 0;
function clearAway() {
  count++;
  flat();
  if (!scene) return;
  scene.dispose();
  scene = undefined;
  // A canvas keeps its context, so the next scene gets a new one.
  const fresh = canvas.cloneNode() as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  canvas = fresh;
}

/** Without a scene no slab is held still, so the page gets shorter: the reader stays at the same slab. */
function stop() {
  const at = Math.max(0, hung);
  clearAway();
  if (!('live' in root.dataset)) return;
  delete root.dataset.live;
  look();
  if (scrollY > 0)
    slabs[at].track.scrollIntoView({ block: 'start', behavior: 'instant' });
}

async function start() {
  const own = ++count;
  const style = getComputedStyle(root);
  const color = (name: string) => {
    const hex = style.getPropertyValue(`--paper-${name}`).trim();
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [
      number,
      number,
      number,
    ];
  };
  try {
    const { View } = await import('./scene/view');
    if (own !== count) return;
    scene = new View(
      canvas,
      layout.design,
      {
        cotton: color('cotton'),
        plaster: color('plaster'),
        signal: color('signal'),
        mustard: color('mustard'),
        ochre: color('ochre'),
        clay: color('clay'),
        pine: color('pine'),
        mark: color('mark'),
        ink: color('ink'),
        wall: color('wall'),
        edge: color('wall-edge'),
      },
      { slab: getComputedStyle(main.querySelector('h1')!).fontFamily },
    );
    await scene.build();
  } catch (error) {
    console.warn('No scene, so the page stays as it is drawn.', error);
    if (own === count) stop();
    return;
  }
  if (own !== count) return;
  const { domElement } = scene.renderer;
  domElement.addEventListener('webglcontextlost', flat);
  domElement.addEventListener('webglcontextrestored', () => {
    view = scene;
    size();
  });
  view = scene;
  size();
}

/** The scene waits for the page: first its pictures, then two frames, then its fonts. */
async function begin() {
  await Promise.all(
    [...document.querySelectorAll<HTMLImageElement>('img[data-first]')].map(
      (image) => image.decode().catch(() => {}),
    ),
  );
  await new Promise((done) =>
    requestAnimationFrame(() => requestAnimationFrame(done)),
  );
  await document.fonts.ready;
  look();
  await start();
  hello = HELLO.waits + HELLO.lasts;
}

show(side, false);
look();
sorter.jump(sortTime(place.arrived[1], place.held[1]));
poster.jump(postTime(place.held[2]));
addEventListener('scroll', wake, { passive: true });
main.addEventListener('click', (event) => {
  const target = event.target as Element;
  if (target.closest('[data-turn]')) turnOver();
  if (target.closest('[data-approve]')) {
    loop = approve(loop, place.held[0], driver.value);
    approveButton.setAttribute('aria-pressed', String(loop.approved));
    wake();
  }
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
    if (!view) return;
    hint = near ? 0.022 : 0;
    main.toggleAttribute('data-grip', near);
    wake();
  },
  take({ from }) {
    if (!view) return;
    held = true;
    hint = hello = 0;
    lead = Math.sign(from) * (side === 'back' ? -1 : 1);
  },
  move({ from, at: to }) {
    if (!held) return;
    const { design, unit } = layout;
    const point = ((side === 'back' ? -1 : 1) * from) / unit;
    const reach = design.width / 2;
    const corner = Math.sign(point) * Math.max(Math.abs(point), reach * 0.5);
    const was = turn.value;
    const now = turnedTo(
      design,
      corner,
      (to / unit) * (corner / point || 1),
      lead,
    );
    turn.hold(now, (now - was) * 60);
    wake();
  },
  drop(_hold, speed) {
    if (!held) return;
    held = false;
    const way = speed / layout.slab.width;
    const target =
      Math.abs(way) > 0.45 ? Number(-way * lead > 0) : Number(turn.value > 0.5);
    turn.target = target;
    const next = target ? 'back' : 'front';
    if (next !== side) show(next);
    wake();
  },
});

const sameSize = (a: Layout, b: Layout) =>
  a.design.width === b.design.width && a.design.height === b.design.height;
let later = 0;
new ResizeObserver(() => {
  const before = layout;
  look();
  if (!scene || sameSize(before, layout)) {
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
      root.dataset.live = '';
      look();
      void start();
    }
  },
);

if ('live' in root.dataset) void begin();
