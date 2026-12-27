/** Where the page has put its text, in CSS pixels from the top left of the scene. */
export interface Letter {
  char: string;
  /** The letter's origin: left of its advance, on the baseline. */
  x: number;
  baseline: number;
  size: number;
  line: number;
}
export interface Page {
  view: 'hero' | 'gate';
  headline: 'when' | 'work';
  width: number;
  height: number;
  ratio: number;
  letters: Letter[];
  box: (selector: string) => DOMRect;
}

export function measure(view: Page['view'], headline: Page['headline']): Page {
  const set = document.querySelector<HTMLElement>('.set')!;
  const heading = document.querySelector('h1')!;
  const origin = set.getBoundingClientRect();
  const style = getComputedStyle(heading);
  const size = parseFloat(style.fontSize);
  // The baseline: an empty inline block sits on it.
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `${size}px ${style.fontFamily}`;
  const { fontBoundingBoxAscent } = context.measureText('I');
  const letters: Letter[] = [];
  const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const tops: number[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? '';
    for (let i = 0; i < text.length; i++) {
      if (!text[i]!.trim()) continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rect = range.getBoundingClientRect();
      if (!rect.width) continue; // The other headline, which is not shown
      let line = tops.findIndex((top) => Math.abs(top - rect.top) < 4);
      if (line < 0) line = tops.push(rect.top) - 1;
      letters.push({
        char: text[i]!,
        x: rect.left - origin.left,
        baseline: rect.top - origin.top + fontBoundingBoxAscent,
        size,
        line,
      });
    }
  }
  return {
    view,
    headline,
    width: set.clientWidth,
    height: set.clientHeight,
    ratio: Math.min(window.devicePixelRatio, 2),
    letters,
    box: (selector) => {
      const rect = document.querySelector(selector)!.getBoundingClientRect();
      return new DOMRect(
        rect.left - origin.left,
        rect.top - origin.top,
        rect.width,
        rect.height,
      );
    },
  };
}
