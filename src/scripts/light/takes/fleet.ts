/**
 * The hundred computers as rows that can each move. They hang on springs, the light can push their ends, and
 * rows next to each other drag one another along. Shared by the takes on the CMMC audit program.
 */
import { picture } from '../ink';
import { light, type Build } from '../light';
import { passOver, plan, type Crossing } from '../path';
import {
  block,
  extentOf,
  find,
  piece,
  show,
  wipe,
  type Frame,
  type Piece,
} from '../piece';
import type { Print, Renderer } from '../render';
import type { Box } from '../rest';
import { view } from '../view';

export const COMPUTERS = 100;
/** How many one crossing checks. */
const AT_ONCE = 5;
/** How bright a computer is that needs nothing. */
const QUIET = 0.3;
/** How close to a row's end the light has to come to touch it, in px. */
const TOUCH = 13;
/** How much of its own speed the light gives a row as it runs past its end, and at most. */
const FLICK = 0.62;
const FASTEST = 640;
/** A row that sticks out into its way is knocked in, unless the light goes by slower than this. */
const KNOCK = 2600;
const BRISK = 220;

export interface Row {
  /** How far right of its place it is and should be, and its speed. */
  off: number;
  want: number;
  speed: number;
  /** How bright it is and should be. Beyond 1 it's hot, which cools by itself. */
  lit: number;
  heat: number;
  /** This check has been by, it needs attention, and an earlier check has been by. */
  seen: boolean;
  open: boolean;
  known: boolean;
  /** How hard its spring pulls, and how soon it stops ringing. */
  pull: number;
  calm: number;
  /** The side the light has it by, if it does. */
  held: -1 | 0 | 1;
}

export interface Fleet {
  made: Piece;
  rows: Row[];
  places: Box[];
  fleet: Build;
  check: Build & { lines: Crossing[] };
  /** Where rows end when they're in line. */
  right: () => number;
  /** How far they stick out. */
  out: () => number;
  middle: (row: number) => number;
  /** When the light checks a row, in seconds of the check. */
  checkedAt: (row: number) => number;
  move: (dt: number, touched: boolean) => void;
}

/** The size of the stack on the page, and what's needed to its right for rows that stick out. */
export function createFleet(
  renderer: Renderer,
  { out: far }: { out: [phone: number, desktop: number] },
): Fleet {
  const words = block('cmmc', 'words', 0.42);
  const made = piece(renderer, 'cmmc', [words]);
  const text = { ...made };
  const stage = find('[data-fleet]');
  const fleet: Build = { clock: -1, done: false };
  const check: Fleet['check'] = { clock: -1, done: false, lines: [] };
  const rows: Row[] = Array.from({ length: COMPUTERS }, () => ({
    off: 0,
    want: 0,
    speed: 0,
    lit: 1,
    heat: 0,
    seen: false,
    open: false,
    known: false,
    pull: 430,
    calm: 7,
    held: 0,
  }));
  const each = new Float32Array(COMPUTERS * 2);
  let print: Print | undefined;
  let places: Box[] = [];
  let out = far[1];
  let wasX = 0;
  let wasY = 0;

  const right = () => places[0]?.right ?? 0;
  const middle = (row: number) => (places[row].top + places[row].bottom) / 2;
  const checkedAt = (row: number) => {
    const crossing = check.lines[Math.floor(row / AT_ONCE)];
    return crossing ? crossing.pass.at + crossing.pass.lasts * 0.6 : 0;
  };

  Object.assign(made, {
    extent: () => extentOf([words.plan, fleet.plan]),
    measure() {
      text.measure();
      const { density } = view;
      const box = stage.getBoundingClientRect();
      const small = view.width < 768;
      out = far[small ? 0 : 1];
      const pitch = Math.floor((box.height / COMPUTERS) * density) / density;
      const top = Math.round((box.top + scrollY) * density) / density;
      const left = Math.round((box.left + scrollX) * density) / density;
      // On a phone they need room on the stack's own side of the screen. Elsewhere there's the gap.
      const wide = box.width - (small ? out + 22 : 38);
      const end = left + Math.round(wide * density) / density;
      places = Array.from({ length: COMPUTERS }, (_, i) => ({
        left,
        right: end,
        top: top + i * pitch,
        bottom: top + (i + 1) * pitch,
      }));
      const bottom = top + COMPUTERS * pitch;
      const room = 150;
      const painted = picture(
        { left: left - room, right: end + room, top, bottom },
        density,
        (on) => {
          on.fillStyle = '#f00';
          on.fillRect(left, top, end - left, bottom - top);
        },
      );
      if (!painted) return;
      fleet.plan = plan(painted, 0.95);
      print = renderer.print(painted, fleet.plan, pitch, null, print);
      const groups: Box[] = [];
      for (let i = 0; i < COMPUTERS; i += AT_ONCE)
        groups.push({ ...places[i], bottom: places[i + AT_ONCE - 1].bottom });
      Object.assign(
        check,
        passOver(groups, {
          lasts: (width) => 0.016 + width / 17000,
          y: (group) => (group.top + group.bottom) / 2,
        }),
      );
    },
    finish() {
      text.finish();
      show(fleet);
      show(check);
      for (const row of rows) {
        row.want = row.open ? out : 0;
        row.off = row.want;
        row.speed = row.heat = 0;
        row.lit = row.open ? 1 : QUIET;
        row.seen = row.known = true;
      }
    },
    clear() {
      text.clear();
      wipe(fleet);
      wipe(check);
      for (const row of rows)
        Object.assign(row, {
          off: 0,
          want: 0,
          speed: 0,
          lit: 1,
          heat: 0,
          seen: false,
          known: false,
        });
    },
    tick(dt: number, now: number) {
      text.tick(dt, now);
      if (fleet.done) fleet.clock += dt;
      if (check.done) check.clock += dt;
    },
    draw(frame: Frame) {
      text.draw(frame);
      if (!print || fleet.clock < 0) return;
      rows.forEach((row, i) => {
        each[i * 2] = row.off;
        // The ones that need attention stay a little hot.
        const warm = row.open && row.seen ? 0.3 : 0;
        each[i * 2 + 1] = row.lit + Math.max(row.heat, warm);
      });
      renderer.drawPrint(print, {
        clock: fleet.clock,
        color: made.color,
        shine: made.shine,
        gap: [1, 0.46, 0.62],
        halo: 0.3,
        each,
        again:
          check.clock < 0
            ? undefined
            : { lines: check.lines, clock: check.clock, rest: 1, tint: 0 },
      });
    },
  });

  return {
    made,
    rows,
    get places() {
      return places;
    },
    fleet,
    check,
    right,
    out: () => out,
    middle,
    checkedAt,
    /** Moves every row on. `touched`: whether the light pushes the ones it runs into. */
    move(dt, touched) {
      const steps = Math.max(1, Math.round(dt * 480));
      const step = dt / steps;
      const { left } = places[0] ?? { left: 0 };
      const end = right();
      for (let s = 1; s <= steps; s++) {
        const x = wasX + ((light.x - wasX) * s) / steps;
        const y = wasY + ((light.y - wasY) * s) / steps;
        const across = (light.x - wasX) / dt;
        const down = Math.abs(light.y - wasY) / dt;
        const stepDown = (light.y - wasY) / steps;
        for (let i = 0; i < COMPUTERS; i++) {
          const row = rows[i];
          const beside =
            ((rows[i - 1]?.speed ?? row.speed) +
              (rows[i + 1]?.speed ?? row.speed)) /
              2 -
            row.speed;
          row.speed +=
            (row.pull * (row.want - row.off) -
              row.calm * row.speed +
              beside * 16) *
            step;
          row.off += row.speed * step;
          if (!touched) {
            row.held = 0;
            continue;
          }
          const above = middle(i) - y;
          // Going up or down through them brushes them to the side it's further from.
          const through = above * (above + stepDown) <= 0 && x > left;
          if (through && x < end)
            row.speed +=
              (x > (left + end) / 2 ? -0.6 : 0.6) *
              Math.min(FASTEST, down * FLICK);
          else if (through && row.off > 20 && x < end + row.off)
            row.speed -= KNOCK * Math.min(1, down / BRISK);
          if (Math.abs(above) >= TOUCH) {
            row.held = 0;
            continue;
          }
          const reach = Math.sqrt(TOUCH * TOUCH - above * above);
          // From the right, or from the left. Once it's pushed as far as it goes it slips past the light.
          const byRight = x - reach - end;
          const byLeft = x + reach - left;
          if (row.held === 0) {
            if (row.off <= byRight + 3 && row.off > byRight - 60) row.held = 1;
            else if (row.off >= byLeft - 3 && row.off < byLeft + 60)
              row.held = -1;
            // Running along the ends flicks them, like a comb.
            if (Math.abs(row.want - row.off) < 40)
              row.speed -= row.held * Math.min(FASTEST, down * FLICK);
            // Among the rows it takes them along.
            if (row.held === 0 && x > left && x < end)
              row.speed += (across - row.speed) * Math.min(1, step * 26);
          }
          const most = out * 0.62;
          if (row.held === 1) {
            if (byRight < -most) row.held = 0;
            else if (row.off > byRight) {
              row.off = byRight;
              row.speed = Math.min(row.speed, across);
            }
          } else if (row.held === -1) {
            if (byLeft > most) row.held = 0;
            else if (row.off < byLeft) {
              row.off = byLeft;
              row.speed = Math.max(row.speed, across);
            }
          }
        }
      }
      wasX = light.x;
      wasY = light.y;
      const cools = Math.exp(-dt / 0.3);
      for (let i = 0; i < COMPUTERS; i++) {
        const row = rows[i];
        row.heat *= cools;
        row.seen ||= check.done || check.clock > checkedAt(i);
        row.known ||= row.seen;
        const wants = (row.open && row.seen) || !row.known ? 1 : QUIET;
        // A row that's moving catches some light.
        const moving = Math.min(0.5, Math.abs(row.speed) / 900);
        row.lit +=
          (Math.min(1, wants + moving) - row.lit) * (1 - Math.exp(-dt * 9));
      }
    },
  };
}
