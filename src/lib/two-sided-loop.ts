import { clamp } from './two-sided-lens.ts';

/**
 * The machine behind the hero at /lab/two-sided: a task goes through six steps, as in personal-dot. A
 * Geneva drive moves a wheel with six stops: half a turn of the driver, which has two pegs, moves the
 * wheel on by one and then holds it still. At the third step a catch falls into the wheel's one deep
 * notch, and nothing moves it on until a person pulls the catch out.
 */

export const STEPS = 6;
export const WAITING = 2;
const STEP = (2 * Math.PI) / STEPS;
const LAST = STEPS - 1;

/** Out of half a turn, how much the driver turns before a peg meets the wheel. */
const FREE = 1 / 6;
/** How much the peg can press on a wheel that is held, in half turns: a degree and a half. */
const STRAIN = 0.0085;
/** The share of the hold it takes to get to the third step. */
export const TO_WAITING = 0.72;

/** How many steps the wheel has moved after so many half turns of the driver. */
export function stepsAt(halfTurns: number): number {
  const whole = Math.floor(halfTurns);
  const peg = Math.PI * (halfTurns - whole - 0.5);
  if (Math.abs(peg) >= Math.PI / 3) return whole + (peg > 0 ? 1 : 0);
  const reach = Math.sin(STEP / 2);
  const turned = Math.atan2(reach * Math.sin(peg), 1 - reach * Math.cos(peg));
  return whole + 0.5 + turned / STEP;
}

/** Where scrolling has the driver while the catch is in place. `held` is the share of the hold. */
export function heldBack(held: number): number {
  const slack = clamp((held - TO_WAITING) / (1 - TO_WAITING));
  return (
    WAITING * Math.min(1, held / TO_WAITING) +
    (FREE + STRAIN) * (1 - (1 - slack) ** 2)
  );
}

export interface Loop {
  approved: boolean;
  /** The share of the hold where it was approved: scrolling back from there runs it backwards. */
  since: number;
  /** How far the driver has run without the reader, or undefined when it is where scrolling puts it. */
  ran?: number;
}

export const startLoop = (): Loop => ({ approved: false, since: 1 });

export function approve(loop: Loop, held: number, halfTurns: number): Loop {
  return {
    approved: !loop.approved,
    since: loop.approved ? loop.since : Math.max(held, 0.05),
    ran: halfTurns,
  };
}

/** Half turns a second when it runs without the reader: a step takes a little over a second. */
const PACE = 0.86;

/** One moment of the machine: where the driver goes next, and the state it is in after that. */
export function runLoop(
  loop: Loop,
  held: number,
  seconds: number,
): { loop: Loop; halfTurns: number } {
  if (held <= 0 && loop.approved)
    return { loop: startLoop(), halfTurns: heldBack(0) };
  const move = PACE * seconds;
  if (loop.approved) {
    const ran = (loop.ran ?? LAST) + move;
    const scrolled = LAST * Math.min(1, held / loop.since);
    return {
      loop: { ...loop, ran: ran < LAST ? ran : undefined },
      halfTurns: Math.min(ran, scrolled),
    };
  }
  const back = heldBack(held);
  if (loop.ran === undefined) return { loop, halfTurns: back };
  const ran = loop.ran - move;
  return ran > back
    ? { loop: { ...loop, ran }, halfTurns: ran }
    : { loop: { ...loop, ran: undefined }, halfTurns: back };
}

/** The wheel's rim, the nose of the catch and the notches it falls into, in design units. */
export const stop = {
  radius: 86,
  deep: { depth: 28, half: 12 },
  shallow: { depth: 7, half: 6 },
};

/** How far the catch is out of the deep notch, in design units, with the wheel so many steps on. */
export function catchOut(steps: number): number {
  const nearest = Math.round(steps);
  const { depth, half } = nearest === WAITING ? stop.deep : stop.shallow;
  // The nose is almost as wide as a notch, so it only goes in when the notch is right under it.
  const off = (Math.abs(steps - nearest) * STEP * stop.radius) / (half * 0.72);
  return stop.deep.depth - depth * Math.max(0, 1 - off ** 4);
}

/** The step to name while the wheel is between two. */
export const stepShown = (steps: number) =>
  clamp(Math.round(steps), 0, STEPS - 1);
