// Draws the /lab/archive figures on canvas 2D. Lines are composited into an ImageData buffer at
// --particle-line-alpha, oldest first, the way the browser paints alpha over graphite; stars go on
// top as filled circles. Every color and size is read from the design tokens. Nothing moves, so
// reduced motion changes nothing. A canvas draws when it nears the viewport, and again if its
// width changes.
import {
  fromRows,
  layouts,
  makeParticles,
  starScale,
  type Layout,
  type LayoutName,
  type Row,
} from '../lib/archive';

type View = 'all' | 'latest' | 'largest';
type Rgb = [number, number, number];

const source = document.getElementById('archive-data');
const canvases = [
  ...document.querySelectorAll<HTMLCanvasElement>('canvas[data-layout]'),
];

if (source?.textContent && canvases.length) {
  const archive = fromRows(JSON.parse(source.textContent) as Row[]);
  const particles = makeParticles(archive);
  const scale = starScale(archive);
  const placed = new Map<LayoutName, Layout>();
  const layoutOf = (name: LayoutName) => {
    let layout = placed.get(name);
    if (!layout) placed.set(name, (layout = layouts[name](archive, particles)));
    return layout;
  };

  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  const rgb = (name: string): Rgb => {
    const hex = token(name).replace('#', '');
    return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
  };
  const canvasColor = rgb('--color-canvas');
  const familyColors = [0, 25, 50, 75, 100].map((stop) =>
    rgb(`--color-ramp-${stop}`),
  );
  const context = rgb('--color-rule');
  const privateStar = token('--color-particle-private');
  const lineAlpha = parseFloat(token('--particle-line-alpha'));
  const lineSize = parseFloat(token('--particle-line-size'));
  const starSize = parseFloat(token('--particle-star-size'));
  const css = (color: Rgb) => `rgb(${color.join(' ')})`;

  const shows = (view: View, commitIndex: number) => {
    const commit = archive.commits[commitIndex];
    if (view === 'latest') return commit.year === archive.lastYear;
    if (view === 'largest') return commit.repo === archive.largest.index;
    return true;
  };

  const drawnWidth = new WeakMap<HTMLCanvasElement, number>();

  function draw(canvas: HTMLCanvasElement) {
    const width = canvas.clientWidth;
    if (!width || drawnWidth.get(canvas) === width) return;
    drawnWidth.set(canvas, width);
    const view = canvas.dataset.view as View;
    const layout = layoutOf(canvas.dataset.layout as LayoutName);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.round(width * ratio);
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const image = ctx.createImageData(size, size);
    const pixels = image.data;
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = canvasColor[0];
      pixels[i + 1] = canvasColor[1];
      pixels[i + 2] = canvasColor[2];
      pixels[i + 3] = 255;
    }
    const half = size / 2;
    const dot = Math.max(1, Math.round(lineSize * ratio));
    const lit = archive.commits.map((_, c) => shows(view, c));
    for (let p = 0; p < particles.count; p++) {
      const color = lit[particles.commit[p]]
        ? familyColors[particles.family[p]]
        : context;
      const x0 = Math.floor(half + layout.lines[p * 2] * half - dot / 2);
      const y0 = Math.floor(half + layout.lines[p * 2 + 1] * half - dot / 2);
      for (let y = Math.max(0, y0); y < Math.min(size, y0 + dot); y++)
        for (let x = Math.max(0, x0); x < Math.min(size, x0 + dot); x++) {
          const i = (y * size + x) * 4;
          pixels[i] += (color[0] - pixels[i]) * lineAlpha;
          pixels[i + 1] += (color[1] - pixels[i + 1]) * lineAlpha;
          pixels[i + 2] += (color[2] - pixels[i + 2]) * lineAlpha;
        }
    }
    ctx.putImageData(image, 0, 0);

    archive.commits.forEach((commit, c) => {
      if (!lit[c]) return;
      const diameter =
        (lineSize + (starSize - lineSize) * scale(commit)) * ratio;
      ctx.fillStyle = commit.private
        ? privateStar
        : css(familyColors[commit.family]);
      ctx.beginPath();
      ctx.arc(
        half + layout.stars[c * 2] * half,
        half + layout.stars[c * 2 + 1] * half,
        diameter / 2,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    });
    canvas.dataset.state = 'drawn';
  }

  // One canvas per task, so a long draw never blocks input for long.
  const queue = new Set<HTMLCanvasElement>();
  let scheduled = false;
  const schedule = (canvas: HTMLCanvasElement) => {
    queue.add(canvas);
    if (scheduled) return;
    scheduled = true;
    setTimeout(function next() {
      const [canvas] = queue;
      if (!canvas) return void (scheduled = false);
      queue.delete(canvas);
      draw(canvas);
      setTimeout(next);
    });
  };

  const near = new Set<Element>();
  const visibility = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          near.add(entry.target);
          schedule(entry.target as HTMLCanvasElement);
        } else near.delete(entry.target);
      }
    },
    { rootMargin: '100% 0px' },
  );
  const resizing = new ResizeObserver((entries) => {
    for (const entry of entries)
      if (near.has(entry.target)) schedule(entry.target as HTMLCanvasElement);
  });
  for (const canvas of canvases) {
    visibility.observe(canvas);
    resizing.observe(canvas);
  }
}
