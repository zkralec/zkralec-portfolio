/**
 * What the light builds, as pictures: the page's own letters, word by word where the browser put them, or
 * anything else that can be painted.
 */
import type { Shape } from './path';
import type { Box } from './rest';

export interface Picture extends Shape {
  /** Its box, page px. It has some room around what's painted for the glow. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Two bytes a pixel: how much there is, and how much of that is marked. */
  pixels: Uint8Array;
  columns: number;
  rows: number;
}

/** A link's words on its first line, or a button's that looks like one, and the height a line under them goes at. */
export interface Anchor {
  element: HTMLElement;
  left: number;
  right: number;
  y: number;
  size: number;
}

export interface Ink extends Picture {
  /** The end of the last line, where the light rests. */
  end: { x: number; y: number };
  size: number;
  /** Where the last line's letters stand. */
  baseline: number;
  /** Each line of text, from its letters' tops to their tails. */
  lines: Box[];
  /** Each word's own box, in reading order. */
  words: Box[];
  links: Anchor[];
}

const ROOM = 28;
const sheet = () =>
  document.createElement('canvas').getContext('2d', {
    willReadFrequently: true,
  });

/**
 * Paints a picture and reads back where there's something in it. It's painted in page px, and what's
 * green counts as marked.
 */
export function picture(
  { left, right, top, bottom }: Box,
  density: number,
  paint: (context: CanvasRenderingContext2D) => void,
): Picture | null {
  const context = sheet();
  if (!context) return null;
  const snap = (value: number) => Math.floor(value * density) / density;
  const x = snap(left - ROOM);
  const y = snap(top - ROOM);
  const columns = Math.ceil((right + ROOM - x) * density);
  const rows = Math.ceil((bottom + ROOM - y) * density);
  context.canvas.width = columns;
  context.canvas.height = rows;
  context.scale(density, density);
  context.translate(-x, -y);
  paint(context);
  const { data } = context.getImageData(0, 0, columns, rows);
  const pixels = new Uint8Array(columns * rows * 2);
  const lefts = new Int32Array(rows).fill(columns);
  const rights = new Int32Array(rows).fill(-1);
  let first = rows;
  let last = 0;
  for (let row = 0, i = 0; row < rows; row++)
    for (let column = 0; column < columns; column++, i++) {
      const cover = data[i * 4 + 3];
      if (cover === 0) continue;
      pixels[i * 2] = cover;
      // Where green meets red it's partly marked.
      const [red, green] = [data[i * 4], data[i * 4 + 1]];
      if (green > 0) pixels[i * 2 + 1] = (cover * green) / (red + green);
      if (cover < 60) continue;
      if (column < lefts[row]) lefts[row] = column;
      rights[row] = column;
      if (row < first) first = row;
      last = row;
    }
  return {
    x,
    y,
    width: columns / density,
    height: rows / density,
    pixels,
    columns,
    rows,
    top: y + first / density,
    bottom: y + (last + 1) / density,
    ink(from, to) {
      let least = columns;
      let most = -1;
      const start = Math.max(0, Math.floor((from - y) * density));
      const end = Math.min(rows, Math.ceil((to - y) * density));
      for (let row = start; row < end; row++) {
        least = Math.min(least, lefts[row]);
        most = Math.max(most, rights[row]);
      }
      return most < 0 ? null : [x + least / density, x + most / density];
    },
  };
}

interface Word extends Box {
  text: string;
  /** An arrow after a link, instead of text: its SVG's path. */
  arrow?: SVGPathElement;
  link: HTMLElement | null;
  font: string;
  size: number;
  tracking: string;
  ascent: number;
  marked: boolean;
}

export function inkOf(element: HTMLElement, density: number): Ink | null {
  const context = sheet();
  if (!context) return null;
  const words: Word[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(
    element,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest('.sr-only')) continue;
    const link = parent.closest<HTMLElement>('a, .act');
    if (node instanceof SVGPathElement) {
      const before = words.at(-1);
      const box = node.getBoundingClientRect();
      if (before && box.width > 0)
        words.push({
          ...before,
          text: '',
          arrow: node,
          left: box.left + scrollX,
          right: box.right + scrollX,
        });
      continue;
    }
    if (!(node instanceof Text)) continue;
    const style = getComputedStyle(parent);
    const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    for (const match of node.data.matchAll(/[^\s-]+-?/g)) {
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const box = range.getBoundingClientRect();
      if (box.width === 0) continue;
      context.font = font;
      words.push({
        text: match[0],
        link,
        font,
        size: parseFloat(style.fontSize),
        tracking: style.letterSpacing,
        left: box.left + scrollX,
        right: box.right + scrollX,
        top: box.top + scrollY,
        bottom: box.bottom + scrollY,
        ascent: context.measureText(match[0]).fontBoundingBoxAscent,
        marked: parent.closest('mark, [data-marked]') !== null,
      });
    }
  }
  if (words.length === 0) return null;

  const box = {
    left: Math.min(...words.map((word) => word.left)),
    right: Math.max(...words.map((word) => word.right)),
    top: Math.min(...words.map((word) => word.top)),
    bottom: Math.max(...words.map((word) => word.bottom)),
  };
  const links: Anchor[] = [];
  for (const { link, arrow, left, right, top, ascent, size } of words) {
    if (!link || arrow) continue;
    const y = top + ascent + size * 0.14;
    const known = links.find((other) => other.element === link);
    if (!known) links.push({ element: link, left, right, y, size });
    else if (Math.abs(known.y - y) < 4) known.right = right;
  }
  const painted = picture(box, density, (on) => {
    on.textBaseline = 'alphabetic';
    on.lineCap = 'square';
    // Links have a thin line under them, which is how to tell them from the rest.
    on.fillStyle = '#f00';
    for (const { left, right, y, size } of links) {
      const thick = Math.min(2, Math.max(1, size / 18));
      on.fillRect(left, y - thick / 2, right - left, thick);
    }
    for (const word of words) {
      const place = word.arrow?.getScreenCTM();
      if (word.arrow && place) {
        on.save();
        on.translate(scrollX, scrollY);
        on.transform(place.a, place.b, place.c, place.d, place.e, place.f);
        on.lineWidth = 1.5;
        on.strokeStyle = '#f00';
        on.stroke(new Path2D(word.arrow.getAttribute('d') ?? ''));
        on.restore();
        continue;
      }
      on.font = word.font;
      on.letterSpacing = word.tracking === 'normal' ? '0px' : word.tracking;
      on.fillStyle = word.marked ? '#0f0' : '#f00';
      on.fillText(word.text, word.left, word.top + word.ascent);
    }
  });
  if (!painted) return null;

  const lines: Box[] = [];
  let standing = NaN;
  for (const { left, right, top, ascent, size } of words) {
    const baseline = top + ascent;
    const line = lines.at(-1);
    if (line && Math.abs(baseline - standing) < 4 && left > line.left)
      line.right = Math.max(line.right, right);
    else
      lines.push({
        left,
        right,
        top: baseline - size * 0.78,
        bottom: baseline + size * 0.24,
      });
    standing = baseline;
  }
  // The last word there is, or one further right on the same line.
  const standsAt = (word: Word) => word.top + word.ascent;
  const lowest = Math.max(...words.map(standsAt));
  const end = words
    .filter((word) => lowest - standsAt(word) < 4)
    .reduce((a, b) => (b.right > a.right ? b : a));
  return {
    ...painted,
    end: {
      x: end.right + Math.min(30, Math.max(9, end.size * 0.34)),
      // Mid-letter after a line of text, on the baseline after big letters, like a full stop.
      y: end.top + end.ascent - Math.min(end.size * 0.24, 9),
    },
    size: Math.max(...words.map((word) => word.size)),
    baseline: end.top + end.ascent,
    lines,
    words: words.map(({ left, right, top, bottom }) => ({
      left,
      right,
      top,
      bottom,
    })),
    links,
  };
}

/**
 * Big letters as printed rows, one line of bytes each, from the lowest up. A row prints where most of its
 * height is letter, and never in a piece narrower than a stem: those would sit on round letters like dots.
 */
export function rowsOf(ink: Ink, foot: number, pitch: number, density: number) {
  const { columns, pixels } = ink;
  const tall = Math.round(pitch * density);
  const from = Math.round((foot - ink.y) * density);
  const count = Math.ceil((foot - ink.top) / pitch);
  const stem = ink.size * density * 0.085;
  const printed = new Uint8Array(columns * count);
  for (let row = 0; row < count; row++) {
    const top = Math.max(0, from - (row + 1) * tall);
    const bottom = Math.min(ink.rows, from - row * tall);
    let run = 0;
    for (let column = 0; column <= columns; column++) {
      let cover = 0;
      if (column < columns)
        for (let y = top; y < bottom; y++)
          cover += pixels[(y * columns + column) * 2];
      if (cover > 255 * tall * 0.56) run++;
      else {
        if (run >= stem)
          printed.fill(
            255,
            row * columns + column - run,
            row * columns + column,
          );
        run = 0;
      }
    }
  }
  return { printed, count };
}
