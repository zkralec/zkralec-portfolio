/** Chesapeake Community Connect: the light builds the Bay's shoreline in rows, then the water moves. */
import { picture } from './ink';
import { build, type Build, type Script } from './light';
import { plan } from './path';
import { block, extentOf, find, piece, show, wipe, type Frame } from './piece';
import type { Print, Renderer } from './render';
import { view } from './view';

/** How far the rows rise and fall, in px. */
const SWELL = 1.5;

/** The Bay as the page has it now: its picture, how high its rows are, and where its drawing's units are. */
export function paintBay(chart: SVGSVGElement) {
  const { density } = view;
  // The browser fits the drawing into its box, so it's asked where that ended up.
  const place = chart.getScreenCTM();
  if (!place) return null;
  const { width, height } = chart.viewBox.baseVal;
  const scale = place.a;
  const left = place.e + scrollX;
  const top = place.f + scrollY;
  const [bay, ocean] = ['water', 'ocean'].map(
    (name) =>
      new Path2D(
        find<SVGPathElement>(`[data-${name}]`).getAttribute('d') ?? '',
      ),
  );
  const { cx, cy, r } = find<SVGRadialGradientElement>('[data-bay-ocean]');
  const [x, y, reach] = [cx, cy, r].map(({ baseVal }) => baseVal.value);
  const box = {
    left,
    top,
    right: left + width * scale,
    bottom: top + height * scale,
  };
  const painted = picture(box, density, (on) => {
    on.translate(left, top);
    on.scale(scale, scale);
    // Out at sea there's no shore for the rows to end at.
    const fade = on.createRadialGradient(x, y, 0, x, y, reach);
    for (const [at, alpha] of [
      [0.36, 1],
      [0.6, 0.55],
      [0.8, 0.2],
      [1, 0],
    ])
      fade.addColorStop(at, `rgb(255 0 0 / ${alpha})`);
    on.fillStyle = fade;
    // Twice, a little apart, so there's no seam where the two meet.
    on.fill(ocean);
    on.translate(-8, 0);
    on.fill(ocean);
    on.translate(8, 0);
    on.fillStyle = '#f00';
    on.fill(bay, 'evenodd');
    on.strokeStyle = '#0f0';
    on.lineWidth = 1.7 / scale;
    on.lineJoin = 'round';
    on.stroke(bay);
  });
  if (!painted) return null;
  const pitch =
    Math.round(Math.max(3, (height * scale) / 175) * density) / density;
  return { painted, pitch, left, top, scale };
}

export function createBay(renderer: Renderer) {
  const words = block('bay', 'words', 0.45);
  const made = piece(renderer, 'bay', [words]);
  const text = { ...made };
  const chart = find<SVGSVGElement>('[data-bay]');
  const water: Build = { clock: -1, done: false };
  let print: Print | undefined;
  /** Seconds since the last row was laid. */
  let moving = 0;

  return Object.assign(made, {
    first: () => water.plan,
    extent: () => extentOf([words.plan, water.plan]),
    measure() {
      text.measure();
      const drawn = paintBay(chart);
      if (!drawn) return;
      const { painted, pitch } = drawn;
      water.plan = plan(painted, 1.5);
      print = renderer.print(painted, water.plan, pitch, null, print);
    },
    *script(): Script {
      yield* build(water);
      yield* build(words);
    },
    finish() {
      text.finish();
      show(water);
    },
    clear() {
      text.clear();
      wipe(water);
      moving = 0;
    },
    tick(dt: number, now: number) {
      text.tick(dt, now);
      if (!water.done) return;
      water.clock += dt;
      moving += dt;
    },
    draw(frame: Frame) {
      text.draw(frame);
      if (!print || water.clock < 0) return;
      const { pointer, still } = frame;
      const begun = still ? 1 : 1 - Math.exp(-moving / 1.4);
      renderer.drawPrint(print, {
        clock: water.clock,
        color: made.color,
        shine: made.shine,
        gap: [0.9, 0.3, 0.8],
        whole: 0.8,
        halo: 0.5,
        again: { clock: water.clock, rest: 0.44, tint: 0.35 },
        pluck: [pointer.x, pointer.y, 0, 1],
        swell: water.done
          ? [
              SWELL * begun,
              still ? 0 : moving,
              pointer.on * Math.min(1, pointer.push) * 1.3,
            ]
          : undefined,
      });
    },
  });
}
