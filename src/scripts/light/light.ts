/** The light: where it is, how it moves and the trail it leaves. There is only ever one. */
import { along, type Plan } from './path';
import type { Renderer } from './render';
import type { Place } from './rest';
import { within } from './view';

/** What the light is doing. It gets the time since it was last asked, in seconds. */
export type Script = Generator<void, void, number>;

/** Something a plan builds. The clock runs from the first row and keeps going while the rows cool. */
export interface Build {
  plan?: Plan;
  clock: number;
  done: boolean;
}

export const light = {
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  /** Half its width. */
  wide: 4.5,
  /** How fast it works: more than 1 while the visitor is already on the way to the next piece. */
  rate: 1,
};

/** Heads for a place the way something with weight does: it can only change its speed so fast. */
export function steer(goal: Place, dt: number, power = 1) {
  const dx = goal.x - light.x;
  const dy = goal.y - light.y;
  const far = Math.hypot(dx, dy);
  const speed = Math.min(far * 17, Math.sqrt(2 * 15000 * power * far));
  const wantX = far > 0 ? (dx / far) * speed : 0;
  const wantY = far > 0 ? (dy / far) * speed : 0;
  let ax = wantX - light.vx;
  let ay = wantY - light.vy;
  const change = Math.hypot(ax, ay);
  const most = 26000 * power * dt;
  if (change > most) {
    ax *= most / change;
    ay *= most / change;
  }
  light.vx += ax;
  light.vy += ay;
  light.x += light.vx * dt;
  light.y += light.vy * dt;
  // However fast the page goes by, the edge of the screen takes the light along.
  const inside = within(light);
  if (inside.x !== light.x) light.vx = 0;
  if (inside.y > light.y) light.vy = Math.max(light.vy, 0);
  if (inside.y < light.y) light.vy = Math.min(light.vy, 0);
  light.x = inside.x;
  light.y = inside.y;
  return Math.hypot(goal.x - light.x, goal.y - light.y);
}

export function* goTo(goal: () => Place, near = 16, power = 1.45): Script {
  for (let spent = 0; spent < 1.6;) {
    const dt = yield;
    spent += dt;
    if (steer(goal(), dt, light.rate * power) < near) return;
  }
}

export function* wait(seconds: number): Script {
  for (let spent = 0; spent < seconds;) {
    spent += yield;
    Object.assign(light, within(light));
  }
}

/** Goes along a plan's rows. Those below the fold it lays from along the bottom edge. */
export function* follow(path: Plan, item: { clock: number }): Script {
  const spot: [number, number] = [0, 0];
  along(path, item.clock, spot);
  const begun = item.clock;
  const start = within({ x: spot[0], y: spot[1] });
  const offX = light.x - start.x;
  const offY = light.y - start.y;
  while (item.clock < path.seconds) {
    const dt = yield;
    item.clock += dt * light.rate;
    along(path, item.clock, spot);
    const off = Math.max(0, 1 - (item.clock - begun) / 0.09) ** 2;
    const on = within({ x: spot[0], y: spot[1] });
    const { x, y } = within({ x: on.x + offX * off, y: on.y + offY * off });
    light.vx = (x - light.x) / dt;
    light.vy = (y - light.y) / dt;
    light.x = x;
    light.y = y;
  }
  light.vx = light.vy = 0;
}

/** Where a build starts. */
export function entry(path: Plan | undefined): Place {
  const [first] = path?.passes ?? [];
  return first ? { x: first.from, y: first.y } : { x: light.x, y: light.y };
}

export function* build(item: Build, power?: number): Script {
  const { plan } = item;
  if (!plan) return;
  yield* goTo(() => within(entry(plan)), 16, power);
  item.clock = 0;
  yield* follow(plan, item);
  item.done = true;
}

// ------------------------------------------------------------------------------------- The trail
const TRAIL = 72;
const trail = new Float32Array(TRAIL * 2);
let newest = 0;

export function leaveTrail() {
  newest = (newest + 1) % TRAIL;
  trail[newest * 2] = light.x;
  trail[newest * 2 + 1] = light.y;
}

/** Without a trail: at the start, and with reduced motion. */
export function gatherTrail() {
  for (let i = 0; i < TRAIL; i++) trail.set([light.x, light.y], i * 2);
}

export function drawTrail(renderer: Renderer) {
  for (let i = 0; i < TRAIL - 1; i++) {
    const a = ((newest - i + TRAIL) % TRAIL) * 2;
    const b = ((newest - i - 1 + TRAIL) % TRAIL) * 2;
    const old = i / TRAIL;
    const older = (i + 1) / TRAIL;
    renderer.stroke(
      trail[a],
      trail[a + 1],
      trail[b],
      trail[b + 1],
      0.4 + light.wide * 0.72 * (1 - old) ** 1.5,
      0.4 + light.wide * 0.72 * (1 - older) ** 1.5,
      (1 - old) ** 2.2,
      (1 - older) ** 2.2,
    );
  }
}
