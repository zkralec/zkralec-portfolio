// Runs /lab/hero-motion: puts a canvas over the poster, plays the chosen load-in, then lets the
// rings turn and give way to the pointer. The poster is already on screen when this starts. If
// anything here fails, or motion is reduced, the poster is simply what stays.
import {
  loadIns,
  type LoadIn,
  type LoadInName,
  type Stage,
} from '../../lib/hero-motion';
import { unprojector, views, type ViewName } from '../../lib/hero-views';
import { createField, type Field } from './field';
import type { FieldData, FromWorker, ToWorker } from './messages';

const page = document.documentElement;
const composition = document.querySelector<HTMLElement>('.comp[data-view]')!;
const frame = composition.querySelector<HTMLElement>('.comp-poster')!;
const poster = frame.querySelector('img')!;
const controls = document.querySelector<HTMLFormElement>('[data-controls]')!;
const pauseButton = controls.querySelector<HTMLButtonElement>('[data-pause]')!;
const view = composition.dataset.view as ViewName;

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const wide = matchMedia('(min-width: 40rem)');

/** The most canvas pixels per CSS pixel, and what to fall back to if frames come late. */
const RATIOS = [1.5, 1, 0.75];
const LATE = 1000 / 40;
/** The rings ease into their turn over this many seconds. */
const EASE_IN = 4;
/** How long after its last move the pointer keeps pushing, in milliseconds. */
const POINTER_REST = 900;

/** Where the poster's CSS has put the disc, so the canvas draws it in the same place. */
function measureStage(): Stage {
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
}

const chosen = () => new FormData(controls).get('load') as LoadInName;

/** Starts everything; the returned function takes it all away again and leaves the poster. */
function start() {
  const canvas = document.createElement('canvas');
  const worker = new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
  });
  const stopping = new AbortController();
  const { signal } = stopping;
  const send = (message: ToWorker) => worker.postMessage(message);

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
    // A long gap is a hidden tab or a stall, not time the visitor watched.
    const seconds = Math.min(0.25, (now - last) / 1000);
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

    // Fewer pixels if this device can't keep up. Judged on the median of 40 frames.
    late.push(seconds * 1000);
    if (late.length === 40) {
      const median = late.sort((a, b) => a - b)[20];
      late = [];
      if (median > LATE && quality < RATIOS.length - 1) {
        quality++;
        field?.fit(stage, ratio());
      }
    }
  };
  const run = () => {
    const should = !!load && !paused && onScreen && !document.hidden;
    if (should && !raf) {
      last = performance.now();
      late = [];
      raf = requestAnimationFrame(step);
    } else if (!should && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  const pause = (value: boolean) => {
    paused = value;
    pauseButton.textContent = paused ? 'Play' : 'Pause';
    run();
  };
  const play = () => {
    request++;
    send({ type: 'load-in', id: request, name: chosen(), stage });
  };

  const stop = () => {
    stopping.abort();
    cancelAnimationFrame(raf);
    resizes.disconnect();
    sights.disconnect();
    worker.terminate();
    field?.dispose();
    canvas.remove();
    delete page.dataset.motion;
    frame.style.removeProperty('--poster-left');
    controls.inert = true;
  };
  const fail = (error: unknown) => {
    console.warn('The hero stays a still picture:', error);
    stop();
  };

  const begin = (data: FieldData) => {
    try {
      field = createField(canvas, data);
    } catch (error) {
      return fail(error);
    }
    frame.append(canvas);
    field.fit(stage, ratio());
    page.dataset.motion = 'on';
    controls.inert = false;
    play();
  };

  worker.addEventListener('error', fail);
  worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
    if (data.type === 'field') begin(data.field);
    else if (data.id === request) {
      load = data.load;
      field?.setLoadIn(load);
      time = turned = push = 0;
      draw();
      pause(false);
    }
  });
  canvas.addEventListener('webglcontextlost', fail, { signal });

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

  controls.addEventListener(
    'change',
    () => {
      remember(chosen());
      play();
    },
    { signal },
  );
  controls.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      play();
    },
    { signal },
  );
  pauseButton.addEventListener('click', () => pause(!paused), { signal });

  send({
    type: 'prepare',
    url: new URL(controls.dataset.archive!, location.href).href,
  });
  return stop;
}

/** Keeps the choice in the address, and in the links to the other compositions. */
function remember(name: LoadInName) {
  const url = new URL(location.href);
  url.searchParams.set('load', name);
  history.replaceState(history.state, '', url);
  for (const link of document.querySelectorAll<HTMLAnchorElement>(
    'nav a[href^="/lab/hero-motion"]',
  ))
    link.setAttribute('href', link.pathname + url.search);
}

const asked = new URLSearchParams(location.search).get('load');
if (asked && asked in loadIns) {
  controls.querySelector<HTMLInputElement>(`[value="${asked}"]`)!.checked =
    true;
  remember(asked as LoadInName);
}

// The poster is what visitors wait for, so nothing competes with its download.
await poster.decode().catch(() => {});
let stop = reduced.matches ? undefined : start();
reduced.addEventListener('change', () => {
  stop?.();
  stop = undefined;
  if (!reduced.matches) {
    page.dataset.motion = 'wait';
    stop = start();
  }
});
