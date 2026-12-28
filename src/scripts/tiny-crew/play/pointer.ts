/** The visitor's hand in a set: it points, asks, knocks letters over and drags them about. */
import { Vector3 } from 'three';
import type { Letter } from './letters';
import type { Found, Place } from './place';
import type { Player } from './player';

/** A press that moves less than this many pixels is a click. */
const SLACK = 7;
/** How hard a letter can be pulled, in parts of its weight: it tips and slides, but nobody lifts it. */
const PULL = 0.94;
/** A finger covers more than a pointer. */
const FINGER = 10;
/** Milliseconds after which a page that was scrolling counts as still. */
const REST = 160;

export class Pointer {
  /** Something was asked what it is doing, or nothing was. */
  onAsk: (found: Found | null) => void = () => undefined;
  /** Something was tried while everything stands still. */
  onHeld: (found: Found) => void = () => undefined;
  private press: { id: number; x: number; y: number; found: Found | null; touch: boolean } | null = null; // prettier-ignore
  private drag: { letter: Letter; depth: number } | null = null;
  private hover: { x: number; y: number } | null = null;
  /** When the page last scrolled: a finger that stops it does not mean the letter below. */
  private scrolled = -REST;
  private stop = new AbortController();

  constructor(
    private place: Place,
    private player: Player,
    private canvas: HTMLCanvasElement,
    area: HTMLElement,
  ) {
    const { signal } = this.stop;
    const on = <K extends keyof HTMLElementEventMap>(
      node: HTMLElement,
      type: K,
      run: (event: HTMLElementEventMap[K]) => void,
    ) =>
      // prettier-ignore
      node.addEventListener(type, run, { signal, passive: true });
    addEventListener('scroll', () => (this.scrolled = performance.now()), { signal, passive: true }); // prettier-ignore
    on(area, 'pointermove', (event) => this.move(event));
    on(area, 'pointerleave', () => {
      this.hover = null;
      place.pointer.still = Math.max(place.pointer.still, 4);
    });
    on(canvas, 'pointerdown', (event) => this.down(event));
    on(canvas, 'pointerup', (event) => this.up(event));
    // The browser took the finger over, to scroll.
    on(canvas, 'pointercancel', () => this.drop());
    on(canvas, 'lostpointercapture', () => this.drop());
  }

  private down(event: PointerEvent): void {
    if (event.button !== 0 || !event.isPrimary) return;
    const [x, y] = this.player.at(event);
    const touch = event.pointerType === 'touch';
    if (touch && performance.now() - this.scrolled < REST) return;
    this.press = { id: event.pointerId, x: event.clientX, y: event.clientY, touch, found: this.place.find(x, y, touch ? FINGER : 0) }; // prettier-ignore
    if (!touch) this.canvas.setPointerCapture(event.pointerId);
    this.place.move(x, y);
  }

  private move(event: PointerEvent): void {
    const { place, press } = this;
    const [x, y] = this.player.at(event);
    place.move(x, y);
    if (event.pointerType !== 'touch') this.hover = { x, y };
    if (!press || press.id !== event.pointerId) return;
    if (this.drag) {
      this.pull(x, y);
      return;
    }
    const [dx, dy] = [event.clientX - press.x, event.clientY - press.y];
    // A finger that starts up or down scrolls the page.
    if (press.touch && Math.abs(dy) > Math.abs(dx)) return;
    const far = Math.hypot(dx, dy);
    if (far < SLACK || press.found?.kind !== 'letter' || press.found.letter.far || this.player.paused) return; // prettier-ignore
    const { letter, at } = press.found;
    const { body } = letter;
    body.held = false;
    body.wake();
    const from = at.clone().sub(body.at).applyQuaternion(body.turn.clone().invert()); // prettier-ignore
    body.tow = { from, to: at.clone(), strength: PULL };
    letter.grabbed = true;
    this.drag = { letter, depth: at.z };
    this.pull(x, y);
  }

  /** Towards the pointer, and the farther the more into the picture, where there is room to fall. */
  private pull(x: number, y: number): void {
    const { place, press, drag } = this;
    const { body, placed } = drag!.letter;
    const { tow } = body;
    if (!tow || !press) return;
    const start = this.player.at({ clientX: press.x, clientY: press.y });
    const { lens, quays } = place.site;
    const { origin, grow } = quays[placed.line]!;
    const depth = origin.z + drag!.depth * grow;
    const scale = lens.scale(depth) * grow;
    const [right, down] = [(x - start[0]) / scale, (y - start[1]) / scale];
    // Pulled down, the top can only go one way: back, as it does on the page when the letter falls.
    const back = Math.hypot(right, down) * 0.5 + Math.max(0, down) * 1.1;
    tow.to
      .copy(lens.point(x, y, depth))
      .sub(origin)
      .divideScalar(grow);
    tow.to.y = Math.max(tow.to.y + Math.max(0, down) * 0.7, 0.05);
    tow.to.z -= Math.min(1.7, back);
  }

  private up(event: PointerEvent): void {
    const { press, drag } = this;
    if (!press || press.id !== event.pointerId) return;
    if (drag) {
      this.drop();
      return;
    }
    this.press = null;
    const far = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (far > SLACK + (press.touch ? 5 : 0)) return;
    const { found } = press;
    if (this.player.paused && found?.kind === 'letter') {
      this.onHeld(found);
      return;
    }
    if (found?.kind === 'letter') {
      if (found.letter.far) found.letter.blink();
      else found.letter.shove(found.at);
    }
    this.onAsk(found?.kind === 'letter' ? null : found);
    if (found?.kind === 'worker') {
      const { worker } = found;
      worker.hand.jolt(0.45);
      worker.notice(1.8, 0);
    }
  }

  private drop(): void {
    this.press = null;
    if (!this.drag) return;
    this.drag.letter.body.tow = null;
    this.drag.letter.grabbed = false;
    this.drag = null;
  }

  /** Once a frame: what the pointer is over, now that things have moved. */
  tick(): void {
    const { place, canvas, hover, drag } = this;
    const found = hover && !drag ? place.find(hover.x, hover.y) : null;
    place.mark(found);
    const cursor = drag ? 'grabbing' : found?.kind === 'letter' ? 'grab' : found ? 'pointer' : ''; // prettier-ignore
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
  }

  dispose(): void {
    this.stop.abort();
  }
}

/** Where a letter is struck when nobody points at it: high up, a little off its middle. In its row. */
export function blow({ home, tall }: Letter): Vector3 {
  return new Vector3(home.x + 0.12, tall * 0.72, 0);
}
