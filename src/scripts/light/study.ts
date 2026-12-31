/**
 * A project's own page. Its text is there from the start. The light writes the title and builds what's at the
 * top, and then every picture as the visitor gets there. In between it keeps them company.
 */
import { direct, type Stage } from './director';
import type { Place } from './rest';
import { find, reading, type Piece } from './piece';
import type { Renderer } from './render';
import { createShot } from './shot';
import { view } from './view';

/** The button to the full story. While someone reads that, the light goes along in the margin. */
function createStory(renderer: Renderer, name: string): Piece {
  const made = reading(renderer, name);
  const plain = { ...made };
  const details = find<HTMLDetailsElement>(`[data-piece='${name}'] details`);
  const told = find(`[data-piece='${name}'] [data-told]`);
  let [margin, top, bottom] = [0, 0, 0];
  return Object.assign(made, {
    measure() {
      plain.measure();
      // Asking where it is while it's closed would make the browser get its fonts.
      if (!details.open) return;
      const box = told.getBoundingClientRect();
      top = box.top + scrollY;
      bottom = box.bottom + scrollY;
      // Beside the text's column, or along the edge of a phone.
      const text = told.querySelector('p')?.getBoundingClientRect();
      margin =
        text && text.left > 160 ? text.left + scrollX - 44 : view.width - 14;
    },
    rest(): Place {
      const eye = view.scroll + view.tall * 0.42;
      // It's measured right after it opens.
      if (!details.open || !bottom || eye < top) return plain.rest();
      return { x: margin, y: Math.min(bottom, eye) };
    },
  });
}

/** The way on. The page ends with the light under the next project. */
function createPager(renderer: Renderer, name: string): Piece {
  const made = reading(renderer, name);
  return Object.assign(made, {
    under: () => made.texts[0]?.links.at(-1),
  });
}

/** `top` makes the piece at the top of the page, if that isn't a picture. The page's HTML says what's below it. */
export function directStudy(top?: (renderer: Renderer, stage: Stage) => Piece) {
  void direct(
    (renderer, stage) =>
      [...document.querySelectorAll<HTMLElement>('[data-piece]')].map(
        (element, i) => {
          const { piece: name = '' } = element.dataset;
          if (i === 0 && top) return top(renderer, stage);
          if (i === 0 || element.matches('.shot'))
            return createShot(renderer, stage, name);
          if (element.matches('.story')) return createStory(renderer, name);
          if (element.matches('.pager')) return createPager(renderer, name);
          return reading(renderer, name);
        },
      ),
    { menu: find('.menu') },
  );
}
