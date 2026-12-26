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
 * The words of a side as the page has them, in the same places: the browser lays them out, and each one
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
    const range = document.createRange();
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
      for (const { index, 0: word } of text.data.matchAll(/\S+/g)) {
        range.setStart(text, index);
        range.setEnd(text, index + word.length);
        const box = range.getClientRects()[0];
        if (!box) continue;
        const line =
          (box.height + fontBoundingBoxAscent - fontBoundingBoxDescent) / 2;
        const base = box.top - top + line;
        context.fillText(word, box.left - left, base);
        if (text.parentElement!.closest('a') && red < 60)
          context.fillRect(
            box.left - left,
            base + 0.2 * parseFloat(style.fontSize),
            box.width + (text.data[index + word.length] === ' ' ? 4 : 0),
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
