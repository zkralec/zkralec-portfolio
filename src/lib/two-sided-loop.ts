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
  /**
   * How far the reader has sent it by pressing. Before the third step there is nothing to approve yet, so
   * a press takes the task there; the next one is the yes, and takes it to the end.
   */
  sent?: 'to-wait' | 'to-end';
  /** The share of the hold where that was: scrolling back from there runs it backwards. */
  since: number;
  /** Where the driver is while it runs without the reader, or undefined when scrolling has it. */
  ran?: number;
}

export const startLoop = (): Loop => ({ since: 0 });
export const isApproved = ({ sent }: Loop) => sent === 'to-end';

export function press(loop: Loop, held: number, halfTurns: number): Loop {
  // Taken back it waits for a yes again, also where scrolling alone would not have brought it yet.
  if (isApproved(loop))
    return held < TO_WAITING
      ? { sent: 'to-wait', since: held, ran: halfTurns }
      : { since: 0, ran: halfTurns };
  const waits = halfTurns > WAITING - 1e-3;
  // It is on its way to the third step already.
  if (loop.sent && !waits) return loop;
  return { sent: waits ? 'to-end' : 'to-wait', since: held, ran: halfTurns };
}

/** Half turns a second when it runs without the reader: a step takes a little over a second. */
const PACE = 0.86;

/** One moment of the machine: where the driver goes next, and the state it is in after that. */
export function runLoop(
  loop: Loop,
  held: number,
  seconds: number,
): { loop: Loop; halfTurns: number } {
  const back = heldBack(held);
  // Back at its start, after having been away from there, it takes the reader's word back.
  if (loop.sent && held <= 0 && loop.since > 0)
    return { loop: startLoop(), halfTurns: back };
  const since =
    held > 0.04 ? Math.max(loop.since, Math.min(held, TO_WAITING)) : loop.since;
  const share = since > 0 ? Math.min(1, held / since) : 1;
  const approved = isApproved(loop);
  const goal = approved
    ? LAST * share
    : Math.max(back, loop.sent ? WAITING * share : 0);
  const { ran = goal } = loop;
  const move = PACE * seconds;
  // Forward, or back from a yes that was taken back.
  const forward = approved || (loop.sent && ran < WAITING + 1e-3);
  const halfTurns = forward
    ? Math.min(goal, ran + move)
    : Math.max(goal, ran - move);
  // Scrolling has got as far as the press, so it takes over again.
  const caughtUp = !approved && back >= WAITING;
  return {
    loop: {
      sent: caughtUp ? undefined : loop.sent,
      since: !loop.sent || caughtUp ? 0 : since,
      ran: halfTurns === goal ? undefined : halfTurns,
    },
    halfTurns,
  };
}

/** While it waits the catch knocks twice, so the reader sees what to press: how far, after so long. */
const KNOCKS = [0.7, 1.45];
const KNOCK = { lasts: 0.3, far: 14 };
export const KNOCKED = KNOCKS.at(-1)! + KNOCK.lasts;
export const knock = (seconds: number) =>
  KNOCKS.some((at) => seconds > at && seconds < at + KNOCK.lasts)
    ? KNOCK.far
    : 0;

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
