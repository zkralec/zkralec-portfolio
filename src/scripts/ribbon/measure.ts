// Measures the page for the ribbon: every line of text, chip and button, the poster slots and the
// sections, in CSS pixels from the page's top left. Reads only.
import type { Box } from '../../lib/ribbon-route';
import type { MeasuredPage } from './messages';

/** What a line of text doesn't cover: the box around a chip or button, a list's bullet. */
const BOXES = '.button, .tag-list > li, .cert-mark, .experience-role li';

/** Not part of the page's flow, or not seen: the menu and the pause button stay over the ribbon. */
const APART = '.site-header, [data-pause], .sr-only, script, style';

export function measurePage(
  page: HTMLElement,
  eye: MeasuredPage['eye'],
  repos: Record<string, number>,
): MeasuredPage {
  const { scrollX, scrollY } = window;
  const box = ({ x, y, width, height }: DOMRect): Box => ({
    x: x + scrollX,
    y: y + scrollY,
    width,
    height,
  });

  const text: Box[] = [];
  const walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (!node.textContent?.trim()) continue;
    if (node.parentElement?.closest(APART)) continue;
    range.selectNodeContents(node);
    for (const each of range.getClientRects())
      if (each.width > 1 && each.height > 1) text.push(box(each));
  }
  for (const element of page.querySelectorAll(BOXES))
    text.push(box(element.getBoundingClientRect()));

  return {
    width: document.documentElement.clientWidth,
    height: document.documentElement.scrollHeight,
    eye,
    text,
    slots: [...page.querySelectorAll<HTMLElement>('[data-poster]')].map(
      (slot) => ({
        ...box(slot.getBoundingClientRect()),
        id: slot.dataset.poster!,
        repo: repos[slot.dataset.poster!],
      }),
    ),
    sections: [...page.querySelectorAll('section[id]')]
      .filter(({ id }) => id !== 'top')
      .map((section) => {
        const { y, height } = box(section.getBoundingClientRect());
        return { id: section.id, y, bottom: y + height };
      }),
  };
}
