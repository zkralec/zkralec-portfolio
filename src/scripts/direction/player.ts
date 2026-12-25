// Runs a scene at /lab/direction: one canvas, as large as the screen, over or under the page's text. The
// poster is there first and stays if anything fails, motion is reduced or the device is too slow, and the
// page is complete without any of this.
//
// It reads where the page is scrolled to and never sets it.
//
// The canvas moves with the page, and every frame puts it back over the screen. It isn't position: fixed
// because the browser scrolls first and lets scripts draw after: this way whatever is drawn stays with
// the text in between, and a margin above and below covers what scrolls in.
//
// html[data-motion] says what is showing. Absent: the poster. `wait`: the poster dimmed, before the light
// comes up (MotionGate.astro). `on`: the canvas.
import {
  reader,
  scaleOf,
  stopsOn,
  type Reader,
  type Stops,
} from '../../lib/direction-chart';
import { threadMotion, type ThreadMotion } from '../../lib/direction-motion';
import { smooth, type Path } from '../../lib/direction-path';
import {
  ringsOf,
  scenes,
  SCROLL_BOOST,
  speeds,
  turnBy,
  type DirectionName,
  type Layout,
  type ModelName,
  type Scene,
  type SpeedName,
} from '../../lib/direction-scenes';
import { createField, type Field, type Uniforms } from './field';
import { looks } from './looks';
import {
  channels,
  drawLetters,
  measureLayout,
  measureQuiet,
  type Quiet,
} from './measure';
import type { FieldData, FromWorker, ToWorker } from './messages';
import { createReading } from './reading';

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
/** Seconds the light takes to come up, and everything takes to get under way after a start. */
const DAWN = 5;
const EASE_IN = 4;
/** Seconds it takes to follow the scroll, and how far behind it may ever fall, in screens. */
const FOLLOW = 0.075;
const BEHIND = 0.12;
/** Seconds one model takes to turn into the other, one way. */
const CHANGE = 0.45;
/** The model is fetched once its chapter is this many screens away. */
const NEAR = 1.6;
/** How long after its last move the pointer keeps pushing, in milliseconds. */
const POINTER_REST = 900;
/** Canvas above and below the screen, in CSS pixels, for what scrolls in between two frames. */
const MARGIN = 96;
/** How far the lines of a thread overlap along it, on average. */
const OVERLAP = 1.7;
/** How fast the chart's light creeps, as a share of the pace light runs down threads. */
const CREEP = 0.05;
/** How many boxes of text the last step can keep clear. */
const BOXES = 8;

export interface Choice {
  model: ModelName;
  speed: SpeedName;
}
export interface PlayerOptions {
  stage: HTMLElement;
  direction: DirectionName;
  archive: string;
  models: Record<ModelName, string>;
  /** The repo whose thread becomes a model. */
  repo: number;
  choice: Choice;
  onChange: (state: { moving: boolean; paused: boolean }) => void;
}

const root = document.documentElement;
const absolute = (url: string) => new URL(url, location.href).href;
const linear = (hex: string) => {
  const value = parseInt(hex.trim().slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255].map(
    (byte) => (byte / 255) ** 2.2,
  );
};

function start(options: PlayerOptions) {
  const { stage, direction, onChange } = options;
  const layer = stage.querySelector<HTMLElement>('[data-field]')!;
  const look = looks[direction];
  const canvas = document.createElement('canvas');
  const worker = new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
  });
  const stopping = new AbortController();
  const { signal } = stopping;
  const send = (message: ToWorker) => worker.postMessage(message);
  const prepare = () =>
    send({
      type: 'prepare',
      url: absolute(options.archive),
      repo: options.repo,
      chart: !!look.kind.chart,
      fibers: look.fibers,
    });
  const colors = getComputedStyle(root);
  const [copper, cream, ice] = [0, 50, 100].map((stop) =>
    linear(colors.getPropertyValue(`--color-ramp-${stop}`)),
  );
  // What is under the canvas: the page, and the letters that threads pass in front of.
  const ground = channels(colors.backgroundColor);
  const ink = channels(
    getComputedStyle(stage.querySelector('[data-letters]') ?? root).color,
  );

  let field: Field | undefined;
  let data: FieldData | undefined;
  let path: Path | undefined;
  let motion: ThreadMotion | undefined;
  /** The chart, if there is one: how it lies on the path, and what of it is read when. */
  let chart: { stops: Stops; time: number[]; read: Reader } | undefined;
  const reading = createReading(stage);
  let layout: Layout;
  let scene: Scene;
  let quiet: Quiet[] = [];
  /** What is waited for: only the answer to the latest question counts. */
  const asked = { path: 0, model: 0 };
  let level = 0;
  let strikes = 0;
  let paused = false;
  let raf = 0;
  let last = 0;
  let late: number[] = [];

  let { choice } = options;
  /** The model that is loaded, and how far it is there: it goes and comes back as another. */
  let model: { name: ModelName; here: boolean } | undefined;
  let there = 0;
  const pace = { ...speeds[choice.speed] };

  let dawn = 0;
  let alive = 0;
  let clock = 0;
  let flow = 0;
  let turned = 0;
  let spin = 0;
  let surge = 0;
  let creep = 0;
  let scroll = window.scrollY;
  let pose = new Float32Array(0);
  let wind = new Float32Array(0);
  let rings = new Float32Array(0);
  let grains = new Float32Array(0);
  let shares: number[] = [];
  let leaving: { exit: number; ahead: number; rest: number }[] = [];

  let pointer: { x: number; y: number; moved: number } | undefined;
  let felt: [number, number] = [0, 0];
  let push = 0;

  /** The screen without a phone's address bar, so its coming and going changes nothing. */
  const screenHeight = () => layer.querySelector('i')!.offsetHeight;
  const fit = () => {
    const height = layout.view + 2 * MARGIN;
    canvas.style.height = `${height}px`;
    const { ratio, lines } = DETAIL[level];
    field?.fit(
      layout.width,
      height,
      Math.min(window.devicePixelRatio, ratio),
      lines,
    );
  };

  const draw = () => {
    if (!field || !data || !motion || !path) return;
    const { threads, modelThread } = data;
    const top = window.scrollY - MARGIN;
    canvas.style.transform = `translateY(${top}px)`;
    const { ratio, lines } = DETAIL[level];
    const [shortest, longest] = look.lines;
    threads.forEach((thread, i) => {
      const { tail, head, out, lean, even } = motion!(i, scroll);
      pose.set([tail, head, turned * thread.speed, shares[i]], i * 4);
      wind.set([out, lean, even, leaving[i].exit], i * 4);
      // Lines are as long as it takes for a thread of so many to look unbroken.
      const each = (OVERLAP * thread.fibers) / (thread.lines * lines);
      const fits = (length: number) =>
        Math.min(longest, Math.max(shortest, length * each));
      grains.set(
        [
          fits(2 * Math.PI * rings[i * 4]),
          fits((head - tail) / Math.max(0.05, out)),
          leaving[i].ahead,
          thread.fibers,
        ],
        i * 4,
      );
    });
    const light = chart ? lightAt(chart) : 0;
    const readout =
      chart &&
      reading?.show({
        path,
        ...chart,
        span: data.span,
        s: light,
        scroll: window.scrollY,
        layout,
      });
    const camera = scene.camera(window.scrollY);
    const place = scene.models[model?.name ?? choice.model];
    const formed = model?.here ? scene.formed(scroll) * there : 0;
    // The larger the model, the farther apart its lines: they are longer then, and brighter. On a tall
    // screen less so, since it opens right in front of the reader there.
    const large = Math.max(1, layout.places.model.width / 960);
    const brighter = large ** (layout.width < layout.view ? 1 : 1.4);
    // Where only some of its lines are drawn, they are longer and brighter, so it gives the same light.
    const fewer = Math.sqrt(1 / lines);
    const speed = speeds[choice.speed];
    const page = [top, 1, layout.view + 2 * MARGIN];
    const boxes = new Float32Array(BOXES * 4);
    const calm = new Float32Array(BOXES * 2);
    [...quiet, ...(readout ?? [])]
      .map(({ box, fixed, light, shown = 1 }) => ({
        ...box,
        y: box.y + (fixed ? window.scrollY : 0),
        light,
        shown,
      }))
      .filter(({ y, height }) => y + height > top && y < top + page[2])
      .slice(0, BOXES)
      .forEach(({ x, y, width, height, light, shown }, i) => {
        boxes.set([x, y, x + width, y + height], i * 4);
        calm.set([light, shown], i * 2);
      });
    page[1] = Math.min(window.devicePixelRatio, ratio);
    const more = look.frame({
      scene,
      layout,
      scroll,
      top,
      clock,
      light,
      stops: chart?.stops,
    });
    const strokes: Uniforms = {
      pose,
      wind,
      grains,
      ring: rings,
      ...(scene.eye && {
        eyeAt: scene.eye.at,
        eyeRight: scene.eye.right,
        eyeDown: scene.eye.down,
      }),
      turn: camera.turn,
      camera: [...camera.at, camera.lens],
      center: [camera.center[0], camera.center[1] + MARGIN],
      light: [clock, flow, speed.apart * path.unit, speed.lit],
      pulse: [
        0.26 * speed.apart * path.unit,
        110 * path.unit,
        look.pulse * alive,
        dawn,
      ],
      model: [formed, modelThread, place.size, look.model * brighter * fewer],
      modelAt: place.at,
      modelTurn: spun(turnBy(place.tilt), spin * place.spin),
      modelKind: [
        (model?.name ?? choice.model) === 'galaxy' ? 1 : 0,
        look.grain * large * fewer,
      ],
      pointer: [...felt, push],
      ...more.strokes,
    };
    field.draw({
      strokes,
      finish: {
        copper,
        cream,
        ice,
        ground,
        ink,
        view: [MARGIN, layout.view, layout.width, page[2]],
        page,
        quiet: boxes,
        calm,
        ...more.finish,
      },
      allSharp: more.allSharp,
    });
  };

  /**
   * Where on the path the chart's light is. It comes in along the paper as the page opens, and at the top
   * it goes on creeping forward a little.
   */
  const lightAt = ({ stops, read }: NonNullable<typeof chart>) => {
    const most = 0.3 * (stops[1] - stops[0]);
    const crept = most * (1 - Math.exp(-creep / most));
    const to = read.at(scroll) + crept * (1 - smooth(scroll / read.until));
    return stops[0] + (to - stops[0]) * (1 - (1 - dawn) ** 3);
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
    const most = BEHIND * layout.view;
    const before = scroll;
    scroll = Math.min(to + most, Math.max(to - most, scroll));
    scroll = ease(scroll, to, closer(FOLLOW), 0.2);

    // Scrolling hurries the light along by a little, never by much.
    const gone = Math.abs(scroll - before) / layout.view;
    surge = ease(
      surge,
      paused ? 0 : Math.min(1, gone / Math.max(seconds, 0.004)),
      closer(0.6),
      2e-3,
    );
    const speed = speeds[choice.speed];
    for (const key of ['run', 'turn', 'shimmer'] as const)
      pace[key] = ease(pace[key], speed[key], closer(0.5), speed[key] * 0.01);
    there = ease(
      there,
      model?.here && model.name === choice.model ? 1 : 0,
      closer(CHANGE / 2),
      4e-3,
    );
    if (!there && model?.name !== choice.model) model = undefined;

    // Pause is for the pointer's push too: it lets go, and quickly.
    const pushing = !paused && !!pointer && now - pointer.moved < POINTER_REST;
    push = ease(
      push,
      pushing ? 1 : 0,
      closer(pushing ? 0.3 : paused ? 0.2 : 0.9),
      0.01,
    );
    if (pushing) settled = false;
    if (pointer) {
      const share = push ? closer(0.14) : 1;
      felt = [
        felt[0] + (pointer.x - felt[0]) * share,
        felt[1] + (pointer.y + MARGIN - felt[1]) * share,
      ];
    }
    return settled;
  };

  /** Fetches the model once its chapter is near. */
  const askForModel = () => {
    if (model || !field) return;
    const { chapter } = layout.places;
    const away = Math.max(
      chapter.y - (scroll + layout.view),
      scroll - (chapter.y + chapter.height),
    );
    if (away > (NEAR - 1) * layout.view) return;
    model = { name: choice.model, here: false };
    asked.model++;
    send({
      type: 'model',
      id: asked.model,
      url: absolute(options.models[choice.model]),
    });
  };

  const step = (now: number) => {
    raf = requestAnimationFrame(step);
    // A long gap is a hidden tab or a stall, not time the visitor watched. The first frame can carry a
    // time from just before it was asked for.
    const seconds = Math.min(0.25, Math.max(0, now - last) / 1000);
    last = now;
    if (!paused) {
      dawn = Math.min(1, dawn + seconds / DAWN);
      alive = Math.min(1, alive + seconds / EASE_IN);
      const slow = alive * alive * (3 - 2 * alive);
      clock += seconds * slow * pace.shimmer;
      turned += seconds * slow * pace.turn;
      spin += seconds * slow * pace.turn;
      flow += seconds * slow * pace.run * (1 + SCROLL_BOOST * surge);
      creep += seconds * slow * pace.run * CREEP;
    }
    const settled = follow(now, seconds);
    askForModel();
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
    const should = !!field && !!motion && !document.hidden;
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
    console.warn('The page stays without its light:', error);
    stop();
  };

  /** Measures the page again and asks for a path through it. */
  const measure = () => {
    layout = measureLayout(stage, screenHeight());
    scene = scenes[direction]!(layout);
    quiet = measureQuiet(stage);
    fit();
    if (!field || !data) return;
    const { threads } = data;
    const placed = scene.eye
      ? ringsOf(scene.eye, threads, look.gather)
      : threads.map((_, i) => [1, 1, (2 * i) / (threads.length - 1) - 1, 0]);
    rings = Float32Array.from(placed.flat());
    // Threads differ a hundredfold in how many lines they have. Light evens that out by half.
    const middle = placed.map(
      ([radius], i) => threads[i].lines / (radius * placed[i][1]),
    );
    leaving = placed.map(
      ([radius]) => scene.leaving?.(radius) ?? { exit: 0, ahead: 0, rest: 0 },
    );
    const usual = [...middle].sort((a, b) => a - b)[middle.length >> 1];
    shares = middle.map((each) => (usual / each) ** look.even);
    if (look.letters) {
      const ratio = Math.min(window.devicePixelRatio, DETAIL[0].ratio);
      field.setLetters(
        [...stage.querySelectorAll<HTMLElement>('[data-letters]')].map(
          (heading) => drawLetters(heading, ratio),
        ),
      );
    }
    asked.path++;
    send({ type: 'path', id: asked.path, plan: scene.plan });
  };

  /** Uploads the particles: once at the start, and again after a lost context. */
  const begin = (from: FieldData) => {
    data = from;
    pose = new Float32Array(data.threads.length * 4);
    wind = new Float32Array(data.threads.length * 4);
    grains = new Float32Array(data.threads.length * 4);
    try {
      field = createField(canvas, data, look.kind);
    } catch (error) {
      return fail(error);
    }
    measure();
  };

  worker.addEventListener('error', fail);
  worker.addEventListener(
    'message',
    ({ data: message }: MessageEvent<FromWorker>) => {
      if (message.type === 'field') return begin(message.field);
      if (!field || !data) return;
      if (message.type === 'model') {
        if (message.id !== asked.model || !model) return;
        field.setModel(message.form);
        model.here = true;
        return run();
      }
      if (message.id !== asked.path) return;
      const first = !path;
      path = message.path;
      field.setPath(path);
      const radii = data.threads.map((_, i) => rings[i * 4]);
      motion = threadMotion({
        path,
        empties: scene.empties,
        rest: leaving.map(({ rest }) => rest),
        view: layout.view,
        most: root.scrollHeight - window.innerHeight,
        radii,
      });
      if (look.kind.chart) {
        const stops = stopsOn(path, layout);
        chart = {
          stops,
          time: scaleOf(...data.span).time,
          read: reader(path, stops, layout),
        };
      }
      // The light comes up around the Eye. Further down the page, or with the poster already at full
      // strength, it is up.
      if (first)
        dawn = root.dataset.motion && window.scrollY < layout.view / 2 ? 0 : 1;
      draw();
      showCanvas();
      run();
    },
  );

  // Browsers take the context away when the GPU resets or memory runs short. The page does without until
  // it comes back, if it does.
  canvas.addEventListener(
    'webglcontextlost',
    (event) => {
      event.preventDefault();
      field = undefined;
      model = undefined;
      there = 0;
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
  resizes.observe(stage);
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
    choose(next: Choice) {
      choice = next;
      run();
    },
    togglePause() {
      paused = !paused;
      run();
      changed();
    },
  };
}

/** A tilt with a turn about the model's own axis in front of it. */
function spun(tilt: number[], turns: number) {
  const angle = 2 * Math.PI * turns;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const [x, y, z] = [tilt.slice(0, 3), tilt.slice(3, 6), tilt.slice(6)];
  return [
    ...x.map((v, k) => v * c + y[k] * s),
    ...x.map((v, k) => y[k] * c - v * s),
    ...z,
  ];
}

/** Runs the scene whenever the visitor's motion setting allows it. */
export function play(options: PlayerOptions) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let running = reduced.matches ? undefined : start(options);
  reduced.addEventListener('change', () => {
    running?.stop();
    running = reduced.matches ? undefined : start(options);
  });
  return {
    togglePause: () => running?.togglePause(),
    choose(choice: Choice) {
      options.choice = choice;
      running?.choose(choice);
    },
  };
}
