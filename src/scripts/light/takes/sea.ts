/** The Bay with water that has waves of its own. Shared by the takes on Chesapeake Community Connect. */
import { paintBay } from '../bay';
import { build, type Build, type Script } from '../light';
import { plan } from '../path';
import { block, extentOf, find, piece, show, wipe, type Frame } from '../piece';
import { pointer } from '../pointer';
import type { Print, Renderer } from '../render';
import type { Place } from '../rest';
import { createWater } from './water';

const SWELL = 1.5;
/** Out in the open, in the drawing's units. */
const OPEN = { x: 680, y: 1400 };

/** `take` names the button over the water that this take answers to. */
export function createSea(renderer: Renderer, take: string) {
  const words = block('bay', 'words', 0.45);
  const made = piece(renderer, 'bay', [words]);
  const text = { ...made };
  const chart = find<SVGSVGElement>('[data-bay]');
  const cover = find<HTMLButtonElement>(`[data-sea='${take}']`);
  const laid: Build = { clock: -1, done: false };
  const water = createWater();
  let print: Print | undefined;
  let moving = 0;
  let left = 0;
  let top = 0;
  let scale = 1;
  let box = { left: 0, right: 0, top: 0, bottom: 0 };

  const onPage = (x: number, y: number): Place => ({
    x: left + x * scale,
    y: top + y * scale,
  });
  /** Where the pointer is, if that's over the Bay or right beside it. */
  const pointed = (): Place | undefined => {
    const { x, y } = pointer;
    return pointer.on > 0.4 &&
      x > box.left - 90 &&
      x < box.right + 60 &&
      y > box.top - 20 &&
      y < box.bottom + 20
      ? { x, y }
      : undefined;
  };

  Object.assign(made, {
    first: () => laid.plan,
    extent: () => extentOf([words.plan, laid.plan]),
    measure() {
      text.measure();
      const drawn = paintBay(chart);
      if (!drawn) return;
      ({ left, top, scale } = drawn);
      const { painted, pitch } = drawn;
      const { width, height } = chart.viewBox.baseVal;
      const end = onPage(width, height);
      box = { left, top, right: end.x, bottom: end.y };
      laid.plan = plan(painted, 1.5);
      print = renderer.print(painted, laid.plan, pitch, null, print);
      water.fit(painted, onPage(OPEN.x, OPEN.y));
      const own = made.element.getBoundingClientRect();
      Object.assign(cover.style, {
        left: `${left - scrollX - own.left}px`,
        top: `${top - scrollY - own.top}px`,
        width: `${width * scale}px`,
        height: `${height * scale}px`,
      });
    },
    *script(): Script {
      yield* build(laid);
      yield* build(words);
    },
    finish() {
      text.finish();
      show(laid);
    },
    clear() {
      text.clear();
      wipe(laid);
      water.still();
      moving = 0;
    },
    tick(dt: number, now: number) {
      text.tick(dt, now);
      if (!laid.done) return;
      laid.clock += dt;
      moving += dt;
    },
    draw(frame: Frame) {
      text.draw(frame);
      if (!print || laid.clock < 0) return;
      const { still } = frame;
      const begun = still ? 1 : 1 - Math.exp(-moving / 1.4);
      renderer.drawPrint(print, {
        clock: laid.clock,
        color: made.color,
        shine: made.shine,
        gap: [0.9, 0.3, 0.8],
        whole: 0.8,
        halo: 0.5,
        again: { clock: laid.clock, rest: 0.44, tint: 0.35 },
        swell: laid.done ? [SWELL * begun, still ? 0 : moving, 0] : undefined,
        water: laid.done ? water.texture : undefined,
      });
    },
  });

  return {
    made,
    cover,
    laid,
    water,
    onPage,
    pointed,
    /** Page px to a unit of the drawing. */
    scale: () => scale,
  };
}
