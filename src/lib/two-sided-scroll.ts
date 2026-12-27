/**
 * How the page's own scrolling moves the wall of slabs at /lab/two-sided. The browser scrolls; this only
 * reads where it is. The CSS holds a slab still with position: sticky for a while (its hold), and
 * between two holds the whole wall moves with the page.
 */

export interface Stops {
  /** How far the first slab scrolls before it is held: 0 unless it is taller than the screen. */
  lead: number;
  /** From one slab to the next. */
  step: number;
  /** How long each slab is held. */
  holds: number[];
}

export interface Place {
  /** How far the wall has moved up: slab i is held at i × step. */
  travel: number;
  /** For each slab, how much of its hold has gone by, 0 to 1. */
  held: number[];
  /** For each slab, how much of its way from below has gone by, 0 to 1. */
  arrived: number[];
}

/** Where each hold starts, in px of scrolling. */
export function startsOf({ lead, step, holds }: Stops): number[] {
  let start = lead;
  return holds.map((hold) => {
    const from = start;
    start += hold + step;
    return from;
  });
}

const share = (from: number, length: number, y: number) =>
  length <= 0
    ? Number(y >= from)
    : Math.min(1, Math.max(0, (y - from) / length));

export function placeAt(stops: Stops, y: number): Place {
  const { lead, step, holds } = stops;
  const starts = startsOf(stops);
  let waited = lead;
  holds.forEach((hold, index) => {
    waited += Math.min(hold, Math.max(0, y - starts[index]));
  });
  return {
    travel: y - waited,
    held: holds.map((hold, index) => share(starts[index], hold, y)),
    arrived: starts.map((start) => share(start - step, step, y)),
  };
}

/**
 * Where to scroll to so that something on a slab can be seen. `top` and `bottom` are where it is on the
 * screen while its slab is held. That is the place to go to, but a slab can be taller than the screen, and
 * then what is over the screen comes before the hold and what is under it after.
 */
export function scrollFor(
  stops: Stops,
  index: number,
  y: number,
  { top, bottom, screen }: { top: number; bottom: number; screen: number },
): number {
  const from = startsOf(stops)[index];
  const to = from + stops.holds[index];
  if (top < 0) return from + top - MARGIN;
  if (bottom > screen) return to + bottom - screen + MARGIN;
  return Math.min(to, Math.max(from, y));
}
const MARGIN = 24;
