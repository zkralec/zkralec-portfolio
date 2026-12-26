/**
 * Turning a slab by hand: a mouse takes it by the tab or by a corner, a finger by a swipe anywhere on it.
 * Vertical swipes stay the browser's own, for scrolling (touch-action in the CSS).
 */
export interface Hold {
  /** px from the slab's middle to where it was taken. */
  from: number;
  /** How far the hand has gone since then, in px to the right. */
  moved: number;
}

interface Hand {
  /** px from the middle of the slab. */
  middle(): number;
  /** Is there anything to take hold of here? A mouse shows it before it is pressed. */
  corner(x: number, y: number): boolean;
  take(hold: Hold): void;
  move(hold: Hold): void;
  /** Let go, with the hand's speed in px a second. */
  drop(hold: Hold, speed: number): void;
  hover(near: boolean, x: number): void;
}

const SLOP = 8;

export function listen(main: HTMLElement, hand: Hand) {
  let start: { x: number; y: number; id: number; grip: boolean } | undefined;
  let hold: Hold | undefined;
  let trail: { x: number; time: number }[] = [];
  let quiet = false;

  const near = (event: PointerEvent) =>
    (event.target as Element).closest('[data-turn]') !== null ||
    (!(event.target as Element).closest('a, button') &&
      hand.corner(event.clientX, event.clientY));

  main.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button) return;
    const grip = near(event);
    if (event.pointerType !== 'touch' && !grip) return;
    start = { x: event.clientX, y: event.clientY, id: event.pointerId, grip };
    trail = [];
    // Dragging a corner must not select the text beside it.
    if (
      event.pointerType !== 'touch' &&
      !(event.target as Element).closest('button')
    )
      event.preventDefault();
  });

  main.addEventListener('pointermove', (event) => {
    if (!start) {
      if (event.pointerType !== 'touch') hand.hover(near(event), event.clientX);
      return;
    }
    if (event.pointerId !== start.id) return;
    const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
    if (!hold) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      if (!start.grip && Math.abs(dx) < 1.2 * Math.abs(dy)) {
        start = undefined;
        return;
      }
      if (Math.abs(dx) < SLOP) return;
      // A swipe takes the slab by the side it pulls on, wherever the finger is.
      const from = start.x - hand.middle();
      hold = {
        from: start.grip ? from : -Math.sign(dx) * Math.abs(from),
        moved: 0,
      };
      main.setPointerCapture(event.pointerId);
      hand.take(hold);
    }
    hold.moved = event.clientX - start.x;
    trail.push({ x: event.clientX, time: event.timeStamp });
    if (trail.length > 6) trail.shift();
    hand.move(hold);
  });

  const end = (event: PointerEvent) => {
    if (!start || event.pointerId !== start.id) return;
    start = undefined;
    if (!hold) return;
    const recent = trail.filter(({ time }) => event.timeStamp - time < 90);
    const first = recent[0];
    const last = recent.at(-1);
    const speed =
      first && last && last.time > first.time
        ? ((last.x - first.x) / (last.time - first.time)) * 1000
        : 0;
    hand.drop(hold, speed);
    hold = undefined;
    // The click that ends a drag is not a click.
    quiet = true;
    setTimeout(() => (quiet = false));
  };
  main.addEventListener('pointerup', end);
  main.addEventListener('pointercancel', end);
  main.addEventListener('pointerleave', () => {
    if (!start) hand.hover(false, 0);
  });
  main.addEventListener(
    'click',
    (event) => {
      if (!quiet) return;
      event.preventDefault();
      event.stopPropagation();
    },
    { capture: true },
  );
  main.addEventListener('dragstart', (event) => {
    if (hold) event.preventDefault();
  });
}
