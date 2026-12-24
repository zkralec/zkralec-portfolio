// Moves the hero: puts a canvas over the poster, plays a load-in, then lets the rings turn and give
// way to the pointer. The poster is already on screen when this starts. If anything here fails, or
// motion is reduced, the poster is simply what stays.
//
// html[data-motion] says which of the two is showing. Absent: the poster, at full strength.
// `wait`: the poster dimmed, before the particles arrive (MotionGate.astro). `on`: the canvas.
import type { LoadIn, LoadInName, Stage } from '../../lib/hero-motion';
import { unprojector, views, type ViewName } from '../../lib/hero-views';
import { createField, type Field } from './field';
import type { FieldData, FromWorker, ToWorker } from './messages';

/** The most canvas pixels per CSS pixel, and what to fall back to if frames come late. */
const RATIOS = [1.5, 1, 0.75];
const LATE = 1000 / 40;
/**
 * Slower than this and it stops, leaving the poster. When graphics fall under about 10 frames a
 * second, as they can without a GPU, Chrome drops keyboard scrolls. Phones in low-power mode are
 * held to 30, so the limit stays below that.
 */
const TOO_LATE = 1000 / 20;
/** The rings ease into their turn over this many seconds. */
const EASE_IN = 4;
/** How long after its last move the pointer keeps pushing, in milliseconds. */
const POINTER_REST = 900;

export interface HeroOptions {
  /** The .comp element of HeroComposition.astro. */
  composition: HTMLElement;
  /** Where the archive file is: /hero-archive.json. */
  archive: string;
  /** Which load-in to play, asked each time one starts. */
  loadIn: () => LoadInName;
  /** Called when the canvas takes over or gives way to the poster, and on pause and play. */
  onChange: (state: { moving: boolean; paused: boolean }) => void;
}

export interface HeroMotion {
  /** Plays the load-in from its beginning. */
  replay(): void;
  togglePause(): void;
}

const page = document.documentElement;

/** Starts everything; `stop` takes it all away again and leaves the poster. */
function start({ composition, archive, loadIn, onChange }: HeroOptions) {
  const frame = composition.querySelector<HTMLElement>('.comp-poster')!;
  const poster = frame.querySelector('img')!;
  const view = composition.dataset.view as ViewName;
  const wide = matchMedia('(min-width: 40rem)');

  /** Where the poster's CSS has put the disc, so the canvas draws it in the same place. */
  const measureStage = (): Stage => {
    const crop = views[view][wide.matches ? 'wide' : 'phone'];
    const box = frame.getBoundingClientRect();
    const image = poster.getBoundingClientRect();
    const radius = image.width / (crop.right - crop.left);
    return {
      crop,
      x: image.left - box.left - crop.left * radius,
      y: image.top - box.top - crop.top * radius,
      radius,
      width: box.width,
      height: box.height,
    };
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
  let load: LoadIn | undefined;
  let stage = measureStage();
  let request = 0;
  let quality = 0;
  let paused = false;
  let onScreen = true;
  let raf = 0;
  let last = 0;
  let time = 0;
  let turned = 0;
  let late: number[] = [];
  let strikes = 0;

  // The pointer on the stage, where the field thinks it is (it lags a little), and its push.
  let pointer: { x: number; y: number; moved: number } | undefined;
  let felt: [number, number] | undefined;
  let push = 0;

  const ratio = () => Math.min(window.devicePixelRatio, RATIOS[quality]);
  const draw = () => {
    if (!field || !load) return;
    // The dimmed poster holds the disc's place while the load-in fills it.
    const fade = load.waitsInView ? 1 : (load.finale ?? load.length);
    frame.style.setProperty(
      '--poster-left',
      String(Math.max(0, 1 - time / fade)),
    );
    field.draw({ time, turned, pointer: [...(felt ?? [0, 0]), push] });
  };

  const step = (now: number) => {
    raf = requestAnimationFrame(step);
    // A long gap is a hidden tab or a stall, not time the visitor watched. The first frame can
    // carry a time from just before it was asked for.
    const seconds = Math.min(0.25, Math.max(0, now - last) / 1000);
    last = now;
    if (!load) return;
    time += seconds;
    const since = time - load.length;
    if (since > 0) turned += seconds * Math.min(1, since / EASE_IN) ** 2;

    const pushing = pointer && now - pointer.moved < POINTER_REST;
    push +=
      ((pushing ? 1 : 0) - push) *
      (1 - Math.exp(-seconds / (pushing ? 0.15 : 0.7)));
    if (push < 0.001) push = 0;
    if (pointer) {
      const at = unprojector(stage.crop)(
        (pointer.x - stage.x) / stage.radius,
        (pointer.y - stage.y) / stage.radius,
      );
      const follow = 1 - Math.exp(-seconds / 0.09);
      felt =
        push && felt
          ? [
              felt[0] + (at[0] - felt[0]) * follow,
              felt[1] + (at[1] - felt[1]) * follow,
            ]
          : at;
    }
    draw();

    // Fewer pixels if this device can't keep up, and the poster if that doesn't help. Judged on
    // the median of 40 frames, or of a second where 40 take longer.
    late.push(seconds * 1000);
    if (late.length === 40 || late.reduce((sum, ms) => sum + ms) >= 1000) {
      const median = late.sort((a, b) => a - b)[late.length >> 1];
      late = [];
      strikes = median > TOO_LATE ? strikes + 1 : 0;
      if (strikes === RATIOS.length) return stop();
      if (median > LATE && quality < RATIOS.length - 1) {
        quality++;
        field?.fit(stage, ratio());
      }
    }
  };
  const run = () => {
    const should = !!field && !!load && !paused && onScreen && !document.hidden;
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
    onChange({ moving: page.dataset.motion === 'on', paused });
  const pause = (value: boolean) => {
    paused = value;
    run();
    changed();
  };
  const askLoadIn = () => {
    request++;
    send({ type: 'load-in', id: request, name: loadIn(), stage });
  };

  const showCanvas = () => {
    canvas.hidden = false;
    if (!canvas.isConnected) frame.append(canvas);
    page.dataset.motion = 'on';
    changed();
  };
  const showPoster = () => {
    canvas.hidden = true;
    delete page.dataset.motion;
    frame.style.removeProperty('--poster-left');
    changed();
  };

  const stop = () => {
    stopping.abort();
    cancelAnimationFrame(raf);
    resizes.disconnect();
    sights.disconnect();
    worker.terminate();
    field?.dispose();
    field = undefined;
    showPoster();
    canvas.remove();
  };
  const fail = (error: unknown) => {
    console.warn('The hero stays a still picture:', error);
    stop();
  };

  /** Uploads the particles: once at the start, and again after a lost context. */
  const begin = (data: FieldData) => {
    try {
      field = createField(canvas, data);
    } catch (error) {
      return fail(error);
    }
    field.fit(stage, ratio());
    askLoadIn();
  };

  worker.addEventListener('error', fail);
  worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
    if (data.type === 'field') return begin(data.field);
    if (data.id !== request || !field) return;
    load = data.load;
    field.setLoadIn(load);
    // With the poster at full strength the visitor has already seen the finished picture, so the
    // canvas picks up from there: after a lost context, or when the start took too long.
    time = page.dataset.motion ? 0 : load.length;
    turned = push = 0;
    draw();
    showCanvas();
    run();
  });

  // Browsers take the context away when the GPU resets or memory runs short, often from a tab in
  // the background. The poster stands in until it comes back, if it does.
  canvas.addEventListener(
    'webglcontextlost',
    (event) => {
      // Without this the browser never gives it back.
      event.preventDefault();
      field = undefined;
      run();
      showPoster();
    },
    { signal },
  );
  canvas.addEventListener('webglcontextrestored', prepare, { signal });

  const resizes = new ResizeObserver(() => {
    stage = measureStage();
    field?.fit(stage, ratio());
    draw();
  });
  resizes.observe(frame);
  const sights = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    run();
  });
  sights.observe(frame);
  document.addEventListener('visibilitychange', run, { signal });

  // Mouse and pen only: a finger on the field is there to scroll the page.
  composition.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      const box = frame.getBoundingClientRect();
      pointer = {
        x: event.clientX - box.left,
        y: event.clientY - box.top,
        moved: performance.now(),
      };
    },
    { signal, passive: true },
  );
  composition.addEventListener(
    'pointerleave',
    () => {
      if (pointer) pointer.moved = -Infinity;
    },
    { signal },
  );

  prepare();
  return {
    stop,
    replay() {
      if (!field) return;
      askLoadIn();
      pause(false);
    },
    togglePause: () => pause(!paused),
  };
}

/** Runs the hero whenever the visitor's motion setting allows it. */
export function heroMotion(options: HeroOptions): HeroMotion {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let running = reduced.matches ? undefined : start(options);
  reduced.addEventListener('change', () => {
    running?.stop();
    running = reduced.matches ? undefined : start(options);
  });
  return {
    replay: () => running?.replay(),
    togglePause: () => running?.togglePause(),
  };
}
