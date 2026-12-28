/** Springs and small helpers. Everything that moves here follows a spring, so it can always change its mind. */
import { Vector3 } from 'three';

export const TAU = Math.PI * 2;
export const clamp = (x: number, low = 0, high = 1): number =>
  Math.min(high, Math.max(low, x));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** The same angle, within half a turn of zero. */
export const wrap = (angle: number): number =>
  angle - TAU * Math.floor((angle + Math.PI) / TAU);
/** Moves a towards b by at most `step`. */
export const toward = (a: number, b: number, step: number): number =>
  a + clamp(b - a, -step, step);

/** Lets the page draw a frame. Between two long steps, so that it never stands still for both of them. */
export const breath = (): Promise<void> =>
  new Promise((done) => requestAnimationFrame(() => setTimeout(done)));

/** Repeatable chance: the crew's day is different every time, but never by accident. */
export class Chance {
  constructor(private seed = 7) {}
  next(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }
  between(a: number, b: number): number {
    return mix(a, b, this.next());
  }
  pick<T>(from: readonly T[]): T {
    return from[Math.floor(this.next() * from.length)]!;
  }
}

/**
 * A damped spring, solved so that no step is too long for it. `speed` is how often it would swing in a
 * second; `drag` is 1 where it just does not overshoot, less where it does.
 */
export class Spring {
  v = 0;
  constructor(public x = 0) {}
  step(goal: number, speed: number, drag: number, dt: number): number {
    const w = speed * TAU;
    const a = 1 + 2 * dt * drag * w;
    const b = dt * w * w;
    const d = 1 / (a + dt * b);
    const x = (a * this.x + dt * this.v + dt * b * goal) * d;
    this.v = (this.v + b * (goal - this.x)) * d;
    return (this.x = x);
  }
  set(x: number): void {
    this.x = x;
    this.v = 0;
  }
}

/** The same in three directions. */
export class Spring3 {
  readonly v = new Vector3();
  constructor(readonly x = new Vector3()) {}
  step(goal: Vector3, speed: number, drag: number, dt: number): Vector3 {
    const { x, v } = this;
    const w = speed * TAU;
    const a = 1 + 2 * dt * drag * w;
    const b = dt * w * w;
    const d = 1 / (a + dt * b);
    for (const k of ['x', 'y', 'z'] as const) {
      const next = (a * x[k] + dt * v[k] + dt * b * goal[k]) * d;
      v[k] = (v[k] + b * (goal[k] - x[k])) * d;
      x[k] = next;
    }
    return x;
  }
  set(x: Vector3): void {
    this.x.copy(x);
    this.v.set(0, 0, 0);
  }
}
