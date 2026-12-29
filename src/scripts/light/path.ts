/** The light's crossings: where it is at any moment, and so when each spot on the page was lit. */
import type { Box } from './rest';

/** One crossing, at height `y`. Places are page px, times are seconds since the piece started. */
export interface Pass {
  at: number;
  lasts: number;
  from: number;
  to: number;
  y: number;
}

export interface Plan {
  passes: Pass[];
  /** The lowest edge of the drawing (page px) and how much of its height one crossing covers. */
  foot: number;
  reach: number;
  seconds: number;
}

/** The share of a crossing the light spends picking up speed, and again slowing into the turn. */
export const RAMP = 0.34;
const TOP = 1 / (1 - RAMP);

/** How far across it is after this share of the crossing's time. */
export function ease(u: number) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < RAMP) return (TOP * u * u) / (2 * RAMP);
  if (u > 1 - RAMP) return 1 - (TOP * (1 - u) * (1 - u)) / (2 * RAMP);
  return TOP * (u - RAMP / 2);
}

/** The other way round: when it gets this far across. The shaders have the same function. */
export function unease(x: number) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const edge = (TOP * RAMP) / 2;
  if (x < edge) return Math.sqrt((2 * RAMP * x) / TOP);
  if (x > 1 - edge) return 1 - Math.sqrt((2 * RAMP * (1 - x)) / TOP);
  return x / TOP + RAMP / 2;
}

/** Wide crossings take longer, but not in proportion: the light has weight, so the turns cost time. */
const crossing = (width: number) => 0.03 + width / 17000;

export interface Shape {
  top: number;
  bottom: number;
  /** The left and right end of what is drawn between two heights, or null where there's nothing. */
  ink: (top: number, bottom: number) => [number, number] | null;
}

export type Side = 'left' | 'right';
export interface Ends {
  /** The side the first crossing starts from, left unless it's given, and exactly where. */
  from?: Side;
  start?: number;
  /** The side the last one ends on, right unless it's given, and how far right it goes at least. */
  to?: Side;
  end?: number;
}

/**
 * Crossings that build a shape from the bottom up in about `seconds`, each only as wide as what it
 * draws.
 */
export function plan(
  { top, bottom, ink }: Shape,
  seconds: number,
  { from: first = 'left', to: final = 'right', start, end }: Ends = {},
): Plan {
  const height = bottom - top;
  const build = (count: number) => {
    const reach = height / count;
    const spans: [number, number][] = [];
    for (let i = 0; i < count; i++) {
      const foot = bottom - i * reach;
      spans.push(
        ink(foot - reach, foot) ?? spans[i - 1] ?? [Infinity, -Infinity],
      );
    }
    for (let i = count - 2; i >= 0; i--)
      if (spans[i][0] > spans[i][1]) spans[i] = spans[i + 1];
    const passes: Pass[] = [];
    let at = 0;
    for (let i = 0; i < count; i++) {
      const goesRight = (i % 2 === 0) === (first === 'left');
      const [left, right] = spans[i];
      const [nextLeft, nextRight] = spans[Math.min(count - 1, i + 1)];
      const room = Math.min(26, Math.max(7, (right - left) * 0.03));
      const from =
        passes[i - 1]?.to ?? start ?? (goesRight ? left - room : right + room);
      let to = goesRight
        ? Math.max(right, nextRight) + room
        : Math.min(left, nextLeft) - room;
      if (i === count - 1 && goesRight && end !== undefined)
        to = Math.max(to, end);
      const lasts = crossing(Math.abs(to - from));
      passes.push({ at, lasts, from, to, y: bottom - (i + 0.5) * reach });
      at += lasts;
    }
    return { passes, foot: bottom, reach, seconds: at };
  };
  // From one side to the other takes an odd number of crossings, and there and back an even one.
  const least = first === final ? 2 : 1;
  let best = build(least);
  for (let count = least + 2; count <= 63; count += 2) {
    const next = build(count);
    if (Math.abs(next.seconds - seconds) > Math.abs(best.seconds - seconds))
      break;
    best = next;
  }
  return best;
}

export interface Crossing {
  pass: Pass;
  box: Box;
}

/** The light's way over lines that are there already: a crossing each, back and forth, ending right. */
export function passOver(
  boxes: Box[],
  look: { lasts: (width: number) => number; y: (box: Box) => number },
): { plan: Plan; lines: Crossing[] } {
  let at = 0;
  let from = 0;
  const lines = boxes.map((box, i) => {
    const goesRight = (boxes.length - i) % 2 === 1;
    const next = boxes[i + 1] ?? box;
    if (i === 0) from = goesRight ? box.left - 8 : box.right + 8;
    const to = goesRight
      ? Math.max(box.right, next.right) + 10
      : Math.min(box.left, next.left) - 10;
    const lasts = look.lasts(Math.abs(to - from));
    const pass = { at, lasts, from, to, y: look.y(box) };
    at += lasts;
    from = to;
    return { pass, box };
  });
  const passes = lines.map(({ pass }) => pass);
  return { lines, plan: { passes, foot: 0, reach: 1, seconds: at } };
}

/** Where the light is, this long into a plan. It rounds the turns on its way up to the next row. */
export function along({ passes }: Plan, time: number, out: [number, number]) {
  let i = 0;
  while (i < passes.length - 1 && time >= passes[i + 1].at) i++;
  const pass = passes[i];
  const u = Math.min(1, Math.max(0, (time - pass.at) / pass.lasts));
  out[0] = pass.from + (pass.to - pass.from) * ease(u);
  out[1] = pass.y;
  const turn = 0.24;
  const next = passes[i + 1];
  const before = passes[i - 1];
  if (next && u > 1 - turn)
    out[1] += (next.y - pass.y) * 0.5 * ((u - 1 + turn) / turn) ** 2;
  else if (before && u < turn)
    out[1] += (before.y - pass.y) * 0.5 * (1 - u / turn) ** 2;
}

/** When a plan's light passes a spot. */
export function litAt({ passes, foot, reach }: Plan, x: number, y: number) {
  const i = Math.floor((foot - y) / reach);
  const pass = passes[Math.min(passes.length - 1, Math.max(0, i))];
  return pass.at + pass.lasts * unease((x - pass.from) / (pass.to - pass.from));
}
