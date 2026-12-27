/** The visitor's hand in the hero: it points, asks, knocks letters over and drags them about. */
import { Vector3 } from 'three';
import type { Found, Hero } from './hero';
import type { Letter } from './letters';
import type { Player } from './player';

/** A press that moves less than this many pixels is a click. */
const SLACK = 7;
/** How hard a letter can be pulled, in parts of its weight: it tips and slides, but nobody lifts it. */
const PULL = 0.94;
/** A finger covers more than a pointer. */
const FINGER = 10;

export class Pointer {
  /** Something was asked what it is doing, or nothing was. */
  onAsk: (found: Found | null) => void = () => undefined;
  /** Something was tried while everything stands still. */
  onHeld: (found: Found) => void = () => undefined;
  private press: { id: number; x: number; y: number; found: Found | null; touch: boolean } | null = null; // prettier-ignore
  private drag: { letter: Letter; depth: number } | null = null;
  private hover: { x: number; y: number } | null = null;
  private stop = new AbortController();

  constructor(
    private hero: Hero,
    private player: Player,
    private canvas: HTMLCanvasElement,
  ) {
    const { signal } = this.stop;
    const on = <K extends keyof HTMLElementEventMap>(
      node: HTMLElement,
      type: K,
      run: (event: HTMLElementEventMap[K]) => void,
    ) =>
      // prettier-ignore
      node.addEventListener(type, run, { signal, passive: true });
    on(player.box, 'pointermove', (event) => this.move(event));
    on(player.box, 'pointerleave', () => {
      this.hover = null;
      hero.pointer.still = Math.max(hero.pointer.still, 4);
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
    this.press = { id: event.pointerId, x: event.clientX, y: event.clientY, touch, found: this.hero.find(x, y, touch ? FINGER : 0) }; // prettier-ignore
    if (!touch) this.canvas.setPointerCapture(event.pointerId);
    this.hero.move(x, y);
  }

  private move(event: PointerEvent): void {
    const { hero, press } = this;
    const [x, y] = this.player.at(event);
    hero.move(x, y);
    if (event.pointerType !== 'touch') this.hover = { x, y };
    if (!press || press.id !== event.pointerId) return;
    if (this.drag) {
      this.pull(x, y);
      return;
    }
    const far = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (far < SLACK || press.found?.kind !== 'letter' || press.found.letter.far || this.player.paused) return; // prettier-ignore
    const { letter, at } = press.found;
    const { body } = letter;
    body.held = false;
    body.wake();
    const from = at.clone().sub(body.at).applyQuaternion(body.turn.clone().invert()); // prettier-ignore
    body.tow = { from, to: at.clone(), strength: PULL };
    hero.yard.grabbed = letter;
    this.drag = { letter, depth: at.z };
    this.pull(x, y);
  }

  /** Towards the pointer, and the farther the more into the picture, where there is room to fall. */
  private pull(x: number, y: number): void {
    const { hero, press, drag } = this;
    const { tow } = drag!.letter.body;
    if (!tow || !press) return;
    const start = this.player.at({ clientX: press.x, clientY: press.y });
    const { lens } = hero.site;
    const scale = lens.scale(drag!.depth);
    const [right, down] = [(x - start[0]) / scale, (y - start[1]) / scale];
    // Pulled down, the top can only go one way: back, as it does on the page when the letter falls.
    const back = Math.hypot(right, down) * 0.5 + Math.max(0, down) * 1.1;
    tow.to.copy(lens.point(x, y, drag!.depth));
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
    this.hero.yard.grabbed = null;
    this.drag = null;
  }

  /** Once a frame: what the pointer is over, now that things have moved. */
  tick(): void {
    const { hero, canvas, hover, drag } = this;
    const found = hover && !drag ? hero.find(hover.x, hover.y) : null;
    hero.mark(found);
    const cursor = drag ? 'grabbing' : found?.kind === 'letter' ? 'grab' : found ? 'pointer' : ''; // prettier-ignore
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
  }

  dispose(): void {
    this.stop.abort();
  }
}

/** Where a letter is struck when nobody points at it: high up, a little off its middle. */
export function blow({ home, tall }: Letter): Vector3 {
  return new Vector3(home.x + 0.12, tall * 0.72, 0);
}
