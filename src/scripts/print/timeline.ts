/**
 * What the printer is doing at each point of the page's scroll, as plain numbers. Nothing here keeps
 * state or reads a clock: the same scroll position always gives the same moment, so scrolling back runs
 * the print backwards.
 *
 * The real print has 1,987 layers. The page shows `CYCLES` dips of the plate, each standing for the same
 * share of them, and counts the real layer number while each one cures.
 */

/** Dips of the build plate over the whole print. */
export const CYCLES = 40;
/** Millimetres the plate lifts between dips, peeling the print off the vat's floor. */
export const PEEL = 14;
/** Height of the plate's face when it is parked clear of the vat. */
export const PARK = 136;

/** Where each part of the story ends, as a share of the scroll. */
export const ACTS = {
  approach: 0.07,
  print: 0.68,
  rise: 0.76,
  breakaway: 0.83,
  turn: 0.93,
  cure: 0.985,
} as const;

export interface Moment {
  /** Height of the build plate's face over the vat's floor, millimetres. */
  plate: number;
  /** Millimetres of the print that exist, from the plate. */
  grown: number;
  /** Brightness of the light under the vat, 0 to 1. */
  flash: number;
  /** Which dip this is, and how far through the print as a whole (0 to 1). */
  cycle: number;
  progress: number;
  /** 0 to 1 each: supports fallen, lily turned upright, resin cured. */
  breakaway: number;
  turn: number;
  cure: number;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const ease = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
const span = (p: number, from: number, to: number) =>
  clamp((p - from) / (to - from));

/**
 * @param p      scroll, 0 at the top of the page and 1 at the bottom
 * @param height millimetres of the finished print
 * @param calm   0 shows every dip; 1 shows only the steady rise, for when the page moves so fast that
 *               the dips would flicker
 */
export function moment(p: number, height: number, calm = 0): Moment {
  const step = height / CYCLES;
  const x = span(p, ACTS.approach, ACTS.print) * CYCLES;
  const cycle = Math.min(CYCLES - 1, Math.floor(x));
  const phase = x - cycle;
  const before = cycle * step;

  let plate: number;
  let grown = 0;
  let flash = 0;
  if (p <= ACTS.approach) {
    plate = PARK + (PEEL - PARK) * ease(p / ACTS.approach);
  } else if (p < ACTS.print) {
    // Down onto the next layer, hold while it cures, peel away.
    const dip = ease(phase / 0.3);
    const peel = ease((phase - 0.62) / 0.38);
    const cured = ease((phase - 0.34) / 0.24);
    plate = before + step + (PEEL - step) * (1 - dip) + PEEL * peel;
    grown = before + step * cured;
    flash = Math.sin(Math.PI * span(phase, 0.31, 0.61)) ** 2;
    if (calm > 0) {
      const steady = (x / CYCLES) * height;
      plate += (steady + step + PEEL * 0.3 - plate) * calm;
      grown += (steady - grown) * calm;
      flash += (0.3 - flash) * calm;
    }
  } else {
    plate =
      height + PEEL + (PARK - height - PEEL) * ease(span(p, ACTS.print, ACTS.rise)); // prettier-ignore
    grown = height;
  }

  return {
    plate,
    grown,
    flash,
    cycle,
    progress: grown / height,
    breakaway: span(p, ACTS.rise, ACTS.breakaway),
    turn: ease(span(p, ACTS.breakaway, ACTS.turn)),
    cure: ease(span(p, ACTS.turn, ACTS.cure)),
  };
}

/**
 * Places to stand when the reader steps through the print instead of scrolling: the empty machine, the
 * print at eight heights with the light on, the plate risen, the supports gone, and the finished lily.
 */
export const STOPS: number[] = [
  0,
  ...Array.from({ length: 8 }, (_, k) => {
    const cycle = Math.round(((k + 0.5) / 8) * CYCLES);
    return (
      ACTS.approach + ((cycle + 0.46) / CYCLES) * (ACTS.print - ACTS.approach)
    );
  }),
  ACTS.rise,
  ACTS.breakaway,
  1,
];
