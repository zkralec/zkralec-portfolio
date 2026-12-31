/** Drops that fly up where something goes into the water or comes out of it. They're short rows as well. */
import type { Color, Renderer } from '../render';
import type { Place } from '../rest';

interface Drop extends Place {
  vx: number;
  vy: number;
  /** Where it falls back into the water. */
  water: number;
  long: number;
}
const FALLS = 1100;

export function createSplash(renderer: Renderer) {
  let drops: Drop[] = [];
  return {
    /** So many drops over this width, up to this fast in px a second, and leaning that way. */
    throw(
      { x, y }: Place,
      count: number,
      wide: number,
      fast: number,
      lean = 0,
    ) {
      for (let i = 0; i < count; i++) {
        const side = Math.random() * 2 - 1;
        const up = 0.35 + 0.65 * Math.random();
        drops.push({
          x: x + side * wide,
          y,
          vx: (side * 0.5 + (Math.random() - 0.5) * 0.3 + lean) * fast,
          vy: -up * fast * (1 - 0.45 * Math.abs(side)),
          water: y + Math.random() * 4,
          long: 1.5 + Math.random() * 3,
        });
      }
    },
    tick(dt: number) {
      for (const drop of drops) {
        drop.vy += FALLS * dt;
        drop.x += drop.vx * dt;
        drop.y += drop.vy * dt;
      }
      drops = drops.filter(({ y, water }) => y <= water);
    },
    draw(color: Color, shine: number) {
      for (const { x, y, long } of drops)
        renderer.stroke(x - long, y, x + long, y, 1, 1, shine, shine);
      renderer.drawStrokes(color, 0, 0.5);
    },
    clear() {
      drops = [];
    },
  };
}
