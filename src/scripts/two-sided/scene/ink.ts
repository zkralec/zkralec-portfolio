import {
  CanvasTexture,
  LinearMipmapLinearFilter,
  RedFormat,
  type Texture,
} from 'three';

/**
 * A sheet of printing, black on white like the page, and in the page while it is drawn on: only there does
 * a canvas smooth its letters the way the page does, so the print weighs as much as the text.
 */
function sheet(
  width: number,
  height: number,
  scale: number,
  draw: (context: CanvasRenderingContext2D) => void,
): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d', { alpha: false })!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.scale(scale, scale);
  context.fillStyle = '#000';
  document.body.append(canvas);
  draw(context);
  canvas.remove();
  const texture = new CanvasTexture(canvas);
  texture.format = RedFormat;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  return texture;
}

/**
 * What the browser has put on each line of a text, and where. Safari rounds the box of a part of a line,
 * so a line is taken as a whole.
 */
function* linesOf(text: Text, asTyped: boolean) {
  const range = document.createRange();
  let from = 0;
  while (from < text.length) {
    range.setStart(text, from);
    let to = from + 1;
    for (let beyond = text.length + 1; beyond - to > 1;) {
      const middle = (to + beyond) >> 1;
      range.setEnd(text, middle);
      if (range.getClientRects().length > 1) beyond = middle;
      else to = middle;
    }
    range.setEnd(text, to);
    const box = range.getClientRects()[0];
    let words = text.data.slice(from, to).trimEnd();
    if (box && words) {
      if (!asTyped) {
        // A space in front is only there if other words come before it.
        range.setEnd(text, from + words.search(/\S/));
        const spaced = range.getClientRects()[0]?.width > 0;
        words = words.replace(/\s+/g, ' ');
        if (!spaced) words = words.trimStart();
      }
      yield { words, box };
    }
    from = to;
  }
}

/**
 * The words of a side as the page has them, in the same places: the browser lays them out, and each line
 * is drawn where it is. The solid carries this print while it turns, where parts can stand in front of
 * it; the real text is there as soon as it is flat.
 */
export function print(face: HTMLElement, scale: number): Texture {
  const { left, top, width, height } = face.getBoundingClientRect();
  return sheet(width, height, scale, (context) => {
    context.textBaseline = 'alphabetic';
    const texts = document.createTreeWalker(
      face,
      NodeFilter.SHOW_TEXT,
      (node) =>
        node.parentElement!.closest('[data-moves]')
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    );
    while (texts.nextNode()) {
      const text = texts.currentNode as Text;
      const style = getComputedStyle(text.parentElement!);
      if (style.getPropertyValue('--shown').trim() === '0') continue;
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      context.letterSpacing =
        style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
      // Gray ink is thinner ink.
      const [red] = style.color.match(/[\d.]+/g)!.map(Number);
      context.globalAlpha = red > 60 && red < 160 ? 0.74 : 1;
      const { fontBoundingBoxAscent, fontBoundingBoxDescent } =
        context.measureText('x');
      const linked = red < 60 && text.parentElement!.closest('a');
      const asTyped = style.whiteSpace.startsWith('pre');
      for (const { words, box } of linesOf(text, asTyped)) {
        const x = box.left - left;
        const base =
          box.top -
          top +
          (box.height + fontBoundingBoxAscent - fontBoundingBoxDescent) / 2;
        context.fillText(words, x, base);
        if (linked)
          context.fillRect(
            x,
            base + 0.2 * parseFloat(style.fontSize),
            box.width,
            1,
          );
      }
    }
  });
}

/** The numbers 1 to 6 in a row, the 6 with a line under it, for a wheel that turns them over. */
export function digits(
  count: number,
  size: number,
  scale: number,
  font: string,
) {
  return sheet(size * count, size, scale, (context) => {
    context.font = `800 ${size * 0.57}px ${font}`;
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';
    for (let i = 0; i < count; i++) {
      const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } =
        context.measureText(String(i + 1));
      const six = i === 5;
      const base = size / 2 + (up - down) / 2 - (six ? size * 0.05 : 0);
      context.fillText(String(i + 1), (i + 0.5) * size, base);
      if (six)
        context.fillRect(
          (i + 0.345) * size,
          base + size * 0.08,
          size * 0.31,
          size * 0.052,
        );
    }
  });
}
