/** The links the light underlines when someone points at one or tabs to it. */
import { light, steer } from './light';
import type { Place } from './rest';
import { view } from './view';

interface Anchor {
  element: HTMLAnchorElement;
  left: number;
  right: number;
  y: number;
}

export function createLinks(elements: HTMLAnchorElement[]) {
  const anchors: Anchor[] = elements.map((element) => ({
    element,
    left: 0,
    right: 0,
    y: 0,
  }));
  /** The other end of the light while it's an underline, or while it draws back into a point. */
  const tail = { x: 0, y: 0, out: false };
  let link: Anchor | null = null;
  let from = 0;
  let to = 0;
  let there = false;

  const point = (next: Anchor | null) => {
    if (next === link) return;
    link = next;
    there = false;
    if (!next) return;
    const leftNearer =
      Math.abs(light.x - next.left) < Math.abs(light.x - next.right);
    from = leftNearer ? next.left + 2 : next.right - 2;
    to = leftNearer ? next.right - 2 : next.left + 2;
  };
  for (const anchor of anchors) {
    const { element } = anchor;
    element.addEventListener('pointerenter', () => point(anchor));
    element.addEventListener('pointerleave', () => point(null));
    element.addEventListener('focus', () => {
      if (element.matches(':focus-visible')) point(anchor);
    });
    element.addEventListener('blur', () => point(null));
  }

  return {
    tail,
    underlining: () => tail.out && there,
    measure() {
      const context = document.createElement('canvas').getContext('2d');
      for (const anchor of anchors) {
        const box = anchor.element.getClientRects()[0];
        const style = getComputedStyle(anchor.element);
        if (context)
          context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const rise =
          context?.measureText('G').fontBoundingBoxAscent ?? box.height;
        anchor.left = box.left + scrollX;
        anchor.right = box.right + scrollX;
        anchor.y =
          box.top + view.scroll + rise + parseFloat(style.fontSize) * 0.13;
      }
    },
    /** Moves the light when there's nothing to build: under a link, or else to its resting place. */
    roam(spare: Place, dt: number) {
      if (!link) steer(spare, dt);
      else if (there) steer({ x: to, y: link.y }, dt, 1.9);
      else if (steer({ x: from, y: link.y }, dt, 1.5) < 7) {
        there = true;
        tail.x = from;
        tail.y = light.y = link.y;
        tail.out = true;
        light.vy = 0;
      }
      if (!tail.out || there) return;
      const pull = 1 - Math.exp(-dt * 26);
      tail.x += (light.x - tail.x) * pull;
      tail.y += (light.y - tail.y) * pull;
      if (Math.hypot(light.x - tail.x, light.y - tail.y) < 1) tail.out = false;
    },
    /** The same with reduced motion: it's there at once. */
    jump(spare: Place) {
      tail.out = there = link !== null;
      if (link) Object.assign(tail, { x: link.left + 2, y: link.y });
      const { x, y } = link ? { x: link.right - 2, y: link.y } : spare;
      light.x = x;
      light.y = y;
    },
  };
}
