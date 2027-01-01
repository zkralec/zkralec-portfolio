/** What of the page is on screen, in page px. main.ts keeps it current; everything else reads it. */
import type { Place } from './rest';

export const view = {
  width: 1,
  /** The canvas's height. */
  height: 1,
  /** The window's height: less than the canvas's while a phone shows its toolbar. */
  tall: 1,
  /** Canvas pixels per CSS pixel. */
  density: 1,
  scroll: 0,
};

/** The nearest spot on screen, this far from its sides and from its top and bottom. */
export function within({ x, y }: Place, side = 6, edge = 12): Place {
  return {
    x: Math.min(view.width - side, Math.max(side, x)),
    y: Math.min(
      view.scroll + view.tall - edge,
      Math.max(view.scroll + edge, y),
    ),
  };
}
