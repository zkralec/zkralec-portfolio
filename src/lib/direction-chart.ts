/**
 * The chart of the Instrument direction at /lab/direction/instrument: where on the paper a date is, and
 * which part of the paper is being read. Plain numbers, no DOM and no clock.
 *
 * The paper has three stretches of time, each at a pace of its own: across the first screen, down to
 * Artata, and Artata's own four weeks, which take as long as its chapter does. After the last commit the
 * paper goes on empty.
 */
import { mix, smooth, type Path } from './direction-path.ts';
import type { Layout } from './direction-scenes.ts';

const DAY = 86_400;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`) / 1000;

/** Where one stretch ends and the next begins: Artata's first day is the last of them. */
export const TURNS = [at('2026-05-01'), at('2026-11-25')] as const;

/** Shares of the archive's time at the ends of the three stretches. Each is a third of the chart. */
export const scaleOf = (first: number, last: number) => ({
  time: [
    0,
    (TURNS[0] - first) / (last - first),
    (TURNS[1] - first) / (last - first),
    1,
  ],
  length: [0, 1 / 3, 2 / 3, 1],
});

/** The archive's time starts this long before its first commit, so that one isn't at the very edge. */
export const LEAD_IN = 14 * DAY;

export type Stops = [number, number, number, number];

/** How far along the path the ends of the three stretches are, in CSS pixels. */
export function stopsOn(path: Path, { places }: Layout): Stops {
  const { staff, chapter, model } = places;
  const reaches = (axis: 0 | 1, value: number) => {
    let i = 0;
    while (i < path.count - 1 && path.points[i * 3 + axis] < value) i++;
    return i * path.step;
  };
  const start = reaches(0, staff.x);
  return [
    start,
    reaches(0, staff.x + staff.width),
    reaches(1, Math.max(chapter.y, model.y + model.height * 0.12)),
    reaches(1, model.y + model.height * 0.9),
  ];
}

/** Where on the path a place on the chart is, both ways. */
export const onPaper = (stops: Stops, chart: number) => {
  const k = Math.min(2, Math.max(0, Math.floor(chart * 3)));
  return mix(stops[k], stops[k + 1], chart * 3 - k);
};
export function dateOnPaper(
  stops: Stops,
  scale: { time: number[] },
  s: number,
): number {
  let k = 0;
  while (k < 2 && s > stops[k + 1]) k++;
  const share = (s - stops[k]) / Math.max(1, stops[k + 1] - stops[k]);
  return mix(scale.time[k], scale.time[k + 1], share);
}

/** How far across the first screen the light rests, as a share of the first stretch. */
export const RESTS = 0.64;

/**
 * Which place on the path is read at a scroll. Down the page that is whatever is halfway up the screen.
 * At the top the light rests on the first stretch, and runs along it and around the turn as the page
 * starts to move, always forward.
 */
export function reader(path: Path, stops: Stops, { view, places }: Layout) {
  const { staff, lane } = places;
  const middle = 0.5 * view;
  const radius = lane.x + lane.width / 2 - (staff.x + staff.width);
  const turned = staff.y + staff.height / 2 + radius;
  const until = Math.max(0.2 * view, turned - middle);
  const halfway = (scroll: number) => {
    const page = scroll + middle;
    let low = 0;
    let high = path.count - 1;
    while (high - low > 1) {
      const k = (low + high) >> 1;
      if (path.points[k * 3 + 1] < page) low = k;
      else high = k;
    }
    const [a, b] = [path.points[low * 3 + 1], path.points[high * 3 + 1]];
    return (
      (low + Math.min(1, Math.max(0, (page - a) / (b - a || 1)))) * path.step
    );
  };
  const rest = mix(stops[0], stops[1], RESTS);
  const joins = halfway(until);
  return {
    /** The scroll from which on the light keeps to the middle of the screen. */
    until,
    at(scroll: number) {
      if (scroll >= until) return halfway(scroll);
      // A cubic that leaves its rest softly and arrives at the pace of the page.
      const t = Math.max(0, scroll) / until;
      const go = joins - rest;
      const [from, to] = [0.8 * go, Math.min(2.4 * go, until)];
      return (
        rest * (2 * t ** 3 - 3 * t ** 2 + 1) +
        from * (t ** 3 - 2 * t ** 2 + t) +
        joins * (3 * t ** 2 - 2 * t ** 3) +
        to * (t ** 3 - t ** 2)
      );
    },
  };
}
export type Reader = ReturnType<typeof reader>;

/** The way the path goes at a place, as an angle: 0 to the right, a quarter turn is down the page. */
export function headingAt({ points, step, count }: Path, s: number) {
  const i = Math.min(count - 2, Math.max(0, Math.floor(s / step)));
  return Math.atan2(
    points[i * 3 + 4] - points[i * 3 + 1],
    points[i * 3 + 3] - points[i * 3],
  );
}
/** The place itself on the page, and half the paper's width there. */
export function placeAt({ points, half, step, count }: Path, s: number) {
  const i = Math.min(count - 2, Math.max(0, Math.floor(s / step)));
  return { x: points[i * 3], y: points[i * 3 + 1], half: half[i] };
}
export { mix, smooth };
