// Reads the page for /lab/direction: where things are, where text sits, and what its largest letters look
// like. Only reads.
import type { Box, Layout } from '../../lib/direction-scenes';
import type { Letters } from './field';

/** On the page, in CSS pixels. */
const boxOf = (element: Element): Box => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + window.scrollX, y: top + window.scrollY, width, height };
};

export function measureLayout(stage: HTMLElement, view: number): Layout {
  const places: Layout['places'] = {};
  for (const element of stage.querySelectorAll<HTMLElement>('[data-place]'))
    places[element.dataset.place!] = boxOf(element);
  return {
    width: stage.clientWidth,
    view,
    height: stage.offsetHeight,
    places,
  };
}

/** Text that light keeps clear of. Fixed text is given where it is on the screen. */
export interface Quiet {
  box: Box;
  fixed: boolean;
  /** The most light it can be read on, as the last shader counts it. */
  light: number;
  /** How much of it is there, if it comes and goes. */
  shown?: number;
}

/** A color's channels, 0 to 1. */
export const channels = (color: string) =>
  color
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map((value) => Number(value) / 255);
/** Relative luminance, as WCAG has it. */
const luminance = (color: string) =>
  channels(color)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    )
    .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
/** What AA asks of small text, and a little more. */
const CONTRAST = 4.6;

/** The most light there may be behind an element's text for all of it to keep its contrast. */
export function mostLight(element: HTMLElement): number {
  const colors = new Set<string>();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode())
    if (walker.currentNode.textContent!.trim())
      colors.add(getComputedStyle(walker.currentNode.parentElement!).color);
  const dimmest = Math.min(1, ...[...colors].map(luminance));
  const behind = (dimmest + 0.05) / CONTRAST - 0.05;
  const canvas = getComputedStyle(document.documentElement)
    .getPropertyValue('--color-canvas')
    .trim();
  const page = [1, 3, 5].map((at) => parseInt(canvas.slice(at, at + 2), 16));
  // Light is added to the page's own color, channel by channel.
  const added = 1.055 * behind ** (1 / 2.4) - 0.055 - Math.max(...page) / 255;
  return -Math.log(1 - Math.max(0.02, added) ** 2.2);
}

export const measureQuiet = (stage: HTMLElement): Quiet[] =>
  [...stage.querySelectorAll<HTMLElement>('[data-quiet]')].flatMap(
    (element) => {
      const fixed = element.dataset.quiet === 'fixed';
      const box = boxOf(element);
      if (!box.width || !box.height) return [];
      if (fixed) box.y -= window.scrollY;
      return { box, fixed, light: mostLight(element) };
    },
  );

/** The names a canvas knows a font's widths by. */
const WIDTHS: Record<string, string> = {
  '50%': 'ultra-condensed',
  '62.5%': 'extra-condensed',
  '75%': 'condensed',
  '87.5%': 'semi-condensed',
  '100%': 'normal',
  '112.5%': 'semi-expanded',
  '125%': 'expanded',
  '150%': 'extra-expanded',
};

/** How far the shadow of a heading's letters can be seen around them, in CSS pixels. */
const SHADOW = 40;

/** Draws a heading again, letter by letter exactly where the page has them. */
export function drawLetters(heading: HTMLElement, ratio: number): Letters {
  const box = boxOf(heading);
  // Room for their shadow, and for what of them hangs out of their lines.
  const size = parseFloat(getComputedStyle(heading).fontSize);
  const room = Math.max(SHADOW, 0.3 * size);
  const [left, top] = [box.x - room, box.y - room];
  const [width, height] = [box.width + 2 * room, box.height + 2 * room];
  const picture = document.createElement('canvas');
  picture.width = Math.round(width * ratio);
  picture.height = Math.round(height * ratio);
  const context = picture.getContext('2d')!;
  context.scale(ratio, ratio);
  context.fillStyle = '#fff';
  const range = document.createRange();
  const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    const style = getComputedStyle(text.parentElement!);
    const stretch = WIDTHS[style.fontStretch] ?? 'normal';
    context.font = `${style.fontWeight} ${stretch} ${style.fontSize} ${style.fontFamily}`;
    for (let i = 0; i < text.data.length; i++) {
      if (!text.data[i].trim()) continue;
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const at = range.getBoundingClientRect();
      const { fontBoundingBoxAscent, fontBoundingBoxDescent } =
        context.measureText(text.data[i]);
      // The letter's box is as tall as the font, whatever the line's height is.
      const spare =
        (at.height - fontBoundingBoxAscent - fontBoundingBoxDescent) / 2;
      context.fillText(
        text.data[i],
        at.left + window.scrollX - left,
        at.top + window.scrollY - top + spare + fontBoundingBoxAscent,
      );
    }
  }
  return { box: [left, top, width, height], picture };
}
