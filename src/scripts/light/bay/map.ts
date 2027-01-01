/**
 * The finished map at the top of the project's own page. The five places light up as the light gets to their
 * rows, and after that only the water moves. Chessie stays on the home page.
 */
import type { Stage } from '../director';
import { build, type Script } from '../light';
import { litAt } from '../path';
import { does, type Frame, type Piece } from '../piece';
import type { Renderer } from '../render';
import type { Place } from '../rest';
import { createChart } from './chart';
import { createPlaces } from './places';

export function createMap(renderer: Renderer, stage: Stage): Piece {
  const chart = createChart(renderer, stage);
  const { made, laid } = chart;
  const plain = { ...made };
  const places = createPlaces(renderer, chart);
  const [title] = made.blocks;

  return Object.assign(made, {
    first: () => title.plan,
    measure() {
      plain.measure();
      places.fit();
    },
    *script(): Script {
      yield* build(title);
      yield* build(laid);
    },
    rest: (): Place => made.texts.at(-1)?.end ?? plain.rest(),
    /** Over the water it follows the pointer, and leaves a wake. */
    lead: chart.pointed,
    finish() {
      plain.finish();
      places.finish();
    },
    clear() {
      plain.clear();
      places.clear();
    },
    tick(dt: number, now: number) {
      plain.tick(dt, now);
      const { plan, clock } = laid;
      if (!plan || clock < 0) return;
      places.carryOn(dt, ({ x, y }) => clock > litAt(plan, x, y));
      places.tick(dt);
      does(made.element, `${places.passed()} passed`);
    },
    draw(frame: Frame) {
      plain.draw(frame);
      places.draw(made.color, made.shine);
    },
  });
}
