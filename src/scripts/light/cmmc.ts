/**
 * CMMC audit program. The light lays a short row for each of a hundred computers, then goes back down
 * through them and checks. The few that need attention slide out and stay lit, and the rest dim.
 */
import { picture } from './ink';
import { build, light, type Build, type Script } from './light';
import { passOver, plan, type Crossing } from './path';
import { block, extentOf, find, piece, show, wipe, type Frame } from './piece';
import type { Print, PrintLook, Renderer } from './render';
import type { Box } from './rest';
import { view } from './view';

const COMPUTERS = 100;
/** The ones that need attention, counted from the top. Made up: it only shows what a check is like. */
const FLAGGED = [11, 37, 58, 86];
/** How many one crossing checks. */
const AT_ONCE = 5;
/** How far they slide out, in px, and the room the light then needs beside the lowest. */
const OUT = 18;
const BESIDE = 20;

export function createCmmc(renderer: Renderer) {
  const words = block('cmmc', 'words', 0.42);
  const made = piece(renderer, 'cmmc', [words]);
  const text = { ...made };
  const stage = find('[data-fleet]');
  const fleet: Build = { clock: -1, done: false };
  const check: Build & { lines: Crossing[] } = {
    clock: -1,
    done: false,
    lines: [],
  };
  /** The rows that turn out fine, and those that don't. The light lays them together. */
  let fine: Print | undefined;
  let flagged: Print | undefined;
  let rows: Box[] = [];
  let clock = 0;

  /** How far a row that needs attention has slid out. It starts as the light goes by. */
  function slid(row: number) {
    const crossing = check.lines[Math.floor(row / AT_ONCE)];
    if (!crossing || check.clock < 0) return 0;
    const { at, lasts } = crossing.pass;
    const since = Math.max(0, check.clock - at - lasts * 0.6);
    return OUT * (1 - Math.exp(-since * 8) * Math.cos(since * 9));
  }

  return Object.assign(made, {
    extent: () => extentOf([words.plan, fleet.plan]),
    measure() {
      text.measure();
      const { density } = view;
      const box = stage.getBoundingClientRect();
      const pitch = Math.floor((box.height / COMPUTERS) * density) / density;
      const top = Math.round((box.top + scrollY) * density) / density;
      const left = Math.round((box.left + scrollX) * density) / density;
      const wide = box.width - OUT - BESIDE;
      const right = left + Math.round(wide * density) / density;
      rows = Array.from({ length: COMPUTERS }, (_, i) => ({
        left,
        right,
        top: top + i * pitch,
        bottom: top + (i + 1) * pitch,
      }));
      const bottom = top + COMPUTERS * pitch;
      const print = (wanted: (row: number) => boolean, mark: string) =>
        picture({ left, right, top, bottom }, density, (on) => {
          on.fillStyle = mark;
          rows.forEach((row, i) => {
            if (wanted(i)) on.fillRect(left, row.top, right - left, pitch);
          });
        });
      const isFlagged = (row: number) => FLAGGED.includes(row);
      const most = print((row) => !isFlagged(row), '#f00');
      const few = print(isFlagged, '#0f0');
      if (!most || !few) return;
      fleet.plan = plan(most, 0.95);
      fine = renderer.print(most, fleet.plan, pitch, null, fine);
      flagged = renderer.print(few, fleet.plan, pitch, null, flagged);
      const groups: Box[] = [];
      for (let i = 0; i < COMPUTERS; i += AT_ONCE)
        groups.push({ ...rows[i], bottom: rows[i + AT_ONCE - 1].bottom });
      Object.assign(
        check,
        passOver(groups, {
          lasts: (width) => 0.016 + width / 17000,
          y: (group) => (group.top + group.bottom) / 2,
        }),
      );
    },
    *script(): Script {
      yield* build(words);
      light.vx = -1200;
      yield* build(fleet);
      yield* build(check);
    },
    rest() {
      const last = FLAGGED[FLAGGED.length - 1];
      const row = rows[last];
      return { x: row.right + OUT + BESIDE, y: (row.top + row.bottom) / 2 };
    },
    finish() {
      text.finish();
      show(fleet);
      show(check);
    },
    clear() {
      text.clear();
      wipe(fleet);
      wipe(check);
    },
    tick(dt: number, now: number) {
      text.tick(dt, now);
      clock += dt;
      if (fleet.done) fleet.clock += dt;
      if (check.done) check.clock += dt;
    },
    draw(frame: Frame) {
      text.draw(frame);
      if (!fine || !flagged || fleet.clock < 0) return;
      const { pointer, shift } = frame;
      const look: PrintLook = {
        clock: fleet.clock,
        color: made.color,
        shine: made.shine,
        gap: [1, 0.46, 0.62],
        halo: 0.3,
        pluck: [
          pointer.x,
          pointer.y,
          fleet.done ? shift * 1.8 : 0,
          Math.min(190, (rows[0].right - rows[0].left) * 0.4),
        ],
        again:
          check.clock < 0
            ? undefined
            : { lines: check.lines, clock: check.clock, rest: 0.3, tint: 0.3 },
      };
      renderer.drawPrint(fine, look);
      FLAGGED.forEach((row, i) => {
        const from = rows[row];
        const by = slid(row);
        // They glow slowly, each in its own time.
        const breath = frame.still ? 0 : Math.sin(clock * 1.6 + i * 1.9);
        renderer.drawPrint(flagged as Print, {
          ...look,
          halo: 0,
          shine: made.shine * (1 - 0.13 * (by / OUT) * (1 - breath)),
          part: {
            from,
            to: { ...from, left: from.left + by, right: from.right + by },
          },
        });
      });
    },
  });
}
