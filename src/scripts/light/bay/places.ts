/**
 * Five places around the Bay, which the light checks one by one before anything else happens there, the way
 * the project's tests do. Each lights up as passed: it gets a tick that stays.
 */
import { goTo, light, wait, type Script } from '../light';
import { clamp, mix } from '../outline';
import type { Color, Renderer } from '../render';
import type { Place } from '../rest';
import { within } from '../view';
import type { Water } from './water';

/** A tick around its place: a little way down, then a long way up. */
const TICK: [x: number, y: number][] = [
  [-5.6, -0.4],
  [-1.8, 4.2],
  [6, -5.8],
];
/** Where along it the corner is. */
const CORNER = 0.36;
/** Seconds it takes to draw one, and how hard the light hurries to the next. */
const DRAWS = 0.15;
const HURRY = 2.8;
/** How long one stays hot. */
const COOLS = 0.42;

interface Check {
  place: Place;
  /** 0 to 1: how much of its tick is there, and how long all of it has been. */
  drawn: number;
  clock: number;
}

export function createPlaces(renderer: Renderer, water: Water) {
  let checks: Check[] = [];
  let size = 1;
  /** All of them have passed already, even if it isn't known yet where they are. */
  let finished = false;

  /** A spot along a tick, 0 to 1. */
  function spot({ place }: Check, part: number): Place {
    const second = part > CORNER;
    const [a, b] = second ? [TICK[1], TICK[2]] : [TICK[0], TICK[1]];
    const u = second ? (part - CORNER) / (1 - CORNER) : part / CORNER;
    return {
      x: place.x + mix(a[0], b[0], u) * size,
      y: place.y + mix(a[1], b[1], u) * size,
    };
  }
  /** The shore there lights up, and the water stirs. */
  function pass(check: Check) {
    const { x, y } = check.place;
    check.drawn = 1;
    check.clock = 0;
    water.light(x, y, 26 * size, 1);
    water.push(x, y, 9, -7);
  }

  return {
    /** Where they are now, and how many px one of a tick's own units is. */
    fit(places: Place[], unit: number) {
      size = unit;
      checks = places.map((place, i) => ({
        ...(checks[i] ?? { drawn: finished ? 1 : 0, clock: 60 }),
        place,
      }));
    },
    passed: () => checks.filter(({ drawn }) => drawn === 1).length,
    done: () => checks.every(({ drawn }) => drawn === 1),
    /** The light goes from one to the next and ticks it off. */
    *check(): Script {
      for (const each of checks) {
        if (each.drawn === 1) continue;
        yield* goTo(() => within(spot(each, 0)), 9, HURRY);
        for (let part = 0; part < 1;) {
          const dt = yield;
          part = Math.min(1, part + (dt * light.rate) / DRAWS);
          const at = within(spot(each, part));
          light.vx = (at.x - light.x) / dt;
          light.vy = (at.y - light.y) / dt;
          light.x = at.x;
          light.y = at.y;
          each.drawn = Math.min(0.99, part);
        }
        pass(each);
      }
      yield* wait(0.12);
    },
    /** What's left of them passes by itself, once the light has been called away. */
    carryOn(dt: number) {
      const next = checks.find(({ drawn }) => drawn < 1);
      if (!next) return;
      next.drawn += dt / DRAWS;
      if (next.drawn >= 1) pass(next);
    },
    finish() {
      finished = true;
      for (const each of checks) Object.assign(each, { drawn: 1, clock: 60 });
    },
    clear() {
      finished = false;
      for (const each of checks) Object.assign(each, { drawn: 0, clock: 0 });
    },
    tick(dt: number) {
      for (const each of checks) if (each.drawn === 1) each.clock += dt;
    },
    draw(color: Color, shine: number) {
      for (const each of checks) {
        const { drawn, clock } = each;
        if (drawn <= 0) continue;
        const heat = drawn < 1 ? 1 : Math.exp(-clock / COOLS);
        const wide = (0.86 + 0.5 * heat) * clamp(size, 1, 1.5);
        const ends = [0, Math.min(drawn, CORNER), drawn];
        for (let i = 1; i < 3; i++) {
          if (ends[i] <= ends[i - 1]) continue;
          const a = spot(each, ends[i - 1]);
          const b = spot(each, ends[i]);
          renderer.stroke(a.x, a.y, b.x, b.y, wide, wide, shine, shine);
        }
        renderer.drawStrokes(color, 26 * heat, mix(0.6, 1, heat));
      }
    },
  };
}
