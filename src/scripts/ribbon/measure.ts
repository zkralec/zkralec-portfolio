// Measures the page for the ribbon: every line of text, chip and button, the poster slots and the
// sections, in CSS pixels from the page's top left. Reads only.
import type { Box } from '../../lib/ribbon-route';
import type { MeasuredPage } from './messages';

/** What a line of text doesn't cover: the box around a chip or button, a list's bullet. */
const BOXES = '.button, .tag-list > li, .cert-mark, .experience-role li';

/** Not part of the page's flow, or not seen: the menu and the lab's controls stay over the ribbon. */
const APART = '.site-header, [data-controls], .sr-only, script, style';

/** Which repos the page is about, as indexes into the dataset's. */
export interface PageRepos {
  /** Per case study. */
  slots: Record<string, number>;
  /** Per row of the list under the case studies, in order. */
  rows: number[][];
  /** The ones that get a small loop. */
  asides: number[];
}

export function measurePage(
  page: HTMLElement,
  eye: MeasuredPage['eye'],
  { slots, asides, rows }: PageRepos,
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

  // The closing Eye: a square around its links, with a hole they fit into.
  const disc = page.querySelector<HTMLElement>('[data-closing]')!;
  const around = box(disc.getBoundingClientRect());
  const radius = around.width / 2;
  const center = { x: around.x + radius, y: around.y + around.height / 2 };
  let needed = 0;
  for (const each of disc.querySelectorAll('a')) {
    const link = box(each.getBoundingClientRect());
    const dx = Math.max(center.x - link.x, link.x + link.width - center.x);
    const dy = Math.max(center.y - link.y, link.y + link.height - center.y);
    needed = Math.max(needed, Math.hypot(dx, dy));
  }

  return {
    width: document.documentElement.clientWidth,
    height: document.documentElement.scrollHeight,
    view: window.innerHeight,
    eye,
    closing: {
      ...center,
      radius,
      hole: Math.min(0.62, Math.max(0.4, (needed + 6) / radius)),
    },
    text,
    slots: [...page.querySelectorAll<HTMLElement>('[data-poster]')].map(
      (slot) => ({
        ...box(slot.getBoundingClientRect()),
        id: slot.dataset.poster!,
        repo: slots[slot.dataset.poster!],
      }),
    ),
    asides,
    rows: [...page.querySelectorAll('.other-item')].map((row, i) => {
      const { y, height } = box(row.getBoundingClientRect());
      return { y: y + height / 2, repos: rows[i] ?? [] };
    }),
    sections: [...page.querySelectorAll('section[id]')]
      .filter(({ id }) => id !== 'top')
      .map((section) => {
        const { y, height } = box(section.getBoundingClientRect());
        return { id: section.id, y, bottom: y + height };
      }),
  };
}
