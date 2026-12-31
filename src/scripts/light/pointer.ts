/** The pointer in page px. Its speed is what pushes particles aside and plucks rows. */
import { view } from './view';

export const pointer = {
  x: -9999,
  y: -9999,
  vx: 0,
  vy: 0,
  /** 0 to 1: how much it's there. */
  on: 0,
  /** Up to 1.3: how fast it has been going. */
  push: 0,
  /** The last press was a finger's. Its click doesn't tell: Safari says that every one is a mouse's. */
  touch: false,
};
let seen = false;
let wasX = -9999;
let wasY = -9999;
let nowX = -9999;
let nowY = -9999;
const pluck = { shift: 0, speed: 0 };

export function watchPointer() {
  addEventListener(
    'pointermove',
    (event) => {
      nowX = event.clientX;
      nowY = event.clientY;
      seen = true;
    },
    { passive: true },
  );
  addEventListener(
    'pointerdown',
    ({ pointerType }) => {
      pointer.touch = pointerType !== 'mouse';
    },
    { passive: true, capture: true },
  );
  const leave = () => {
    seen = false;
  };
  document.addEventListener('pointerleave', leave);
  addEventListener('pointercancel', leave);
  addEventListener('pointerup', (event) => {
    if (event.pointerType !== 'mouse') leave();
  });
  // Two fingers have zoomed in, or back out (light.css).
  const { visualViewport: seenPart } = window;
  seenPart?.addEventListener('resize', () => {
    document.documentElement.toggleAttribute(
      'data-zoomed',
      seenPart.scale > 1.01,
    );
  });
}

/** Follows it for a frame. Returns how far the rows under it are plucked sideways. */
export function followPointer(dt: number, still: boolean) {
  const smooth = 1 - Math.exp(-dt * 22);
  const jumped = wasX < -999;
  pointer.vx += ((jumped ? 0 : (nowX - wasX) / dt) - pointer.vx) * smooth;
  pointer.vy += ((jumped ? 0 : (nowY - wasY) / dt) - pointer.vy) * smooth;
  wasX = nowX;
  wasY = nowY;
  pointer.x = nowX + scrollX;
  pointer.y = nowY + view.scroll;
  const fast = Math.min(1.3, Math.hypot(pointer.vx, pointer.vy) / 420);
  pointer.push +=
    (fast - pointer.push) *
    (1 - Math.exp(-dt * (fast > pointer.push ? 24 : 2.6)));
  pointer.on += ((seen && !still ? 1 : 0) - pointer.on) * smooth;
  pluck.speed +=
    (pointer.vx * pointer.on * 9 - pluck.shift * 520 - pluck.speed * 13) * dt;
  pluck.shift += pluck.speed * dt;
  return Math.max(-15, Math.min(15, pluck.shift));
}
