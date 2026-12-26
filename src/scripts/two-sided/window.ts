import {
  eyeOn,
  type Design,
  type Eye,
  type Matrix,
} from '../../lib/two-sided-lens';
import { windowOf, type Plan, type Sorting } from '../../lib/two-sided-sorter';
import { clear, cut, style } from './sheet';

/**
 * The words in the window of Ticket Triage's front, and the question that comes out of it. The tickets are
 * under the front's surface: what the eye sees of them is a little smaller and a little off, and the
 * window's own edges cover them earlier.
 */
export class TicketWindow {
  private readonly pane: HTMLElement;
  private readonly reel: HTMLElement;
  private readonly asked: HTMLElement;
  private readonly ways: HTMLElement[];

  constructor(front: HTMLElement) {
    this.pane = front.querySelector('[data-pane]')!;
    this.reel = front.querySelector('[data-reel]')!;
    this.asked = front.querySelector('[data-asked]')!;
    this.ways = [...front.querySelectorAll<HTMLElement>('[data-ways]')];
  }

  show(
    { shown, asks }: Sorting,
    plan: Plan,
    { design, unit }: { design: Design; unit: number },
    slab: Matrix,
    seenBy: Eye,
  ) {
    const { width, height, thickness } = design;
    const opening = windowOf(plan, design);
    const eye = eyeOn(slab, seenBy, 'front', thickness);
    const scale = eye.distance / (eye.distance + opening.deep);
    const across = (eye.x + width / 2 - opening.x) * (1 - scale);
    const down = (height / 2 - opening.y - eye.y) * (1 - scale);
    const [spareX, spareY] = opening.size.map(
      (length) => (length * (1 - scale)) / 2,
    );
    const px = (value: number) => Math.max(0, value * unit);
    cut(this.pane, [
      px(spareY + down),
      px(spareX - across),
      px(spareY - down),
      px(spareX + across),
    ]);
    const [x, y] = opening.next.map((length) => shown * length * scale);
    style(
      this.reel,
      'transform',
      `translate(${((across - x) * unit).toFixed(2)}px, ${((down - y) * unit).toFixed(2)}px) scale(${scale.toFixed(5)})`,
    );

    const [slip, high] = plan.slip;
    const out = Math.max(0, asks * (high + 8) - 8);
    style(this.asked, 'visibility', out > 0 ? 'inherit' : 'hidden');
    if (out > 0) {
      style(
        this.asked,
        'transform',
        `translateY(${((out - high) * unit).toFixed(2)}px)`,
      );
      cut(this.asked, [(high - out) * unit, 0, 0]);
    }
    // The slip lies on the printed ways to the teams, so they are cut out where it is.
    const from = 50 + opening.size[1] / 16;
    const [a, b, c, d] = [
      50 - slip / 16,
      50 + slip / 16,
      from,
      from + out / 8,
    ].map((part) => `${part.toFixed(3)}%`);
    for (const way of this.ways)
      style(
        way,
        'clip-path',
        out > 0
          ? `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${a} ${c}, ${a} ${d}, ${b} ${d}, ${b} ${c}, ${a} ${c})`
          : 'none',
      );
  }

  clear() {
    for (const element of [this.pane, this.reel, this.asked, ...this.ways])
      clear(element);
  }
}
