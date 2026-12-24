// Runs the field at /lab/hero-depth. A copy of src/scripts/hero-motion/player.ts, the home page's,
// so that page stays as it is while a version is chosen. The same rules hold: the poster is there
// first and stays if anything fails, motion is reduced or the device is too slow.
//
// What's new is that it reads where the page has scrolled to. It never sets it. And paused no longer
// means that nothing is drawn: it stops what moves by itself, while the scene still answers to the
// scroll and the pointer.
import {
  poseOf,
  REST,
  type Pose,
  type VersionName,
} from '../../lib/hero-depth';
import type { LoadIn, Stage } from '../../lib/hero-motion';
import type { Crop, CropName } from '../../lib/hero-views';
import type { FieldData, FromWorker, ToWorker } from '../hero-motion/messages';
import { createField, type Box, type Field } from './field';

/** The most canvas pixels per CSS pixel, and what to fall back to if frames come late. */
const RATIOS = [1.5, 1, 0.75];
const LATE = 1000 / 40;
/** Slower than this three times running and it stops, leaving the poster. */
const TOO_LATE = 1000 / 20;
/** The rings ease into their turn and shimmer over this many seconds after the load-in. */
const EASE_IN = 4;
/** How long after its last move the pointer keeps pushing, in milliseconds. */
const POINTER_REST = 900;
/** Seconds it takes to follow the scroll, the pointer, and a change of version. */
const FOLLOW = { scroll: 0.07, lean: 0.28, version: 0.3 };
/** Clear space around the headline and links, in CSS pixels. */
const MARGIN = 8;

export interface DepthOptions {
  /** The .comp element of HeroComposition.astro. */
  composition: HTMLElement;
  archive: string;
  /** What the poster shows, from the page: see lab.ts for why it isn't imported. */
  crops: Record<CropName, Crop>;
  version: () => VersionName;
  onChange: (state: { moving: boolean; paused: boolean }) => void;
}

const page = document.documentElement;
const poseKeys = Object.keys(REST) as (keyof Pose)[];

function start({
  composition,
  archive,
  crops,
  version,
  onChange,
}: DepthOptions) {
  const frame = composition.querySelector<HTMLElement>('.comp-poster')!;
  const poster = frame.querySelector('img')!;
  const wide = matchMedia('(min-width: 40rem)');

  /** Where the poster's CSS has put the disc, and how far down the page the hero ends. */
  const measureStage = (): Stage & { end: number } => {
    const crop = crops[wide.matches ? 'wide' : 'phone'];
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
      end: box.bottom + window.scrollY,
    };
  };
  /** The box around all text that sits over the field. */
  const measureText = (): Box => {
    const origin = frame.getBoundingClientRect();
    let [left, top, right, bottom] = [Infinity, Infinity, 0, 0];
    for (const element of composition.querySelectorAll(
      '.comp-title, .comp-lead, .button, .comp-links',
    )) {
      const range = document.createRange();
      range.selectNodeContents(element);
      const box = element.matches('.button')
        ? element.getBoundingClientRect()
        : range.getBoundingClientRect();
      // On a phone the links sit below the picture.
      if (box.top >= origin.bottom) continue;
      left = Math.min(left, box.left - origin.left);
      top = Math.min(top, box.top - origin.top);
      right = Math.max(right, box.right - origin.left);
      bottom = Math.max(bottom, box.bottom - origin.top);
    }
    return {
      x: left - MARGIN,
      y: top - MARGIN,
      width: right - left + 2 * MARGIN,
      height: bottom - top + 2 * MARGIN,
    };
  };

  const canvas = document.createElement('canvas');
  const worker = new Worker(
    new URL('../hero-motion/worker.ts', import.meta.url),
    { type: 'module' },
  );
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
  let strikes = 0;
  let paused = false;
  let onScreen = true;
  let raf = 0;
  let last = 0;
  let late: number[] = [];

  let time = 0;
  let turned = 0;
  let clock = 0;
  let alive = 0;

  const scrolledTo = () => Math.min(1, Math.max(0, window.scrollY / stage.end));
  let progress = scrolledTo();
  const shown: Pose = { ...REST };
  /** Runs down from 1 to 0 after a change of version. */
  let switching = 0;
  /** Pulls toward the pointer's side, and pushes particles away from it. */
  let pointer:
    { x: number; y: number; moved: number; inside: boolean } | undefined;
  let felt: [number, number] | undefined;
  let lean: [number, number] = [0, 0];
  let push = 0;

  const ratio = () => Math.min(window.devicePixelRatio, RATIOS[quality]);
  const fit = () => field?.fit(stage, measureText(), ratio());
  const draw = () => {
    if (!field || !load) return;
    // The dimmed poster holds the disc's place while the load-in fills it, unless the disc has moved.
    const waiting = Math.max(0, 1 - time / load.length);
    frame.style.setProperty(
      '--poster-left',
      String(waiting * Math.max(0, 1 - 6 * progress)),
    );
    field.draw({
      time,
      turned,
      clock,
      alive,
      pose: shown,
      pointer: [...(felt ?? [0, 0]), push],
    });
  };

  /** Moves everything the visitor controls one frame closer; true once it's all where it belongs. */
  const follow = (now: number, seconds: number) => {
    const closer = (rest: number) => 1 - Math.exp(-seconds / rest);
    let settled = true;
    const ease = (from: number, to: number, share: number) => {
      if (Math.abs(to - from) < 2e-4) return to;
      settled = false;
      return from + (to - from) * share;
    };

    progress = ease(progress, scrolledTo(), closer(FOLLOW.scroll));

    const middle = [stage.width / 2, stage.height / 2];
    const pull: [number, number] = pointer?.inside
      ? [
          Math.min(1, Math.max(-1, (pointer.x - middle[0]) / middle[0])),
          Math.min(1, Math.max(-1, (middle[1] - pointer.y) / middle[1])),
        ]
      : [0, 0];
    lean = [
      ease(lean[0], pull[0], closer(FOLLOW.lean)),
      ease(lean[1], pull[1], closer(FOLLOW.lean)),
    ];

    const pushing = !!pointer && now - pointer.moved < POINTER_REST;
    push = ease(push, pushing ? 1 : 0, closer(pushing ? 0.15 : 0.7));
    if (pushing) settled = false;
    if (pointer) {
      const share = closer(0.09);
      felt =
        push && felt
          ? [
              felt[0] + (pointer.x - felt[0]) * share,
              felt[1] + (pointer.y - felt[1]) * share,
            ]
          : [pointer.x, pointer.y];
    }

    // A new version is eased into; after that the pose follows its version exactly.
    const asked = poseOf(version(), { progress, lean, clock, alive });
    switching = Math.max(0, switching - seconds / (FOLLOW.version * 4));
    if (switching) settled = false;
    const share = switching ? closer(FOLLOW.version * switching) : 1;
    for (const key of poseKeys) shown[key] += (asked[key] - shown[key]) * share;
    return settled;
  };
  const step = (now: number) => {
    raf = requestAnimationFrame(step);
    // A long gap is a hidden tab or a stall, not time the visitor watched. The first frame can
    // carry a time from just before it was asked for.
    const seconds = Math.min(0.25, Math.max(0, now - last) / 1000);
    last = now;
    if (!load) return;
    if (!paused) {
      time += seconds;
      const since = Math.min(1, Math.max(0, time - load.length) / EASE_IN);
      alive = since * since * (3 - 2 * since);
      turned += seconds * alive;
      clock += seconds * alive;
    }
    const settled = follow(now, seconds);
    draw();
    if (paused && settled) {
      cancelAnimationFrame(raf);
      raf = 0;
      return;
    }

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
        fit();
      }
    }
  };
  /** Draws while there's something to draw. Paused, that is until the scene has settled again. */
  const run = () => {
    const should = !!field && !!load && onScreen && !document.hidden;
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
    send({ type: 'load-in', id: request, name: 'timeline', stage });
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
    fit();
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
    turned = clock = alive = push = 0;
    draw();
    showCanvas();
    run();
  });

  // Browsers take the context away when the GPU resets or memory runs short. The poster stands in
  // until it comes back, if it does.
  canvas.addEventListener(
    'webglcontextlost',
    (event) => {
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
    fit();
    draw();
  });
  resizes.observe(frame);
  const sights = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    run();
  });
  sights.observe(frame);
  document.addEventListener('visibilitychange', run, { signal });
  // Reads only. While frames are being drawn each one looks for itself; this wakes a paused scene.
  document.addEventListener('scroll', run, { signal, passive: true });
  // The text changes size when its font arrives, and the hero may move with it.
  void document.fonts.ready.then(() => {
    if (signal.aborted) return;
    stage = measureStage();
    fit();
    draw();
  });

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
        inside: true,
      };
      run();
    },
    { signal, passive: true },
  );
  composition.addEventListener(
    'pointerleave',
    () => {
      if (pointer) pointer = { ...pointer, moved: -Infinity, inside: false };
      run();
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
    switchVersion() {
      switching = 1;
      run();
    },
    togglePause: () => pause(!paused),
  };
}

/** Runs the field whenever the visitor's motion setting allows it. */
export function heroDepth(options: DepthOptions) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let running = reduced.matches ? undefined : start(options);
  reduced.addEventListener('change', () => {
    running?.stop();
    running = reduced.matches ? undefined : start(options);
  });
  return {
    replay: () => running?.replay(),
    switchVersion: () => running?.switchVersion(),
    togglePause: () => running?.togglePause(),
  };
}
