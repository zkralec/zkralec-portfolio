import { tall, wide, type Design } from '../../lib/two-sided-lens';
import type { Stops } from '../../lib/two-sided-scroll';

/** How far past the screen the canvas goes, above and below, in px: scrolling can be ahead of it. */
export const SPARE = 96;

export interface Layout extends Stops {
  design: Design;
  /** px per design unit. */
  unit: number;
  /** How much wall there is above the first slab, in px. */
  above: number;
  /** The middle of the place where slabs are held, in px from the page's left and the screen's top. */
  x: number;
  y: number;
  /** What the canvas covers, in px. */
  width: number;
  height: number;
  slab: DOMRect;
}

/** Reads where the CSS puts things. The page is laid out without this script, so it only looks. */
export function measure(main: HTMLElement, canvas: HTMLElement): Layout {
  const stages = [...main.querySelectorAll<HTMLElement>('.pages .stage')];
  const slab = stages[0].getBoundingClientRect();
  const held = parseFloat(getComputedStyle(stages[0]).top);
  const peek = parseFloat(getComputedStyle(stages[0].parentElement!).top);
  const above = parseFloat(
    getComputedStyle(stages[0].closest('.layer')!).paddingTop,
  );
  const isWide = slab.width > slab.height;
  const unit = slab.width / (isWide ? wide : tall(1)).width;
  return {
    design: isWide ? wide : tall(Math.round(slab.height / unit)),
    unit,
    above,
    x: slab.left + slab.width / 2,
    y: held + slab.height / 2,
    width: main.clientWidth,
    height: canvas.offsetHeight,
    slab,
    lead: above - held,
    step: peek - held,
    holds: stages.map(
      ({ parentElement }) =>
        parentElement!.getBoundingClientRect().height - slab.height,
    ),
  };
}
