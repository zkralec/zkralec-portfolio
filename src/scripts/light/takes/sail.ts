/**
 * Chesapeake Community Connect, "sail the light". Once the Bay is there the light goes out on it as a small
 * boat. It sails wherever the visitor points, always by water, up the real rivers and round the real points,
 * and the places it comes by light up. Left alone it goes from one to the next by itself. It sets off from
 * St. Mary's City, where the app was made.
 */
import type { Stage } from '../director';
import { light } from '../light';
import {
  blockOf,
  drawBlock,
  find,
  measure,
  show,
  type Block,
  type Frame,
} from '../piece';
import type { Color, Renderer } from '../render';
import type { Place } from '../rest';
import { view } from '../view';
import { createSea } from './sea';

/** Its top speed with someone at the helm and by itself, and how fast it gets there, in px and seconds. */
const FAST = 430;
const EASY = 115;
const PULLS = 1700;
/** Seconds before it goes off by itself: after it's launched, and after someone last steered. */
const FIRST = 2.2;
const AGAIN = 6;
/** How long a place's name stays after the light has gone by. */
const STAYS = 2.4;
/** How close it has to come, in px. */
const NEAR = 44;

interface Port {
  name: Block;
  /** Where it is on the drawing, where a boat stops for it, and that on the page. */
  spot: [number, number];
  pier: [number, number];
  by: Place;
  /** Seconds since the light was last here. */
  since: number;
}

export function createSail(renderer: Renderer, stage: Stage) {
  const base = createSea(renderer, 'sail');
  const { made, cover, laid, water, onPage, pointed } = base;
  const plain = { ...made };
  const list = find('[data-ports]');
  const pair = (text = '') => text.split(' ').map(Number) as [number, number];
  const ports: Port[] = [
    ...list.querySelectorAll<HTMLElement>('[data-at]'),
  ].map((element) => ({
    name: blockOf(element, 0.16),
    spot: pair(element.dataset.at),
    pier: pair(element.dataset.pier ?? element.dataset.at),
    by: { x: 0, y: 0 },
    since: Infinity,
  }));
  const home = ports.find(({ name }) => 'home' in name.element.dataset);
  const boat = { x: 0, y: 0, vx: 0, vy: 0 };
  let goal: Place | null = null;
  /** Who is at the helm: seconds since someone last steered, and until it goes on by itself. */
  let quiet = 0;
  let waits = FIRST;
  let tour = 0;
  let mine = false;
  let aboard = false;
  let clock = 0;
  /** With reduced motion the names are all there, and the map behind them is darkened just once. */
  let veiled = false;

  const steer = (to: Place) => {
    goal = water.nearest(to.x, to.y);
    quiet = 0;
    waits = AGAIN;
    mine = true;
  };
  function moor() {
    const spot = home ?? ports[0];
    Object.assign(boat, spot.by, { vx: 0, vy: 0 });
    goal = null;
    quiet = 0;
    waits = FIRST;
    mine = false;
  }

  cover.addEventListener('click', (event) => {
    if (!stage.here(made) || made.state !== 'built') return;
    if (event.detail === 0) {
      // Enter goes on to the next place.
      const next = ports[tour++ % ports.length];
      steer(next.by);
    } else steer({ x: event.clientX + scrollX, y: event.clientY + scrollY });
    if (stage.still.matches && goal) Object.assign(boat, goal);
  });
  const WAYS: Record<string, [number, number]> = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
  };
  // The arrows steer while the Bay has the focus. Everywhere else they scroll.
  cover.addEventListener('keydown', (event) => {
    const way = WAYS[event.key];
    if (!way || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    steer({ x: boat.x + way[0] * 70, y: boat.y + way[1] * 70 });
    if (stage.still.matches && goal) Object.assign(boat, goal);
  });

  function sail(dt: number) {
    if (!goal) return;
    water.aim(goal);
    const to = water.ahead(boat);
    const far = water.far(boat);
    const most = mine ? FAST : EASY;
    const steps = Math.max(1, Math.round(dt * 240));
    const step = dt / steps;
    for (let i = 0; i < steps; i++) {
      const dx = to.x - boat.x;
      const dy = to.y - boat.y;
      const off = Math.hypot(dx, dy);
      const want = off < 1 ? 0 : Math.min(most, Math.max(far, off) * 3.6);
      let ax = (off < 1 ? 0 : (dx / off) * want) - boat.vx;
      let ay = (off < 1 ? 0 : (dy / off) * want) - boat.vy;
      const change = Math.hypot(ax, ay);
      const can = (mine ? PULLS : PULLS * 0.2) * step;
      if (change > can) {
        ax *= can / change;
        ay *= can / change;
      }
      boat.vx += ax;
      boat.vy += ay;
      const x = boat.x + boat.vx * step;
      const y = boat.y + boat.vy * step;
      // It never goes ashore: along the shore, or not at all.
      if (water.wet(x, y)) {
        boat.x = x;
        boat.y = y;
      } else if (water.wet(x, boat.y)) {
        boat.x = x;
        boat.vy *= 0.4;
      } else if (water.wet(boat.x, y)) {
        boat.y = y;
        boat.vx *= 0.4;
      } else boat.vx = boat.vy = 0;
    }
  }

  moor();
  return Object.assign(made, {
    measure() {
      plain.measure();
      const own = made.element.getBoundingClientRect();
      for (const port of ports) {
        const { x, y } = onPage(...port.spot);
        const pier = onPage(...port.pier);
        port.by = water.nearest(pier.x, pier.y);
        // The name goes beside its place, on land. The script knows where that is on this screen.
        const { element } = port.name;
        const away = Number(element.dataset.away ?? 12);
        const up = Number(element.dataset.up ?? 0) * base.scale();
        const right = element.dataset.side === 'right';
        Object.assign(element.style, {
          left: `${x - scrollX - own.left + (right ? 1 : -1) * away * Math.max(0.6, base.scale() * 2.3)}px`,
          top: `${y - scrollY - own.top + up}px`,
          translate: right ? '0 -50%' : '-100% -50%',
        });
        measure(renderer, port.name);
      }
      veiled = false;
      moor();
    },
    finish() {
      plain.finish();
      // Without motion there's no sailing by, so all the names are there.
      if (stage.still.matches)
        for (const port of ports) {
          show(port.name);
          port.since = 0;
        }
    },
    clear() {
      plain.clear();
      moor();
      for (const port of ports) {
        port.since = Infinity;
        port.name.clock = -1;
        port.name.out = 0;
      }
    },
    /** It's moored on the water, not at the end of the words. */
    rest: (): Place => ({ x: boat.x, y: boat.y }),
    lead(): Place | undefined {
      return { x: boat.x, y: boat.y - water.height(boat.x, boat.y) * 0.5 };
    },
    tick(dt: number, now: number) {
      plain.tick(dt, now);
      if (!laid.done) return;
      clock += dt;
      const { still } = stage;
      const here = stage.here(made) && made.state === 'built';
      const near = Math.hypot(light.x - boat.x, light.y - boat.y) < 44;
      if (here && near && !aboard) {
        // It lands on the water.
        water.push(boat.x, boat.y, 10, -9);
        quiet = 0;
      }
      aboard = here && near;
      const at = still.matches ? undefined : pointed();
      if (at && here) steer(at);
      quiet += dt;
      const moves = Math.hypot(boat.vx, boat.vy);
      if (aboard && !still.matches) {
        if (quiet > waits && moves < 12) {
          // On to the next place, by itself.
          mine = false;
          goal = ports[tour++ % ports.length].by;
          quiet = 0;
          waits = 1.6;
        }
        if (!mine && moves > 12) quiet = 0;
        sail(dt);
        water.push(boat.x, boat.y, 7.5, -moves * 0.0082 * dt * 60);
        // At anchor it still bobs a little.
        if (moves < 20)
          water.push(boat.x, boat.y, 7, Math.sin(clock * 5) * 0.05);
        water.light(boat.x, boat.y, 30, Math.min(0.95, 0.35 + moves / 260));
      }
      for (const port of ports) {
        const far = Math.hypot(port.by.x - boat.x, port.by.y - boat.y);
        const { name } = port;
        const asked = aboard && far < NEAR * Math.max(0.75, base.scale() * 2.3);
        if (asked) {
          if (port.since > STAYS) {
            name.clock = 0;
            name.out = 0;
          }
          port.since = 0;
        } else if (!still.matches) port.since += dt;
        if (name.clock < 0) continue;
        name.clock += dt;
        name.done = true;
        name.out = Math.max(0, Math.min(1, (port.since - STAYS) / 0.5));
        const [line] = name.letters?.ink.lines ?? [];
        if (line && !veiled)
          water.veil(line, Math.min(1, name.clock / 0.12) * (1 - name.out));
        if (name.out === 1) {
          name.clock = -1;
          port.since = Infinity;
        }
      }
      if (!still.matches) {
        if (made.top < view.scroll + view.tall * 1.2) water.flow(dt, renderer);
      } else if (!veiled) {
        water.flow(0, renderer);
        veiled = true;
      }
    },
    draw(frame: Frame) {
      plain.draw(frame);
      if (!laid.done) return;
      const lighter = made.color.map((c) => c + (1 - c) * 0.42) as Color;
      for (const { name } of ports)
        drawBlock(renderer, { ...made, color: lighter }, name, frame);
    },
  });
}
