/** Artata: the light lays down its lily row by row, then the lily lifts off the page and sways in depth. */
import lilyFile from '../../assets/light/artata-lily.bin?url';
import { unpackLily, type Lily } from '../../lib/lily';
import { build, light, type Build } from './light';
import { motion } from './motion';
import { litAt, plan } from './path';
import { block, extentOf, find, piece, show, wipe, type Frame } from './piece';
import type { Renderer } from './render';
import { view } from './view';

/** How far the lily turns each way, in radians: 35 degrees, so it's never seen from its edge. */
const SWAY = (35 * Math.PI) / 180;
/** How long it takes to lift off the page. */
const LIFTS = 1.7;
/** Its angle this many seconds after it lifted. It leaves slowly and is fastest facing forward. */
const sway = (seconds: number) =>
  SWAY *
  Math.sin((0.27 / SWAY) * (seconds - 1.2 * (1 - Math.exp(-seconds / 1.2))));

export function createArtata(renderer: Renderer) {
  const words = block('artata', 'words', 0.5);
  const made = piece(renderer, 'artata', [words]);
  const text = { ...made };
  const stage = find('[data-lily]');
  const lily: Build & {
    x: number;
    y: number;
    radius: number;
    dot: number;
    /** Seconds since it left the page, or -1 while it lies on it. */
    lifted: number;
  } = { clock: -1, done: false, x: 0, y: 0, radius: 1, dot: 2, lifted: -1 };
  let source: Lily | undefined;
  /** Its file is still on the way. */
  let late = true;

  function measureLily() {
    if (!source) return;
    const { density } = view;
    const box = stage.getBoundingClientRect();
    const reach = Math.min(box.width * 0.46, box.height * 0.42);
    const pitch = Math.round(Math.max(2.5, reach / 84) * density) / density;
    lily.radius = reach;
    lily.dot = pitch * 0.62;
    lily.x = box.left + scrollX + box.width / 2;
    lily.y =
      Math.round(
        (box.top + scrollY + box.height / 2 + reach * 0.034) * density,
      ) / density;
    // Every particle moves to the middle of its row, so the flower is made of rows from any side.
    const step = pitch / reach;
    const count = source.positions.length / 3;
    const positions = new Float32Array(source.positions);
    let low = Infinity;
    let high = -Infinity;
    for (let i = 0; i < count; i++) {
      const y = (Math.floor(positions[i * 3 + 1] / step) + 0.5) * step;
      positions[i * 3 + 1] = y;
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    const rows = Math.round((high - low) / step) + 1;
    const lefts = new Float32Array(rows).fill(Infinity);
    const rights = new Float32Array(rows).fill(-Infinity);
    for (let i = 0; i < count; i++) {
      const row = Math.round((positions[i * 3 + 1] - low) / step);
      const x = lily.x + positions[i * 3] * reach;
      lefts[row] = Math.min(lefts[row], x);
      rights[row] = Math.max(rights[row], x);
    }
    const bottom = lily.y - (low - step / 2) * reach;
    const path = plan(
      {
        top: bottom - rows * pitch,
        bottom,
        ink(top, foot) {
          let left = Infinity;
          let right = -Infinity;
          const from = Math.max(0, Math.floor((bottom - foot) / pitch + 0.01));
          const to = Math.min(rows, Math.ceil((bottom - top) / pitch - 0.01));
          for (let row = from; row < to; row++) {
            left = Math.min(left, lefts[row]);
            right = Math.max(right, rights[row]);
          }
          return right < left ? null : [left, right];
        },
      },
      1.95,
    );
    lily.plan = path;
    const lit = new Float32Array(count);
    for (let i = 0; i < count; i++)
      lit[i] = litAt(
        path,
        lily.x + positions[i * 3] * reach,
        lily.y - positions[i * 3 + 1] * reach,
      );
    renderer.lily({ positions, colors: source.colors }, lit);
  }

  void fetch(lilyFile)
    .then(async ({ body }) => {
      if (!body) return;
      const plain = body.pipeThrough(new DecompressionStream('gzip'));
      source = unpackLily(
        new Uint8Array(await new Response(plain).arrayBuffer()),
      );
    })
    // Without its file the piece is its words.
    .catch(console.error)
    .then(() => {
      late = false;
      if (view.width > 1) measureLily();
    });

  function drawLily({ still, dt, pointer }: Frame) {
    if (lily.clock < 0) return;
    const s = lily.lifted;
    const lift = s < 0 ? 0 : still ? 1 : Math.min(1, s / LIFTS);
    renderer.drawLily({
      clock: lily.clock,
      color: made.color,
      lift,
      spin: still ? -0.5 : s < 0 ? 0 : sway(s),
      tilt: 0.3,
      place: [lily.x, lily.y, lily.radius],
      // What it leaves flat on the page is gone by the time it's up.
      imprint: s < 0 ? 0 : (1 - lift) ** 2,
      shine: made.shine,
      size: lily.dot,
      pointer: [
        pointer.x,
        pointer.y,
        pointer.on * pointer.push,
        Math.min(66, lily.radius * 0.19),
      ],
      sweep: [pointer.vx, pointer.vy],
      step: s < 0 || still ? 0 : Math.min(dt, 1 / 30),
    });
  }

  return Object.assign(made, {
    first: () => lily.plan,
    extent: () => extentOf([lily.plan, words.plan]),
    ready: () => !late,
    measure() {
      text.measure();
      measureLily();
    },
    *script() {
      yield* build(lily);
      if (lily.plan) lily.lifted = 0;
      light.vx = 1500;
      yield* build(words);
    },
    finish() {
      text.finish();
      show(lily);
      lily.lifted = Math.max(lily.lifted, 3);
    },
    clear() {
      text.clear();
      wipe(lily);
      lily.lifted = -1;
    },
    tick(dt: number, now: number) {
      text.tick(dt, now);
      if (lily.done) lily.clock += dt;
      if (lily.lifted >= 0 && (lily.lifted < LIFTS || !motion.paused))
        lily.lifted += dt;
    },
    draw(frame: Frame) {
      drawLily(frame);
      text.draw(frame);
    },
  });
}
