/** The light underlines the link someone points at or tabs to, and one it rests under. */
import { layoutOf, type Anchor } from './ink';
import { light, steer } from './light';
import type { Piece } from './piece';
import type { Place } from './rest';
import { view } from './view';

/** This far from the edge of the screen is a link that someone tabs to, in px, and so is its focus ring. */
const EDGE = 12;
/**
 * What comes on screen with a link that someone tabs to: all of its piece, or as much of it as fits. That's its
 * lower end, if the link is in there.
 */
function roomOf(piece: Element, link: DOMRect): [from: number, to: number] {
  const { top, bottom } = piece.getBoundingClientRect();
  if (bottom - top <= innerHeight) return [top, bottom];
  const below = parseFloat(getComputedStyle(piece).paddingBottom);
  const end = bottom - Math.max(0, below - EDGE);
  const from = Math.max(top, Math.min(link.top - EDGE, end - innerHeight));
  // A little less than the screen, or the browser takes it for something that can't be brought there.
  return [from + 1, from + innerHeight - 1];
}

export function createLinks(
  menu: HTMLElement | undefined,
  cast: () => Piece[],
) {
  /** Where each is, whose it is, and whether it's on the page from the start. */
  const places = new Map<
    Element,
    { anchor: Anchor; piece?: Piece; plain: boolean }
  >();
  let pointed: Element | null = null;
  let focused: Element | null = null;
  const linked = document.querySelectorAll<HTMLElement>(
    '.menu a, .piece :is(a, .act)',
  );
  /**
   * What someone with a keyboard gets to in a piece, but for buttons as big as that. Not what's in a closed
   * story: asking where that is would make the browser lay it out, and get its fonts.
   */
  const stops =
    '.piece :is(a, .act, .spot):not(details:not([open]) > :not(summary) *)';
  for (const element of linked) {
    element.addEventListener('pointerenter', ({ pointerType }) => {
      if (pointerType !== 'touch') pointed = element;
    });
    element.addEventListener('pointerleave', () => {
      pointed = null;
    });
    element.addEventListener('focus', () => {
      if (element.matches(':focus-visible')) focused = element;
    });
    element.addEventListener('blur', () => {
      focused = null;
    });
  }

  /** The other end of the light while it's an underline, or while it draws back into a point. */
  const tail = { x: 0, y: 0, out: false };
  let link: Anchor | null = null;
  let from = 0;
  let to = 0;
  let there = false;

  const shows = ({ y }: Anchor) =>
    y > view.scroll + 8 && y < view.scroll + view.tall - 6;
  /** The link to be under now: one that's on screen, and whose piece is there. */
  function wanted(active: Piece): Anchor | null {
    for (const element of [pointed, focused]) {
      const place = element && places.get(element);
      if (!place) continue;
      const { anchor, piece, plain } = place;
      if (shows(anchor) && (plain || piece?.state === 'built')) return anchor;
    }
    const under = active.state === 'built' && active.under?.();
    return under && shows(under) ? under : null;
  }
  /**
   * Whether the light is under it, for a link that the page underlines by itself until then (light.css). One
   * that takes two lines keeps its own, since the light is only under the second.
   */
  const lit = (is: boolean) =>
    link?.element.toggleAttribute('data-lit', is && link.whole);
  function turnTo(next: Anchor | null) {
    if (next === link) return;
    lit(false);
    link = next;
    there = false;
    if (!next) return;
    const leftNearer =
      Math.abs(light.x - next.left) < Math.abs(light.x - next.right);
    from = leftNearer ? next.left + 2 : next.right - 2;
    to = leftNearer ? next.right - 2 : next.left + 2;
  }

  return {
    tail,
    /** Half the light's width while it's an underline: thinner under small text. */
    underlining: () =>
      tail.out && there && link
        ? Math.min(1.9, Math.max(1.2, link.size * 0.055))
        : 0,
    /** Finds the menu's links, and gives every other one the room of its piece. */
    measure() {
      places.clear();
      for (const anchor of (menu && layoutOf(menu)?.links) ?? [])
        places.set(anchor.element, { anchor, plain: true });
      const rooms = cast().flatMap(({ element, tall }) => {
        // In one that goes on for longer than the screen it's enough that the link itself is there.
        if (tall > innerHeight * 1.5) return [];
        return [...element.querySelectorAll<HTMLElement>(stops)].map((link) => {
          const own = link.getBoundingClientRect();
          const [from, to] = roomOf(element, own);
          return { link, above: own.top - from, below: to - own.bottom };
        });
      });
      for (const link of document.querySelectorAll<HTMLElement>(stops))
        link.style.scrollMarginBlock = '';
      // So tabbing to one brings its piece on screen too, and the light can build it.
      for (const { link, above, below } of rooms)
        link.style.scrollMarginBlock = `${above}px ${below}px`;
    },
    /** Finds a piece's links, once its letters are known. */
    know(piece: Piece) {
      for (const [element, place] of places)
        if (place.piece === piece) places.delete(element);
      const know = (links: Anchor[] | undefined, plain: boolean) => {
        for (const anchor of links ?? [])
          places.set(anchor.element, { anchor, piece, plain });
      };
      for (const { letters } of piece.blocks) know(letters?.ink.links, false);
      for (const { links } of piece.texts) know(links, true);
    },
    /** Moves the light when there's nothing to build: under a link, or else to its resting place. */
    roam(active: Piece, spare: Place, dt: number) {
      turnTo(wanted(active));
      if (!link) steer(spare, dt);
      else if (there) steer({ x: to, y: link.y }, dt, 1.9);
      else if (steer({ x: from, y: link.y }, dt, 1.5) < 7) {
        there = true;
        lit(true);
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
    /** The light has work to do, so it's a point again. */
    leave(dt: number) {
      lit(false);
      link = null;
      there = false;
      if (!tail.out) return;
      const pull = 1 - Math.exp(-dt * 40);
      tail.x += (light.x - tail.x) * pull;
      tail.y += (light.y - tail.y) * pull;
      if (Math.hypot(light.x - tail.x, light.y - tail.y) < 1) tail.out = false;
    },
    /** The same as roaming with reduced motion: it's there at once. */
    jump(active: Piece, spare: Place) {
      turnTo(wanted(active));
      lit(true);
      tail.out = there = link !== null;
      if (link) Object.assign(tail, { x: link.left + 2, y: link.y });
      const { x, y } = link ? { x: link.right - 2, y: link.y } : spare;
      light.x = x;
      light.y = y;
    },
  };
}
