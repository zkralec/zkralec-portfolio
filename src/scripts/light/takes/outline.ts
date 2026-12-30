/** Outlines, and the rows that fill them: every creature on the page is drawn this way. */
import type { Renderer } from '../render';
import type { Place } from '../rest';

export type Outline = Place[];
/** Stretches of a row, from left to right. */
export type Spans = [from: number, to: number][];

/** Where a row at this height is inside an outline. */
export function across(outline: Outline, y: number): Spans {
  const cuts: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    if (a.y <= y === b.y <= y) continue;
    cuts.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
  }
  cuts.sort((a, b) => a - b);
  const spans: Spans = [];
  for (let i = 1; i < cuts.length; i += 2) spans.push([cuts[i - 1], cuts[i]]);
  return spans;
}

/** What's left of some stretches once others are taken out of them. */
export function without(spans: Spans, holes: Spans): Spans {
  return holes.reduce<Spans>(
    (left, [from, to]) =>
      left.flatMap(([a, b]): Spans => {
        if (to <= a || from >= b) return [[a, b]];
        const parts: Spans = [];
        if (from > a) parts.push([a, from]);
        if (to < b) parts.push([to, b]);
        return parts;
      }),
    spans,
  );
}

/** How high and how low an outline goes. */
export function heights(outline: Outline): [top: number, bottom: number] {
  let top = Infinity;
  let bottom = -Infinity;
  for (const { y } of outline) {
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  return [top, bottom];
}

/** A box with round corners around 0, 0. */
export function rounded(wide: number, tall: number, round: number): Outline {
  const r = Math.min(round, wide / 2, tall / 2);
  return [
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ].flatMap(([x, y], corner) =>
    [0, 1, 2, 3].map((k) => {
      const turn = ((corner - 1) * Math.PI) / 2 + (k * Math.PI) / 6;
      return {
        x: x * (wide / 2 - r) + Math.cos(turn) * r,
        y: y * (tall / 2 - r) + Math.sin(turn) * r,
      };
    }),
  );
}

/** Adds stretches at this height as strokes, `thick` px to either side. */
export function lay(
  renderer: Renderer,
  spans: Spans,
  y: number,
  thick: number,
  bright: (x: number) => number,
) {
  for (const [from, to] of spans) {
    // Anything shorter would be a dot.
    if (to - from < thick * 3) continue;
    const a = from + thick;
    const b = Math.max(a, to - thick);
    renderer.stroke(a, y, b, y, thick, thick, bright(from), bright(to));
  }
}

export const mix = (a: number, b: number, part: number) => a + (b - a) * part;
export const clamp = (value: number, least = 0, most = 1) =>
  Math.min(most, Math.max(least, value));
/** 0 before `from`, 1 after `to`, and gently between them. */
export function rise(at: number, from: number, to: number) {
  const u = clamp((at - from) / (to - from));
  return u * u * (3 - 2 * u);
}
/** Up from 0 to 1 and down again between `from` and `to`. */
export const swell = (at: number, from: number, to: number) => {
  const u = clamp((at - from) / (to - from));
  return Math.sin(u * Math.PI);
};
