// Runs the ribbon at /lab/ribbon: one canvas behind the page that shows the Eye at the top and the
// ribbon it unrolls into everywhere else. The poster is there first and stays if anything fails,
// motion is reduced or the device is too slow, and the page is complete without any of this.
//
// It reads where the page is scrolled to and never sets it.
//
// The canvas is as large as the screen and moves with the page, and every frame puts it back over the
// screen. It isn't position: fixed because the browser scrolls first and lets scripts draw after: a
// fixed canvas would show each ring a frame behind the card it sits in. This way whatever is drawn
// stays with the page in between, and a margin above and below covers what scrolls in.
//
// html[data-motion] says what is showing. Absent: the poster. `wait`: the poster dimmed, before the
// particles arrive (MotionGate.astro). `on`: the canvas.
import type { LoadIn, Stage } from '../../lib/hero-motion';
import type { Crop, CropName } from '../../lib/hero-views';
import { ribbonMotion, type RibbonMotion } from '../../lib/ribbon-motion';
import type { River } from '../../lib/ribbon-river';
import type { Route } from '../../lib/ribbon-route';
import { createField, type Field, type Frame } from './field';
import type { Amounts } from '../../lib/ribbon-styles';
import { measurePage, type PageRepos } from './measure';
import type {
  FromWorker,
  MeasuredPage,
  RibbonField,
  Thread,
  ToWorker,
} from './messages';

/** From best to least: canvas pixels per CSS pixel, and the share of all lines that is drawn. */
const DETAIL = [
  { ratio: 1.5, lines: 1 },
  { ratio: 1.25, lines: 0.5 },
  { ratio: 1, lines: 0.5 },
  { ratio: 0.75, lines: 0.25 },
];
/** Slower than this and it draws less. */
const LATE = 1000 / 45;
/** Slower than this at the least detail and it stops, leaving the poster. */
const TOO_LATE = 1000 / 20;
/** The threads ease into their turn and shimmer over this many seconds after the load-in. */
const EASE_IN = 4;
/** Once the hero is out of view its load-in runs up to this many times as fast: the ribbon is due. */
const HURRY = 16;
/** How long after its last move the pointer keeps pushing, in milliseconds. */
const POINTER_REST = 900;
/** Seconds it takes to follow the scroll, and how far behind it may ever fall, in screens. */
const FOLLOW = 0.075;
const BEHIND = 0.12;
/** A ring in a slot goes around once in this many seconds: a thread's own pace is too slow there. */
const RING_TURN = 80;
/** Seconds it takes one style to turn into another, to change what hangs from the ribbon, to bloom. */
const CHANGE = 0.35;
const SWAP = 0.18;
const BLOOM = 0.5;
/** The current's light: pulses a second at rest, and how many more per screen scrolled in a second. */
const PULSES = { rest: 0.26, scroll: 0.55, most: 3 };
/** The lily is fetched once its card is this many screens away. */
const CARD_NEAR = 1.5;
/** Canvas above and below the screen, in CSS pixels, for what scrolls in between two frames. */
const MARGIN = 96;

export interface RibbonOptions {
  /** The page's own element: the canvas is as tall as the screen and moves within it. */
  page: HTMLElement;
  archive: string;
  /** What the poster shows, from the page: see page.ts for why it isn't imported. */
  crops: Record<CropName, Crop>;
  repos: PageRepos;
  /** The lily's file, and the case study it belongs to. */
  lily: { url: string; slot: string };
  look: Look;
  onChange: (state: { moving: boolean; paused: boolean }) => void;
}

/** What the visitor has chosen. */
export interface Look {
  style: Amounts;
  /** Threads of private repos curl up into small loops. */
  asides: boolean;
  lily: boolean;
}

const root = document.documentElement;

function start(options: RibbonOptions) {
  const { page, archive, crops, repos, onChange } = options;
  const layer = page.querySelector<HTMLElement>('[data-ribbon]')!;
  const picture = page.querySelector<HTMLElement>('.comp-poster')!;
  const poster = picture.querySelector('img')!;
  const wide = matchMedia('(min-width: 40rem)');

  /** Where the poster's CSS has put the disc on the page. */
  const measureEye = () => {
    const crop = crops[wide.matches ? 'wide' : 'phone'];
    const box = picture.getBoundingClientRect();
    const image = poster.getBoundingClientRect();
    const radius = image.width / (crop.right - crop.left);
    const stage: Stage = {
      crop,
      x: image.left - box.left - crop.left * radius,
      y: image.top - box.top - crop.top * radius,
      radius,
      width: box.width,
      height: box.height,
    };
    const eye = {
      x: box.left + stage.x,
      y: box.top + window.scrollY + stage.y,
      radius,
      bottom: box.bottom + window.scrollY,
    };
    return { stage, eye };
  };

  const canvas = document.createElement('canvas');
  const worker = new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
  });
  const stopping = new AbortController();
  const { signal } = stopping;
  const send = (message: ToWorker) => worker.postMessage(message);
  const prepare = () =>
    send({ type: 'prepare', url: new URL(archive, location.href).href });

  let field: Field | undefined;
  let threads: Thread[] = [];
  let band: RibbonField['band'] = [0, 1];
  let load: LoadIn | undefined;
  let route: Route | undefined;
  /** Worked out when it is first asked for, and again for every new route. */
  let river: River | undefined;
  let motion: RibbonMotion | undefined;
  let { stage, eye } = measureEye();
  let closing: MeasuredPage['closing'] | undefined;
  let frame: Frame;
  /** What is waited for: only the answer to the latest question counts. */
  const asked = { load: 0, route: 0, river: 0 };
  let level = 0;
  let strikes = 0;
  let paused = false;
  let raf = 0;
  let last = 0;
  let late: number[] = [];

  let time = 0;
  let clock = 0;
  let alive = 0;
  let scroll = window.scrollY;
  let turns = new Float32Array(0);
  let pose = new Float32Array(0);
  let wind = new Float32Array(0);
  let closed = new Float32Array(0);
  /** Rows of the list under the case studies, by thread. */
  let rows: { y: number; threads: number[] }[] = [];
  let view = window.innerHeight;

  let { look } = options;
  const style = { ...look.style };
  /** Whether the small loops are there, whether the ribbon has come apart, and how visible the canvas is while either changes. */
  let hanging = { asides: look.asides, river: false };
  let shown = 1;
  let lilyIs: 'missing' | 'asked' | 'here' = 'missing';
  let grown = look.lily ? 1 : 0;
  let flow = 0;
  let surge = 0;

  let pointer: { x: number; y: number; moved: number } | undefined;
  let felt: [number, number] | undefined;
  let push = 0;

  /** The screen without a phone's address bar, so its coming and going changes nothing. */
  const screenHeight = () => layer.querySelector('i')!.offsetHeight;
  const fit = () => {
    frame = {
      width: root.clientWidth,
      height: screenHeight() + 2 * MARGIN,
      eye,
      closing: closing ?? { ...eye, hole: 0.4 },
    };
    canvas.style.height = `${frame.height}px`;
    const { ratio, lines } = DETAIL[level];
    field?.fit(frame, Math.min(window.devicePixelRatio, ratio), lines);
  };

  /** Puts every thread where the scroll says it is. */
  const arrange = () => {
    if (!motion) return;
    threads.forEach((_, i) => {
      const at = motion!.pose(i, scroll);
      pose.set([at.tail, at.head, turns[i], 0], i * 4);
      wind.set([at.out, at.wound, at.lean, at.even], i * 4);
      closed[i] = at.closed;
    });
    // The thread of the project in the middle of the screen is a little brighter.
    for (const row of rows) {
      const away = Math.abs(row.y - scroll - view / 2) / (0.24 * view);
      if (away >= 1) continue;
      const light = 0.9 * (1 - away * away * (3 - 2 * away));
      for (const i of row.threads)
        pose[i * 4 + 3] = Math.max(pose[i * 4 + 3], light);
    }
  };
  /** How far the lily's card has come up the screen, 0 to 1, as the ring in it closes. */
  const bloomed = () => {
    const at = route?.loops.find(({ slot }) => slot === options.lily.slot);
    if (!at || lilyIs !== 'here') return 0;
    const t = (scroll + 0.66 * view - at.y) / (0.26 * view);
    const share = Math.min(1, Math.max(0, t)) * grown;
    return share * share * (3 - 2 * share);
  };
  const draw = () => {
    if (!field || !load || !motion) return;
    arrange();
    const top = window.scrollY - MARGIN;
    canvas.style.transform = `translateY(${top}px)`;
    // The dimmed poster holds the disc's place while the load-in fills it, unless the disc has moved.
    const waiting = Math.max(0, 1 - time / load.length);
    picture.style.setProperty(
      '--poster-left',
      String(waiting * Math.max(0, 1 - (6 * scroll) / eye.bottom)),
    );
    field.draw({
      time,
      clock,
      alive,
      top,
      pose,
      wind,
      closed,
      pointer: [...(felt ?? [0, 0]), push],
      style: [style.braid, style.current, style.burst, style.near],
      flow,
      surge,
      bloom: bloomed(),
    });
  };

  /** Moves what the visitor controls one frame closer; true once it's all where it belongs. */
  const follow = (now: number, seconds: number) => {
    const closer = (rest: number) => 1 - Math.exp(-seconds / rest);
    let settled = true;
    const ease = (from: number, to: number, share: number, least: number) => {
      if (Math.abs(to - from) < least) return to;
      settled = false;
      return from + (to - from) * share;
    };
    // Overscroll at the page's ends is not a place on the page.
    const to = Math.min(
      Math.max(0, window.scrollY),
      root.scrollHeight - window.innerHeight,
    );
    // However fast the page goes by, the ribbon's ends stay off the screen.
    const most = BEHIND * window.innerHeight;
    const before = scroll;
    scroll = Math.min(to + most, Math.max(to - most, scroll));
    scroll = ease(scroll, to, closer(FOLLOW), 0.2);

    // Light only ever runs forward, and faster the faster the page goes by, in either direction.
    // Paused it holds still, also while the page scrolls.
    const pace = Math.abs(scroll - before) / window.innerHeight;
    const rush = paused
      ? 0
      : Math.min(
          PULSES.most,
          (PULSES.scroll * pace) / Math.max(seconds, 0.004),
        );
    surge = ease(surge, rush / PULSES.most, closer(rush ? 0.12 : 0.5), 2e-3);
    if (!paused)
      flow =
        (flow + seconds * (PULSES.rest * alive + surge * PULSES.most)) % 64;

    for (const key of Object.keys(style) as (keyof Amounts)[])
      style[key] = ease(style[key], look.style[key], closer(CHANGE), 4e-3);
    grown = ease(
      grown,
      look.lily && lilyIs === 'here' ? 1 : 0,
      closer(BLOOM),
      4e-3,
    );
    // Loops can't come and go in view: the canvas dims, they change, and it comes back.
    const wanted = {
      asides: look.asides,
      river: look.style.river > 0 && !!river,
    };
    const swapping =
      hanging.asides !== wanted.asides || hanging.river !== wanted.river;
    shown = ease(shown, swapping ? 0 : 1, closer(SWAP / 2), 0.02);
    canvas.style.opacity = shown < 1 ? String(shown) : '';
    if (swapping && !shown) {
      hanging = wanted;
      hang();
    }

    // Pause is for the pointer's push too: it lets go, and quickly.
    const pushing = !paused && !!pointer && now - pointer.moved < POINTER_REST;
    const swing = pushing ? 0.15 : paused ? 0.2 : 0.7;
    push = ease(push, pushing ? 1 : 0, closer(swing), 0.01);
    if (pushing) settled = false;
    if (pointer) {
      const share = closer(0.09);
      const at = [pointer.x, pointer.y + MARGIN];
      felt =
        push && felt
          ? [
              felt[0] + (at[0] - felt[0]) * share,
              felt[1] + (at[1] - felt[1]) * share,
            ]
          : [at[0], at[1]];
    }
    return settled;
  };

  /** Hangs the rings that are wanted from the ribbon, and works out when each thread goes where. */
  const hang = () => {
    if (!field || !route || !closing) return;
    const way = { ...route, ...(hanging.river ? river : undefined) };
    const loops = hanging.asides ? [...way.loops, ...way.asides] : way.loops;
    field.setRiver(hanging.river ? river : undefined);
    field.setLoops(loops);
    motion = ribbonMotion({
      route: { ...way, loops },
      streams: hanging.river ? river?.threads : undefined,
      eye,
      closing,
      band,
      view: window.innerHeight,
      most: root.scrollHeight - window.innerHeight,
      middles: threads.map(({ middle }) => middle),
    });
  };
  /** Has the river worked out, if it's wanted. Its answer waits for the next frame. */
  const askForRiver = () => {
    if (!field || !route || !look.style.river || asked.river === asked.route)
      return;
    asked.river = asked.route;
    send({ type: 'river', id: asked.river });
  };
  /** Fetches the lily once its card is near. */
  const askForLily = () => {
    if (!look.lily || lilyIs !== 'missing') return;
    const at = route?.loops.find(({ slot }) => slot === options.lily.slot);
    if (!at || Math.abs(at.y - scroll - view / 2) > CARD_NEAR * view) return;
    lilyIs = 'asked';
    const url = new URL(options.lily.url, location.href).href;
    send({ type: 'lily', url, repo: repos.slots[options.lily.slot] });
  };

  const step = (now: number) => {
    raf = requestAnimationFrame(step);
    // A long gap is a hidden tab or a stall, not time the visitor watched. The first frame can
    // carry a time from just before it was asked for.
    const seconds = Math.min(0.25, Math.max(0, now - last) / 1000);
    last = now;
    if (!load || !motion) return;
    if (!paused) {
      const gone = Math.min(1, scroll / (0.7 * eye.bottom));
      const hurry = HURRY * gone * gone * (3 - 2 * gone);
      time += seconds * (time < load.length ? 1 + hurry : 1);
      const since = Math.min(1, Math.max(0, time - load.length) / EASE_IN);
      alive = since * since * (3 - 2 * since);
      clock += seconds * alive;
      threads.forEach(({ speed }, i) => {
        const inSlot = motion!.loops.has(i) && scroll > 40 ? closed[i] : 0;
        turns[i] += seconds * alive * (speed + inSlot / RING_TURN);
      });
    }
    const settled = follow(now, seconds);
    askForLily();
    draw();
    if (paused && settled) {
      cancelAnimationFrame(raf);
      raf = 0;
      return;
    }

    // Less detail if this device can't keep up, and the poster if that doesn't help. Judged on the
    // median of 40 frames, or of a second where 40 take longer.
    late.push(seconds * 1000);
    if (late.length === 40 || late.reduce((sum, ms) => sum + ms) >= 1000) {
      const median = late.sort((a, b) => a - b)[late.length >> 1];
      late = [];
      strikes = median > TOO_LATE ? strikes + 1 : 0;
      if (strikes > DETAIL.length) return stop();
      if (median > LATE && level < DETAIL.length - 1) {
        level++;
        fit();
      }
    }
  };
  /** Draws while there's something to draw. Paused, that is until everything has settled again. */
  const run = () => {
    const should = !!field && !!load && !!motion && !document.hidden;
    if (should && !raf) {
      last = performance.now();
      late = [];
      raf = requestAnimationFrame(step);
    } else if (!should && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  const changed = () =>
    onChange({ moving: root.dataset.motion === 'on', paused });

  const showCanvas = () => {
    if (root.dataset.motion === 'on') return;
    canvas.hidden = false;
    if (!canvas.isConnected) layer.append(canvas);
    root.dataset.motion = 'on';
    changed();
  };
  const showPoster = () => {
    canvas.hidden = true;
    delete root.dataset.motion;
    picture.style.removeProperty('--poster-left');
    changed();
  };

  const stop = () => {
    stopping.abort();
    cancelAnimationFrame(raf);
    resizes.disconnect();
    worker.terminate();
    field?.dispose();
    field = undefined;
    showPoster();
    canvas.remove();
  };
  const fail = (error: unknown) => {
    console.warn('The page stays without its ribbon:', error);
    stop();
  };

  /** Measures the page again and asks for a route through it. */
  const measure = () => {
    ({ stage, eye } = measureEye());
    const measured = measurePage(page, eye, repos);
    closing = measured.closing;
    view = window.innerHeight;
    rows = measured.rows.map(({ y, repos: each }) => ({
      y,
      threads: threads.flatMap(({ repo }, i) => (each.includes(repo) ? i : [])),
    }));
    fit();
    if (!field) return;
    asked.route++;
    send({ type: 'route', id: asked.route, page: measured });
  };

  /** Uploads the particles: once at the start, and again after a lost context. */
  const begin = (data: RibbonField) => {
    ({ threads, band } = data);
    if (turns.length !== threads.length) {
      turns = new Float32Array(threads.length);
      pose = new Float32Array(threads.length * 4);
      wind = new Float32Array(threads.length * 4);
      closed = new Float32Array(threads.length);
    }
    try {
      field = createField(canvas, data);
    } catch (error) {
      return fail(error);
    }
    measure();
    asked.load++;
    send({ type: 'load-in', id: asked.load, stage });
  };

  const ready = () => {
    if (!field || !load || !motion) return;
    draw();
    showCanvas();
    run();
  };

  worker.addEventListener('error', fail);
  worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
    if (data.type === 'field') return begin(data.field);
    if (!field) return;
    if (data.type === 'lily') {
      field.setLily(data.lily);
      lilyIs = 'here';
      return run();
    }
    if (data.type === 'route') {
      if (data.id !== asked.route) return;
      route = data.route;
      river = undefined;
      hanging.river = false;
      field.setRoute(route, frame);
      askForRiver();
      hang();
      return ready();
    }
    if (data.type === 'river') {
      if (data.id !== asked.route) return;
      river = data.river;
      return run();
    }
    if (data.id !== asked.load) return;
    load = data.load;
    field.setLoadIn(load);
    // The load-in is for the Eye. Further down the page, or with the poster already at full strength,
    // the canvas picks up from the finished picture.
    time =
      root.dataset.motion && window.scrollY < eye.bottom / 2 ? 0 : load.length;
    clock = alive = push = 0;
    ready();
  });

  // Browsers take the context away when the GPU resets or memory runs short. The page does without
  // until it comes back, if it does.
  canvas.addEventListener(
    'webglcontextlost',
    (event) => {
      event.preventDefault();
      field = undefined;
      lilyIs = 'missing';
      run();
      showPoster();
    },
    { signal },
  );
  canvas.addEventListener('webglcontextrestored', prepare, { signal });

  let waiting = 0;
  const resizes = new ResizeObserver(() => {
    clearTimeout(waiting);
    waiting = window.setTimeout(measure, 120);
  });
  resizes.observe(page);
  document.addEventListener('visibilitychange', run, { signal });
  // Reads only. While frames are being drawn each one looks for itself; this wakes a paused page.
  document.addEventListener('scroll', run, { signal, passive: true });

  // Mouse and pen only: a finger on the page is there to scroll it.
  document.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      pointer = {
        x: event.clientX,
        y: event.clientY,
        moved: performance.now(),
      };
      if (!paused) run();
    },
    { signal, passive: true },
  );
  root.addEventListener(
    'pointerleave',
    () => {
      if (pointer) pointer.moved = -Infinity;
    },
    { signal },
  );

  prepare();
  return {
    stop,
    choose(next: Look) {
      look = next;
      askForRiver();
      run();
    },
    togglePause() {
      paused = !paused;
      run();
      changed();
    },
  };
}

/** Runs the ribbon whenever the visitor's motion setting allows it. */
export function ribbon(options: RibbonOptions) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let running = reduced.matches ? undefined : start(options);
  reduced.addEventListener('change', () => {
    running?.stop();
    running = reduced.matches ? undefined : start(options);
  });
  return {
    togglePause: () => running?.togglePause(),
    choose(look: Look) {
      options.look = look;
      running?.choose(look);
    },
  };
}
