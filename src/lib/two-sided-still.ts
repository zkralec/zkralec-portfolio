import {
  eyeAt,
  lampAt,
  sheetMatrix,
  slabAt,
  SOFT,
  tabOf,
  type Design,
  type Side,
} from './two-sided-lens.ts';
import { TO_WAITING, heldBack, WAITING } from './two-sided-loop.ts';

/**
 * What /lab/two-sided shows where nothing moves: without JavaScript or WebGL, on a device that is too slow,
 * and for people who ask for less motion. Each machine stands still at the moment that explains it best.
 * scripts/two-sided/stills.ts takes the pictures of it; the words on the parts are HTML here as well.
 */
export const still = {
  /** The task waits at step 3, with the catch in its notch. */
  loop: { halfTurns: heldBack(TO_WAITING), steps: WAITING, out: 0 },
  /** The first ticket: on the back its rule's pin takes it along, on the front its team's light is on. */
  sorted: { front: 0.96, back: 0.72 },
  ticket: 0,
  answer: 'one',
  /** The letter: in its window on the front, on its way into the box on the back. */
  posted: { front: 0, back: 0.62 },
  /** Which of the two pieces of code it is at by then. */
  code: 1,
};

export interface Place {
  x: number;
  y: number;
  scale: number;
}

/**
 * Where a point of a side is on the page when that side is flat to the reader, in design units from the
 * slab's top left corner, and how much smaller things look there. `height` is over the side's surface.
 */
export function placeOn(
  design: Design,
  side: Side,
  { x, y, height }: { x: number; y: number; height: number },
): Place {
  const turned = side === 'back' ? 1 : 0;
  const matrix = sheetMatrix(
    design,
    slabAt(design, 0, { turned }),
    eyeAt(design, turned),
    1,
    0,
    { side, left: 0, top: 0, height, moved: { x, y } },
  );
  return {
    x: matrix[12] / matrix[15],
    y: matrix[13] / matrix[15],
    scale: matrix[0] / matrix[15],
  };
}

/** The middle of the tab, from the slab's bottom left corner. */
export function tabOn(design: Design, side: Side): Place {
  const { left, width, height, thickness } = tabOf(design);
  const middle = left + width / 2;
  const place = placeOn(design, side, {
    x: design.width / 2 + (side === 'back' ? -middle : middle),
    y: design.height + height / 2,
    height: (thickness - design.thickness) / 2,
  });
  return { ...place, y: place.y - design.height };
}

/** How far past the slab's own edges something is seen: to the right and down, in design units. */
export interface Edges {
  l: number;
  t: number;
  r: number;
  b: number;
}

/**
 * The slab as CSS can draw it, on the wall and flat to the reader: the edges of the side that is read and of
 * the one behind it, both of its tab's, and its shadow. From the same eye and the same lamp as the scene.
 */
export function drawnSlab(design: Design, side: Side) {
  const { eye, thickness, gap, reading } = design;
  const [w, h] = [design.width / 2, design.height / 2];
  const from = side === 'back' ? reading : 0;
  /** Where a rectangle, `depth` behind the screen, has its edges for the eye. */
  const seen = (
    [left, top, right, bottom]: [number, number, number, number],
    depth: number,
  ): Edges => {
    const share = depth / (eye.distance + depth);
    const x = (at: number) => at + (eye.x - at) * share;
    const y = (at: number) => at + (eye.y - at) * share;
    return {
      l: x(left) + w,
      t: h - y(top),
      r: x(right) - w,
      b: -h - y(bottom),
    };
  };
  const board: [number, number, number, number] = [-w, h, w, -h];

  const tab = tabOf(design);
  const middle = (side === 'back' ? -1 : 1) * (tab.left + tab.width / 2);
  const pull: [number, number, number, number] = [
    middle - tab.width / 2,
    -h,
    middle + tab.width / 2,
    -h - tab.height,
  ];
  const inside = from + (thickness - tab.thickness) / 2;

  // The lamp throws the outline of the solid on the wall: each edge comes from the face that reaches farthest.
  const wall = from + thickness + gap;
  const thrown = (at: number, lamp: number, depth: number) =>
    at + ((at - lamp) * (wall - depth)) / (lampAt.z + depth);
  const far = from + thickness;
  const cast = seen(
    [
      Math.min(...[from, far].map((z) => thrown(-w, lampAt.x, z))),
      Math.max(...[from, far].map((z) => thrown(h, lampAt.y, z))),
      Math.max(...[from, far].map((z) => thrown(w, lampAt.x, z))),
      Math.min(...[from, far].map((z) => thrown(-h, lampAt.y, z))),
    ],
    wall,
  );
  return {
    near: seen(board, from),
    far: seen(board, far),
    tab: seen(pull, inside),
    under: seen(pull, inside + tab.thickness),
    cast,
    /** Of the shadow's edge, for a blur. */
    soft: 0.6 * SOFT * (thickness + gap),
  };
}
