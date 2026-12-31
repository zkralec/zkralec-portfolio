/**
 * A project's own page. At its top is the project's piece from the home page, finished. What's below the light
 * builds as the visitor gets there: a few short texts, screenshots, the button to the full story and the way to
 * the projects before and after.
 */
import { direct, type Stage } from './director';
import type { Place } from './rest';
import { blockOf, colorOf, find, piece, type Piece } from './piece';
import type { Renderer } from './render';
import { createShot } from './shot';
import { view } from './view';

/** A heading takes this long, and running text a little longer for every letter. */
const secondsFor = ({ textContent }: HTMLElement) =>
  0.2 + (textContent ?? '').length * 0.0011;

/** Text in blocks, each in its own color: everything in the piece with `data-ink`. */
function createText(renderer: Renderer, name: string): Piece {
  const elements = document.querySelectorAll<HTMLElement>(
    `[data-piece='${name}'] [data-ink]`,
  );
  return piece(
    renderer,
    name,
    [...elements].map((element) => ({
      ...blockOf(element, secondsFor(element)),
      color: colorOf(element, '--ink'),
    })),
  );
}

/** The button to the full story. While someone reads that, the light keeps them company in the margin. */
function createStory(renderer: Renderer, name: string): Piece {
  const made = createText(renderer, name);
  const plain = { ...made };
  const details = find<HTMLDetailsElement>(`[data-piece='${name}'] details`);
  const told = find(`[data-piece='${name}'] [data-told]`);
  let [margin, top, bottom] = [0, 0, 0];
  return Object.assign(made, {
    measure() {
      plain.measure();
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
      if (!details.open || eye < top) return plain.rest();
      return { x: margin, y: Math.min(bottom, eye) };
    },
  });
}

/** The way on. The page ends with the light under the next project. */
function createPager(renderer: Renderer, name: string): Piece {
  const made = createText(renderer, name);
  return Object.assign(made, {
    under: () => made.blocks[0].letters?.ink.links.at(-1),
  });
}

/** `top` makes the piece at the top of the page. The page's HTML says what comes after it. */
export function directStudy(top: (renderer: Renderer, stage: Stage) => Piece) {
  void direct(
    (renderer, stage) =>
      [...document.querySelectorAll<HTMLElement>('[data-piece]')].map(
        (element, i) => {
          const { piece: name = '' } = element.dataset;
          if (i === 0) return top(renderer, stage);
          if (element.matches('.shot'))
            return createShot(renderer, stage, name);
          if (element.matches('.story')) return createStory(renderer, name);
          if (element.matches('.pager')) return createPager(renderer, name);
          return createText(renderer, name);
        },
      ),
    { menu: find('.menu') },
  );
}
