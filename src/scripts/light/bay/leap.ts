/** Leaps from water to water with land in between: where there are any, and the way through the air. */
import type { Box, Place } from '../rest';
import { clamp, mix } from '../outline';
import type { Water } from './water';

export interface Jump {
  from: Place;
  to: Place;
  /** How far up it goes over the line between the two, in px. */
  high: number;
  /** How much worse it is than the best, in px of a detour. */
  cost: number;
}

/** In px a second, every second: how hard it falls. */
const FALLS = 1500;
/** How far apart the spots are that are looked at, in px. */
const GRID = 13;

/** All the leaps there are for something this size. */
export function findJumps(water: Water, box: Box, size: number): Jump[] {
  const room = 4 * size;
  const open = (x: number, y: number) =>
    water.wet(x, y) &&
    [
      [-room, 0],
      [room, 0],
      [0, -room],
      [0, room],
    ].every(([dx, dy]) => water.wet(x + dx, y + dy));
  const spots: Place[] = [];
  for (let y = box.top + GRID; y < box.bottom; y += GRID)
    for (let x = box.left + GRID; x < box.right; x += GRID)
      if (open(x, y)) spots.push({ x, y });
  const jumps: Jump[] = [];
  for (const from of spots)
    for (const to of spots) {
      const dx = Math.abs(to.x - from.x) / size;
      const dy = Math.abs(to.y - from.y) / size;
      if (dx < 40 || dx > 96 || dy > dx * 0.5) continue;
      let land = 0;
      const steps = 16;
      for (let i = 1; i < steps; i++) {
        const u = i / steps;
        if (!water.wet(mix(from.x, to.x, u), mix(from.y, to.y, u))) land++;
      }
      // A shore to clear, and not only by a hair.
      if (land < 3) continue;
      jumps.push({
        from,
        to,
        // The shorter the higher, or there'd be no room for all of it in the air.
        high: mix(62, 50, clamp((dx - 40) / 40)) * size,
        cost: (Math.max(0, 76 - dx) * 1.4 + dy * 0.5) * size,
      });
    }
  return jumps;
}

/** The way through the air, by how far along it something is. */
export function arc({ from, to, high }: Jump) {
  const seconds = 2 * Math.sqrt((2 * high) / FALLS);
  const count = 60;
  const at = (u: number): Place => ({
    x: mix(from.x, to.x, u),
    y: mix(from.y, to.y, u) - 4 * high * u * (1 - u),
  });
  const points = Array.from({ length: count + 1 }, (_, i) => at(i / count));
  const gone = [0];
  for (let i = 1; i <= count; i++)
    gone.push(
      gone[i - 1] +
        Math.hypot(
          points[i].x - points[i - 1].x,
          points[i].y - points[i - 1].y,
        ),
    );
  const long = gone[count];
  const last = gone[count] - gone[count - 1];
  const speed = (last / seconds) * count;
  return {
    long,
    /** How far along it is this many seconds after it left the water. */
    after(time: number) {
      const u = time / seconds;
      if (u <= 0) return time * speed;
      if (u >= 1) return long + (time - seconds) * speed;
      const i = Math.floor(u * count);
      return mix(gone[i], gone[i + 1], u * count - i);
    },
    /** The spot this far along, and how high the water stands below it. Before and after it's under that. */
    spot(far: number): Place & { water: number } {
      const water = far < long / 2 ? from.y : to.y;
      const [a, b, off] =
        far <= 0
          ? [points[0], points[1], far]
          : [points[count - 1], points[count], far - long];
      if (far <= 0 || far >= long) {
        const step = Math.hypot(b.x - a.x, b.y - a.y);
        const end = far <= 0 ? a : b;
        return {
          x: end.x + ((b.x - a.x) / step) * off,
          y: end.y + ((b.y - a.y) / step) * off,
          water,
        };
      }
      let i = 0;
      while (gone[i + 1] < far) i++;
      const part = (far - gone[i]) / (gone[i + 1] - gone[i]);
      return {
        x: mix(points[i].x, points[i + 1].x, part),
        y: mix(points[i].y, points[i + 1].y, part),
        water,
      };
    },
  };
}
export type Arc = ReturnType<typeof arc>;
