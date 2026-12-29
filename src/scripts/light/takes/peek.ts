/**
 * CMMC audit program, "they peek". The computers that need attention put their heads out of the stack and look
 * at the light, wherever it goes. Each has a temper of its own. Tap one and the light gives it a pat, after
 * which it's happy and goes back in. A while later the next check finds others: it runs every weekday.
 *
 * A head is made of rows like everything else. Its eyes are where two of the rows leave a gap.
 */
import type { Stage } from '../director';
import { build, goTo, light, wait, type Script } from '../light';
import { find } from '../piece';
import { pointer } from '../pointer';
import type { Renderer } from '../render';
import type { Place } from '../rest';
import { view, within } from '../view';
import { COMPUTERS, createFleet } from './fleet';

type Temper = 'eager' | 'shy' | 'sleepy' | 'proud';
interface Head {
  row: number;
  temper: Temper;
  /** 0 to 1: how far it's out, and its speed. Hidden: it ducked until then. */
  out: number;
  speed: number;
  hidden: number;
  /** 0 to 1: how far its eyes are open, and closed because it's happy. */
  eyes: number;
  happy: number;
  /** Where it looks, -1 to 1 each way, and how far its neck bends. */
  lookX: number;
  lookY: number;
  bend: number;
  blinks: number;
  /** 1 when it has just been patted, back to 0 as the head springs back. */
  squash: number;
  /** The light has been by, and it's done here. */
  awake: boolean;
  done: boolean;
}

const FIRST: [row: number, temper: Temper][] = [
  [12, 'eager'],
  [36, 'shy'],
  [61, 'proud'],
  [84, 'sleepy'],
];
const PEACE = 5;
/** A head's rows, from the top: how wide each is, as a share of the widest, and half of that in px. */
const SHAPE = [0.62, 0.88, 1, 1, 1, 0.9, 0.66];
const HALF = 20;

export function createPeek(renderer: Renderer, stage: Stage) {
  const base = createFleet(renderer, { out: [62, 78] });
  const { made, rows, fleet, check, right, middle } = base;
  const plain = { ...made };
  const reach = find<HTMLButtonElement>("[data-reach='peek']");
  const status = find('[data-status]');

  let heads: Head[] = [];
  let clock = 0;
  let peace = 0;
  let focused = false;
  let beside: number | null = null;
  /** Everything about a head is this many times its size on a big screen. */
  let size = 1;

  const appear = (list: [number, Temper][]) => {
    for (const row of rows) row.open = false;
    heads = list.map(([row, temper], i) => {
      rows[row].open = true;
      return {
        row,
        temper,
        out: 0,
        speed: 0,
        hidden: 0,
        eyes: 0,
        happy: 0,
        lookX: 0,
        lookY: 0,
        bend: 0,
        blinks: 1.2 + i * 0.7,
        squash: 0,
        awake: false,
        done: false,
      };
    });
  };
  const waiting = () => heads.filter(({ done }) => !done);
  /** The middle of a head. In the stack it's just behind the edge. */
  function place({ row, out, bend, temper }: Head): Place {
    const far = temper === 'eager' ? 1.18 : 1;
    const behind = -HALF * 1.1 * size;
    return {
      x: right() + behind + ((base.out() - HALF * size) * far - behind) * out,
      y: middle(row) + bend * 9 * size * Math.min(1, out),
    };
  }

  function live(head: Head, dt: number) {
    const { x, y } = place(head);
    const dx = light.x - x;
    const dy = light.y - y;
    const far = Math.hypot(dx, dy);
    const fast = Math.hypot(light.vx, light.vy);
    const own = clock + head.row;
    // The shy one ducks when the light comes at it fast, and takes its time to come back.
    if (head.temper === 'shy' && far < 130 && fast > 420 && !head.done)
      head.hidden = clock + 1.3;
    const ducks = head.hidden > clock;
    const wants = !head.awake || head.done ? 0 : ducks ? 0.36 : 1;
    const spring = head.temper === 'sleepy' ? 60 : 210;
    const calm = head.temper === 'sleepy' ? 11 : 13;
    head.speed += (spring * (wants - head.out) - calm * head.speed) * dt;
    head.out = Math.max(0, head.out + head.speed * dt);

    const near = Math.max(0, 1 - far / 190);
    // The sleepy one only opens its eyes for a light that's close.
    const tired = head.temper === 'sleepy' ? 0.34 + 0.66 * near : 1;
    head.blinks -= dt;
    if (head.blinks < -0.13)
      head.blinks =
        head.temper === 'sleepy' ? 1.2 : 1.6 + ((own * 7.3) % 1) * 3.4;
    const blink = head.blinks < 0 ? 0 : 1;
    const open = head.out > 0.55 || ducks ? tired * blink : 0;
    head.eyes += (open - head.eyes) * (1 - Math.exp(-dt * 34));
    // The proud one looks the other way while the light is close, with a glance now and then.
    const away =
      head.temper === 'proud' && far < 120 && (own * 0.4) % 1 > 0.22 ? -1 : 1;
    const ease = 1 - Math.exp(-dt * (head.temper === 'sleepy' ? 4 : 13));
    const aim = Math.max(far, 40);
    head.lookX += ((dx / aim) * away - head.lookX) * ease;
    head.lookY += ((dy / aim) * away - head.lookY) * ease;
    const leans = head.temper === 'eager' ? 1 : 0.4;
    const nods =
      head.temper === 'sleepy'
        ? Math.sin(own * 1.1) * 0.35 + 0.25
        : head.temper === 'eager' && near > 0
          ? Math.sin(clock * 15) * 0.4 * near
          : 0;
    head.bend += (head.lookY * leans + nods - head.bend) * ease;
    head.squash *= Math.exp(-dt * 7);
    rows[head.row].want = 0;
  }

  /** Draws a head: its neck, then its rows, with gaps for the eyes. */
  function drawHead(head: Head) {
    if (head.out < 0.02) return;
    const { x, y } = place(head);
    // It grows a little on its way out.
    const grown = 0.7 + 0.3 * Math.min(1, head.out * 1.6);
    const pitch = 3.7 * size * grown * (1 - 0.34 * head.squash);
    const half = HALF * size * grown * (1 + 0.2 * head.squash);
    const thick = 1.25 * size;
    const end = right();
    // What's still behind the stack doesn't show.
    const row = (from: number, to: number, at: number) => {
      const start = Math.max(from, end + thick);
      const { shine } = made;
      if (to > start)
        renderer.stroke(start, at, to, at, thick, thick, shine, shine);
    };
    // The neck: the computer's own row, bent towards what it looks at.
    let fromX = end - 2;
    let fromY = middle(head.row);
    for (let i = 1; i <= 6; i++) {
      const u = i / 6;
      const toX = end - 2 + (x - half * 0.7 - end + 2) * u;
      const toY = middle(head.row) + (y - middle(head.row)) * u * u;
      const { shine } = made;
      if (toX > fromX)
        renderer.stroke(fromX, fromY, toX, toY, thick, thick, shine, shine);
      fromX = toX;
      fromY = toY;
    }
    const center = (SHAPE.length - 1) / 2;
    const eyeX = x + head.lookX * 5.8 * size;
    const eyeY = head.lookY * 1.15;
    const apart = 6.4 * size;
    const wide = 3.5 * size;
    SHAPE.forEach((share, i) => {
      const at = y + (i - center) * pitch;
      const reaches = half * share;
      // How far this row is into the eyes, from their middle. A happy eye is one row, further down.
      const off = Math.abs(i - center - eyeY - head.happy * 0.9);
      const tall = head.happy > 0.5 ? 0.5 : 1.35 * head.eyes;
      const gap =
        off < tall ? wide * Math.sqrt(1 - (off / tall) ** 2 * 0.5) : 0;
      if (gap < 0.4) {
        row(x - reaches, x + reaches, at);
        return;
      }
      row(x - reaches, eyeX - apart - gap - thick, at);
      row(eyeX - apart + gap + thick, eyeX + apart - gap - thick, at);
      row(eyeX + apart + gap + thick, x + reaches, at);
    });
  }

  /** The light goes over and pats one on the head. */
  function* pat(head: Head): Script {
    const above = () => {
      const { x, y } = place(head);
      return within({ x: x + 4, y: y - 30 * size });
    };
    yield* goTo(above, 7, 1.5);
    for (let tap = 0; tap < 2; tap++) {
      for (let t = 0; t < 0.2;) {
        const dt = yield;
        t += dt;
        const u = Math.min(1, t / 0.2);
        const { x, y } = above();
        const down = Math.sin(u * Math.PI) * 14 * size;
        light.vx = (x - light.x) / dt;
        light.vy = (y + down - light.y) / dt;
        light.x = x;
        light.y = y + down;
        if (u > 0.4) head.happy = 1;
        if (u > 0.45 && u < 0.6) head.squash = 1;
      }
    }
    light.vx = 60;
    light.vy = -120;
    yield* wait(0.32);
    head.done = true;
    rows[head.row].heat = 0.7;
    lookedAfter(head);
    beside = null;
    peace = 0;
  }
  function lookedAfter(head: Head) {
    rows[head.row].open = false;
    const left = waiting().length;
    status.textContent = left ? `${left} to go` : 'All looked after';
  }
  function* another(): Script {
    const picked: number[] = [];
    while (picked.length < 4) {
      const row = 5 + Math.floor(Math.random() * 90);
      if (picked.every((other) => Math.abs(other - row) > 13)) picked.push(row);
    }
    picked.sort((a, b) => a - b);
    const tempers = FIRST.map(([, temper]) => temper).sort(
      () => Math.random() - 0.5,
    );
    check.done = false;
    check.clock = -1;
    for (const row of rows) row.seen = false;
    appear(picked.map((row, i) => [row, tempers[i]]));
    yield* build(check, 2);
    status.textContent = `${heads.length} to go`;
  }

  /** The one that's meant: with the keyboard the next one down, otherwise the nearest. */
  function meant(at: Place | null) {
    const left = waiting().filter(({ awake }) => awake);
    if (!at) return left[0];
    const far = (head: Head) => {
      const { x, y } = place(head);
      return Math.hypot((x - at.x) * 0.4, y - at.y);
    };
    const [nearest] = left.sort((a, b) => far(a) - far(b));
    return nearest && far(nearest) < 60 ? nearest : undefined;
  }
  reach.addEventListener('click', (event) => {
    if (!stage.here(made) || made.state !== 'built' || stage.busy()) return;
    const head = meant(
      event.detail === 0
        ? null
        : { x: event.clientX + scrollX, y: event.clientY + scrollY },
    );
    if (!head) return;
    if (!stage.still.matches) {
      stage.perform(made, pat(head));
      return;
    }
    head.done = true;
    head.out = 0;
    lookedAfter(head);
    made.finish();
  });
  reach.addEventListener('focus', () => {
    focused = reach.matches(':focus-visible');
  });
  reach.addEventListener('blur', () => {
    focused = false;
  });

  /** Beside the next one, where it can see the light. */
  function next(): Place {
    const [head] = waiting()
      .filter(({ awake }) => awake)
      .slice(-1);
    if (!head) return { x: right() + 22, y: middle(beside ?? COMPUTERS - 1) };
    return {
      x: right() + base.out() + 26 * size,
      y: middle(head.row) - 4,
    };
  }

  appear(FIRST);
  return Object.assign(made, {
    measure() {
      plain.measure();
      const [first] = base.places;
      if (!first) return;
      size = view.width < 768 ? 1.02 : 1.36;
      const { top, left } = made.element.getBoundingClientRect();
      Object.assign(reach.style, {
        left: `${first.left - left - scrollX}px`,
        top: `${first.top - top - scrollY - 16}px`,
        width: `${right() - first.left + base.out() + 34}px`,
        height: `${base.places[COMPUTERS - 1].bottom - first.top + 32}px`,
      });
    },
    *script(): Script {
      yield* plain.script();
      light.vx = -1200;
      yield* build(fleet);
      yield* build(check);
    },
    rest: next,
    lead(): Place | undefined {
      const [first] = base.places;
      if (focused) {
        const [head] = waiting();
        return head
          ? { x: right() + base.out() + 24, y: middle(head.row) }
          : next();
      }
      if (pointer.on < 0.4 || !first) return;
      const { x, y } = pointer;
      const inside =
        x > first.left - 40 &&
        x < right() + base.out() + 60 &&
        y > first.top - 30 &&
        y < base.places[COMPUTERS - 1].bottom + 30;
      return inside ? { x, y } : undefined;
    },
    keep() {
      if (!check.done && !rows[0].known) return false;
      for (const head of heads) head.awake = true;
      plain.finish();
      for (const row of rows) row.off = row.want = 0;
      return true;
    },
    finish() {
      plain.finish();
      for (const row of rows) row.off = row.want = 0;
      for (const head of waiting())
        Object.assign(head, { awake: true, out: 1, eyes: 1, speed: 0 });
    },
    clear() {
      appear(FIRST);
      plain.clear();
      status.textContent = '';
    },
    tick(dt: number, now: number) {
      plain.tick(dt, now);
      clock += dt;
      if (fleet.clock < 0) return;
      const mine = made.state === 'built' && stage.here(made);
      if (stage.still.matches) return;
      base.move(dt, mine && !stage.busy() && !focused);
      const steps = Math.max(1, Math.round(dt * 240));
      for (const head of heads) {
        if (!head.awake && rows[head.row].seen) {
          head.awake = true;
          head.speed = 5;
        }
        for (let s = 0; s < steps; s++) live(head, dt / steps);
      }
      peace = waiting().length || !mine || stage.busy() ? 0 : peace + dt;
      if (peace > PEACE) stage.perform(made, another());
    },
    draw(frame: Parameters<typeof plain.draw>[0]) {
      plain.draw(frame);
      if (fleet.clock < 0) return;
      heads.forEach(drawHead);
      renderer.drawStrokes(made.color, 0, 0.25);
    },
  });
}
