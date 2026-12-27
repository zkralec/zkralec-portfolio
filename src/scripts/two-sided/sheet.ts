import { cssMatrix, type Matrix } from '../../lib/two-sided-lens';

/** Writes styles only when they change: most frames move only a few of the page's elements. */
const written = new WeakMap<HTMLElement, Map<string, string>>();

export function style(element: HTMLElement, name: string, value: string) {
  let known = written.get(element);
  if (!known) written.set(element, (known = new Map()));
  if (known.get(name) === value) return;
  known.set(name, value);
  element.style.setProperty(name, value);
}

export const put = (element: HTMLElement, matrix: Matrix) =>
  style(element, 'transform', cssMatrix(matrix));

/** Takes words out of sight. They can still be read out, and the keyboard reaches them. */
export const fade = (element: HTMLElement, hidden: boolean) =>
  style(element, 'opacity', hidden ? '0' : '1');

/**
 * A side while it is not to be seen. The one that is up is only faded, so nobody who reads or tabs has to
 * wait until it has come round. The other one is away for everybody.
 */
export function hide(element: HTMLElement, hidden: boolean, up: boolean) {
  fade(element, hidden);
  if (up || !hidden) reveal(element);
  else style(element, 'visibility', 'hidden');
  style(element, 'pointer-events', hidden ? 'none' : 'auto');
}
/** For the keyboard and for reading out, not for the eye. */
export const reveal = (element: HTMLElement) =>
  style(element, 'visibility', 'visible');

const px = (value: number) => `${value.toFixed(1)}px`;
/**
 * Cuts away what other parts cover, in px from the top, the right, the bottom and the left, and the shape
 * with these corners, in px from the element's top left one.
 */
export function cut(
  element: HTMLElement,
  [top, right, bottom, left = 0]: [number, number, number, number?],
  shape?: [x: number, y: number][],
) {
  const sides = [top, right, bottom, left].map(px);
  let clip = 'none';
  if (shape) {
    const [t, r, b, l] = sides;
    const [far, low] = [`calc(100% - ${r})`, `calc(100% - ${b})`];
    const box = [`${l} ${t}`, `${far} ${t}`, `${far} ${low}`, `${l} ${low}`];
    const hole = shape.map(([x, y]) => `${px(x)} ${px(y)}`);
    // Both outlines in one: what is inside the two of them is out.
    clip = `polygon(evenodd, ${[...box, box[0], ...hole, hole[0]].join()})`;
  } else if (top + right + bottom + left > 0.05)
    clip = `inset(${sides.join(' ')})`;
  style(element, 'clip-path', clip);
}

/** Everything as the stylesheet has it. */
export function clear(element: HTMLElement) {
  written.delete(element);
  for (const name of [
    'transform',
    'visibility',
    'opacity',
    'pointer-events',
    'clip-path',
  ])
    element.style.removeProperty(name);
}

/** Marks the item of a list the machine is at. */
export function mark(items: HTMLElement[], current: number) {
  items.forEach((item, index) => {
    if (index !== current) item.removeAttribute('aria-current');
    else item.setAttribute('aria-current', 'step');
  });
}
