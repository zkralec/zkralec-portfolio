/** The page's own letters as a picture, word by word where the browser put them, for the canvas to build. */
import type { Shape } from './path';
import type { Box } from './rest';

export interface Ink extends Shape {
  /** The picture's box, page px. It has some room around the letters for their glow. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Two bytes a pixel: how much letter there is, and how much of it is the sentence in <mark>. */
  pixels: Uint8Array;
  columns: number;
  rows: number;
  /** The end of the last line, where the light rests. */
  end: { x: number; y: number };
  size: number;
  /** Where the last line's letters stand. */
  baseline: number;
  /** Each line of text, from its letters' tops to their tails. */
  lines: Box[];
  /** The marked sentence, line by line. */
  marked: Box[];
}

const ROOM = 28;

export function inkOf(element: HTMLElement, density: number): Ink | null {
  const context = document
    .createElement('canvas')
    .getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  const words = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest('.sr-only')) continue;
    const style = getComputedStyle(parent);
    const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    for (const match of (node as Text).data.matchAll(/[^\s-]+-?/g)) {
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const box = range.getBoundingClientRect();
      if (box.width === 0) continue;
      context.font = font;
      words.push({
        text: match[0],
        font,
        size: parseFloat(style.fontSize),
        tracking: style.letterSpacing,
        left: box.left + scrollX,
        right: box.right + scrollX,
        top: box.top + scrollY,
        bottom: box.bottom + scrollY,
        ascent: context.measureText(match[0]).fontBoundingBoxAscent,
        marked: parent.closest('mark') !== null,
      });
    }
  }
  if (words.length === 0) return null;

  const snap = (value: number) => Math.floor(value * density) / density;
  const x = snap(Math.min(...words.map((word) => word.left)) - ROOM);
  const y = snap(Math.min(...words.map((word) => word.top)) - ROOM);
  const columns = Math.ceil(
    (Math.max(...words.map((word) => word.right)) + ROOM - x) * density,
  );
  const rows = Math.ceil(
    (Math.max(...words.map((word) => word.bottom)) + ROOM - y) * density,
  );
  context.canvas.width = columns;
  context.canvas.height = rows;
  context.scale(density, density);
  context.textBaseline = 'alphabetic';
  for (const word of words) {
    context.font = word.font;
    context.letterSpacing = word.tracking === 'normal' ? '0px' : word.tracking;
    context.fillStyle = word.marked ? '#0f0' : '#f00';
    context.fillText(word.text, word.left - x, word.top - y + word.ascent);
  }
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
      if (data[i * 4 + 1] > data[i * 4]) pixels[i * 2 + 1] = cover;
      if (cover < 60) continue;
      if (column < lefts[row]) lefts[row] = column;
      rights[row] = column;
      if (row < first) first = row;
      last = row;
    }

  const marked: Ink['marked'] = [];
  for (const word of words) {
    if (!word.marked) continue;
    const line = marked.at(-1);
    if (line && Math.abs(line.top - word.top) < 4) line.right = word.right;
    else marked.push({ ...word });
  }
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
  const end = words[words.length - 1];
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
    ink(top, bottom) {
      let left = columns;
      let right = -1;
      const from = Math.max(0, Math.floor((top - y) * density));
      const to = Math.min(rows, Math.ceil((bottom - y) * density));
      for (let row = from; row < to; row++) {
        left = Math.min(left, lefts[row]);
        right = Math.max(right, rights[row]);
      }
      return right < 0 ? null : [x + left / density, x + right / density];
    },
    end: {
      x: end.right + Math.min(30, Math.max(9, end.size * 0.34)),
      // Mid-letter after a line of text, on the baseline after big letters, like a full stop.
      y: end.top + end.ascent - Math.min(end.size * 0.24, 9),
    },
    size: Math.max(...words.map((word) => word.size)),
    baseline: end.top + end.ascent,
    lines,
    marked,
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
