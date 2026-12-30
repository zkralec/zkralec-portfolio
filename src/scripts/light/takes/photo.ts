/**
 * CMMC audit program, "class photo". A hundred and five computers get together for a picture. The light builds
 * them row by row and goes over them once: each says it's there and holds still. A few don't. Someone has to
 * look after those, and once everyone's ready the light is the flash. And then somebody blinked.
 *
 * Who isn't ready is made up, and it's others for the next picture. It only shows what a check is like.
 */
import type { Stage } from '../director';
import { build, goTo, light, wait, type Build, type Script } from '../light';
import { litAt, passOver, plan } from '../path';
import { block, extentOf, find, piece, show, wipe, type Frame } from '../piece';
import { pointer } from '../pointer';
import type { Renderer } from '../render';
import type { Box, Place } from '../rest';
import { view, within } from '../view';
import { drawGuys, sizeOf, type Kind, type Pose } from './guys';
import { clamp, mix, rise, swell } from './outline';

/** How many stand in each row, from the back to the front: the closer, the bigger, and the fewer fit in. */
const ROWS = [10, 10, 10, 9, 9, 9, 8, 8, 7, 7, 6, 6, 6];
/** How much of the width the row at the back takes, and how close rows stand at most, next to its places. */
const BACK = 0.8;
const CLOSE = 0.95;
/** What can be wrong with someone. */
type Prank = 'sleeps' | 'turned' | 'flipped' | 'tongue' | 'jumps';
/** Who isn't ready for the first picture: which row, and which one in it. */
const FIRST: [prank: Prank, row: number, place: number, kind: Kind][] = [
  ['jumps', 3, 6, 'tiny'],
  ['sleeps', 5, 2, 'wide'],
  ['flipped', 7, 5, 'box'],
  ['turned', 9, 1, 'classic'],
  ['tongue', 11, 4, 'tiny'],
];
/** How big each kind is next to the others, so that they all fit in. */
const FITS: Record<Kind, number> = {
  box: 1,
  laptop: 0.88,
  classic: 0.98,
  wide: 0.8,
  tiny: 1.1,
};
/** How close the light has to come for someone to say they're there, in places. */
const HEARD = 1.1;
/** Seconds the light stays where a tap has sent it. */
const WAITS = 3;
/** Seconds the flash takes. After it everyone smiles, then looks at who blinked, and later others act up. */
const FLASHES = 0.6;
const SMILES = 1.15;
const STARES = 3.1;
const NEXT = 5.4;

interface Sitter {
  kind: Kind;
  row: number;
  x: number;
  y: number;
  size: number;
  /** How wide its place is, in px. */
  space: number;
  /** Its own number, 0 to 1, so no two do the same at once. */
  own: number;
  /** Seconds since it said it's there, below 0 while it hasn't. */
  here: number;
  lookX: number;
  lookY: number;
  open: number;
  blinks: number;
  prank?: Prank;
  /** Seconds since someone told it, below 0 while nobody has. */
  told: number;
}

/** What's wrong with one, and how it pulls itself together once it's told. */
function act(prank: Prank, t: number, told: number, pose: Pose) {
  const { size } = pose;
  const off = told < 0 ? 1 : 1 - rise(told, 0.02, 0.34);
  // A little hop once it's right again.
  const lands = told < 0 ? 0 : swell(told, 0.3, 0.56);
  switch (prank) {
    case 'sleeps': {
      // Nods off, and starts when the light comes.
      const nods = rise((t * 0.32) % 1, 0.15, 0.85);
      const jolt = told < 0 ? 0 : swell(told, 0, 0.32);
      pose.open *= told < 0 ? 0 : rise(told, 0, 0.06);
      pose.tilt += (0.16 + nods * 0.16) * off;
      pose.y += (nods * 6 * off - jolt * 18) * size;
      pose.higher += jolt * 0.16;
      break;
    }
    case 'turned': {
      const round = told < 0 ? 0 : rise(told, 0.04, 0.44);
      pose.back = round < 0.5;
      pose.wider = Math.max(0.14, Math.abs(Math.cos(round * Math.PI)));
      pose.x += Math.sin(t * 2.2) * 2.4 * off * size;
      break;
    }
    case 'flipped':
      pose.tilt += Math.PI * off + Math.sin(t * 2.6) * 0.09 * off;
      if (told >= 0) pose.y -= swell(told, 0, 0.4) * 20 * size;
      break;
    case 'tongue':
      pose.tongue = off > 0.4 ? off * (0.8 + 0.2 * Math.sin(t * 11)) : 0;
      pose.tilt += Math.sin(t * 6) * 0.13 * off;
      // It wasn't it.
      if (told > 0.1 && told < 1.1) {
        pose.lookX = 0.95;
        pose.lookY = -0.9;
      }
      break;
    case 'jumps': {
      const up = Math.abs(Math.sin(t * 4.6));
      pose.y -= up * 34 * off * size;
      pose.higher += (up - 0.4) * 0.12 * off;
      pose.mouth = 0.55 * off;
    }
  }
  pose.y -= lands * 7 * size;
  if (told > 0.42 && told < 1.05 && prank !== 'tongue') pose.happy = 1;
}

export function createPhoto(renderer: Renderer, stage: Stage) {
  const words = block('cmmc', 'words', 0.42);
  const made = piece(renderer, 'cmmc', [words]);
  const plain = { ...made };
  const room = find('[data-fleet]');
  const reach = find<HTMLButtonElement>("[data-reach='photo']");
  const status = find('[data-status]');
  /** Said to someone with a keyboard or a screen reader. Others see it, and new text costs Chrome three frames. */
  let byKey = false;
  const say = (text: string) => {
    if (byKey) status.textContent = text;
  };
  const laid: Build = { clock: -1, done: false };
  const round: Build = { clock: -1, done: false };

  const kinds: Kind[] = ['box', 'laptop', 'box', 'classic', 'tiny', 'wide'];
  const all: Sitter[] = ROWS.flatMap((count, row) =>
    Array.from({ length: count }, (_, i): Sitter => {
      const own = Math.abs(Math.sin(row * 12.9898 + i * 78.233) * 43758.5) % 1;
      return {
        kind: kinds[Math.floor(own * kinds.length)],
        row,
        x: 0,
        y: 0,
        size: 1,
        space: 1,
        own,
        here: -1,
        lookX: 0,
        lookY: 0,
        open: 1,
        blinks: 1 + own * 5,
        told: -1,
      };
    }),
  );
  const rows = ROWS.map((_, row) => all.filter((each) => each.row === row));
  let aside: Place = { x: 0, y: 0 };
  let box: Box = { left: 0, right: 0, top: 0, bottom: 0 };
  let pitch = 3;

  let clock = 0;
  let focused = false;
  let was: Place = { x: 0, y: 0 };
  let sent: Place | null = null;
  let stays = 0;
  /** Seconds since the flash, and who had their eyes closed. */
  let shot = 99;
  let blinked: Sitter | undefined;

  function goof(list: [prank: Prank, sitter: Sitter][]) {
    for (const each of all) {
      each.prank = undefined;
      each.told = -1;
    }
    for (const [prank, sitter] of list) sitter.prank = prank;
  }
  function start() {
    goof(
      FIRST.map(([prank, row, place, kind]) => {
        const sitter = rows[row][place];
        sitter.kind = kind;
        return [prank, sitter];
      }),
    );
    for (const each of all) each.here = -1;
    shot = 99;
    blinked = undefined;
  }
  /** Others for the next picture, one in every other row. */
  function another() {
    const pranks = FIRST.map(([prank]) => prank).sort(
      () => Math.random() - 0.5,
    );
    goof(
      pranks.map((prank, i) => {
        const row = rows[FIRST[i][1]];
        const place = 1 + Math.floor(Math.random() * (row.length - 2));
        return [prank, row[place]];
      }),
    );
    say(`Once more. ${pranks.length} aren’t ready`);
  }
  const waiting = () => all.filter(({ prank, told }) => prank && told < 0);

  function live(each: Sitter, dt: number) {
    if (each.here >= 0) each.here += dt;
    if (each.told >= 0) each.told += dt;
    // Everyone watches the light, those far from it a moment later. Until somebody blinked.
    const stare = blinked && shot > SMILES && shot < STARES;
    const to = stare && each !== blinked && blinked ? blinked : light;
    const dx = to.x - each.x;
    const dy = to.y - each.y;
    const far = Math.max(Math.hypot(dx, dy), each.space * 1.3);
    const ease = 1 - Math.exp(-dt * (7 + each.own * 9));
    each.lookX += (dx / far - each.lookX) * ease;
    each.lookY += (dy / far - each.lookY) * ease;
    each.blinks -= dt;
    if (each.blinks < -0.11)
      each.blinks = 2 + ((clock * 3.7 + each.own) % 1) * 5;
    each.open +=
      ((each.blinks < 0 ? 0 : 1) - each.open) * (1 - Math.exp(-dt * 40));
  }

  function poseOf(each: Sitter): Pose {
    const { size, here, own, prank, told } = each;
    const t = clock + own * 9;
    const hop = here < 0 ? 0 : swell(here, 0, 0.28);
    const ready = !prank || told > 0.9;
    const pose: Pose = {
      x: each.x + each.lookX * 2.5 * size,
      y: each.y + (each.lookY * 1.5 - hop * 8) * size,
      sill: { left: 0, right: 0, y: 0 },
      size,
      tilt: each.lookX * 0.05,
      wider: 1,
      higher: 1 + hop * 0.08,
      lookX: each.lookX,
      lookY: each.lookY,
      open: each.open,
      happy: here > 0.34 && here < 0.62 ? 1 : 0,
      tight: 0,
      mouth: 0,
      screen: here < 0 ? 0 : rise(here, 0, 0.05),
      lid: 1,
      ears: [1, 1],
      hands: 0,
      polite: 0,
      bright: 1,
    };
    if (prank && here >= 0) act(prank, t, told, pose);
    // Those that are ready hold still, and aren't as bright.
    const calm = Math.min(
      rise(here, 0.55, 1),
      prank ? rise(told, 0.9, 1.4) : 1,
    );
    const deep = mix(0.4, 0.6, each.row / (ROWS.length - 1));
    pose.bright = mix(1, deep, here < 0 ? 0.35 : ready ? calm : 0);
    if (shot < NEXT) picture(each, pose);
    return pose;
  }
  /** What the picture looks like, and what happens right after. */
  function picture(each: Sitter, pose: Pose) {
    const stare =
      rise(shot, SMILES, SMILES + 0.25) *
      (1 - rise(shot, STARES, STARES + 0.5));
    if (each !== blinked) {
      pose.happy = shot < SMILES - 0.1 + each.own * 0.2 ? 1 : 0;
      pose.bright = mix(mix(0.9, 0.5, rise(shot, 0.2, SMILES)), 0.4, stare);
      return;
    }
    pose.bright = mix(0.9, 1, stare);
    // Eyes shut. It opens them, sees who they're all looking at, and gets very small.
    const notices = rise(shot, SMILES + 0.55, SMILES + 0.63);
    pose.open = notices;
    const looks = Math.sin((shot - SMILES - 0.7) * 9);
    pose.lookX = shot > SMILES + 0.7 ? Math.sign(looks) * 0.9 : 0;
    pose.lookY = 0.1;
    const small =
      rise(shot, SMILES + 1.3, SMILES + 1.6) *
      (1 - rise(shot, STARES, STARES + 0.3));
    pose.y += small * 15 * each.size;
    pose.higher -= small * 0.12;
  }

  /** Whoever the light passes says so. */
  function pass() {
    const [bx, by] = [light.x - was.x, light.y - was.y];
    const long = bx * bx + by * by;
    for (const each of all) {
      if (each.here >= 0) continue;
      const [dx, dy] = [each.x - was.x, each.y - was.y];
      const u = long > 0 ? clamp((dx * bx + dy * by) / long) : 0;
      if (Math.hypot(dx - bx * u, dy - by * u) < HEARD * each.space)
        each.here = 0;
    }
  }

  // ------------------------------------------------------------------------------- What the light does
  function* nudge(sitter: Sitter): Script {
    const above = () => {
      const { x, y, size } = poseOf(sitter);
      return within({ x, y: y - (sizeOf(sitter.kind).tall / 2 + 10) * size });
    };
    yield* goTo(above, 10, 1.7);
    tell(sitter);
    light.vy = 160;
    yield* wait(0.05);
    light.vx *= 0.1;
    light.vy = -120;
    if (!waiting().length) yield* shoot();
  }
  function tell(sitter: Sitter) {
    if (sitter.told >= 0) return;
    sitter.told = 0;
    const left = waiting().length;
    say(
      left
        ? `${left} still ${left === 1 ? 'isn’t' : 'aren’t'} ready`
        : 'Everyone’s ready. Smile!',
    );
  }
  /** To where the camera is, and then it's the flash. */
  function* shoot(): Script {
    yield* wait(0.45);
    yield* goTo(beside, 8, 0.8);
    light.vx = light.vy = 0;
    yield* wait(0.42);
    const middle = all.filter(
      ({ row, x, prank }) =>
        !prank &&
        row > 4 &&
        row < 11 &&
        Math.abs(x - (box.left + box.right) / 2) <
          (box.right - box.left) * 0.28,
    );
    blinked = middle[Math.floor(Math.random() * middle.length)];
    shot = 0;
    yield* wait(0.5);
    say('Somebody blinked');
  }
  function* rollCall(): Script {
    round.done = false;
    round.clock = -1;
    yield* build(round, 2);
    for (const each of all) if (each.here < 0) each.here = 0;
  }

  /** The one that's meant: by key the first one, otherwise the one under the finger. */
  function meant(at: Place | null) {
    const left = waiting();
    if (!at) return left[0];
    const off = (each: Sitter) => {
      const { wide, tall } = sizeOf(each.kind);
      const dx = Math.max(0, Math.abs(at.x - each.x) - (wide / 2) * each.size);
      // The one that jumps is anywhere above where it stands.
      const up = each.prank === 'jumps' ? 34 : 0;
      const high = each.y - at.y;
      const half = (tall / 2) * each.size;
      const dy = Math.max(0, high - half - up * each.size, -high - half);
      return Math.hypot(dx, dy);
    };
    const [nearest] = left.sort((a, b) => off(a) - off(b));
    return nearest && off(nearest) < 14 ? nearest : undefined;
  }
  let next: Sitter | null = null;
  reach.addEventListener('click', (event) => {
    if (!stage.here(made) || made.state !== 'built') return;
    byKey = event.detail === 0;
    const at = { x: event.clientX + scrollX, y: event.clientY + scrollY };
    const sitter = meant(byKey ? null : at);
    if (stage.still.matches) {
      if (!sitter) return;
      tell(sitter);
      sitter.told = 9;
      // The picture, without the flash.
      if (!waiting().length) shot = FLASHES;
      return;
    }
    if (!sitter) {
      // A tap anywhere else sends the light there.
      if (!byKey && (event as PointerEvent).pointerType !== 'mouse') {
        sent = at;
        stays = WAITS;
      }
      return;
    }
    sent = null;
    if (stage.busy()) next = sitter;
    else stage.perform(made, nudge(sitter));
  });
  reach.addEventListener('focus', () => {
    focused = reach.matches(':focus-visible');
  });
  reach.addEventListener('blur', () => {
    focused = false;
  });

  const beside = () => aside;

  start();
  return Object.assign(made, {
    extent: () => extentOf([words.plan, laid.plan]),
    measure() {
      plain.measure();
      const small = view.width < 768;
      const own = room.getBoundingClientRect();
      const [left, top] = [own.left + scrollX, own.top + scrollY];
      pitch = small ? 7 / 3 : 3;
      const last = rows.length - 1;
      const spaces = rows.map(
        ({ length }, r) =>
          (own.width * mix(BACK, 1, r / last)) / (length + 0.55),
      );
      const between = spaces
        .slice(1)
        .map((space, r) => (space + spaces[r]) / 2);
      // From the front to the back. There has to be room for antennas over the last ones.
      let y = top + own.height - (spaces[last] / 57) * 34;
      const high = y - top - (spaces[0] / 57) * 46;
      const close = Math.min(
        CLOSE,
        high / between.reduce((sum, each) => sum + each, 0),
      );
      for (let r = last; r >= 0; r--) {
        const row = rows[r];
        const space = spaces[r];
        for (const [i, each] of row.entries()) {
          const loose = (each.own - 0.5) * 0.16;
          // Everyone looks past those in front.
          const shift = r % 2 ? 0.25 : -0.25;
          each.space = space;
          each.size = (space / 57) * FITS[each.kind];
          each.x =
            left +
            own.width / 2 +
            (i - (row.length - 1) / 2 + shift + loose) * space;
          each.y = y + loose * 0.6 * space;
        }
        y -= close * (between[r - 1] ?? 0);
      }
      const sides = all.map((each) => {
        const { wide, tall } = sizeOf(each.kind);
        return {
          left: each.x - (wide / 2) * each.size,
          right: each.x + (wide / 2) * each.size,
          top: each.y - (tall / 2) * each.size,
          bottom: each.y + (tall / 2) * each.size,
        };
      });
      box = {
        left: Math.min(...sides.map((side) => side.left)),
        right: Math.max(...sides.map((side) => side.right)),
        top: Math.min(...sides.map((side) => side.top)) - 14 * all[0].size,
        bottom: Math.max(...sides.map((side) => side.bottom)),
      };
      laid.plan = plan(
        {
          top: box.top,
          bottom: box.bottom,
          ink(from, to) {
            const inside = sides.filter(
              (side) => side.top < to && side.bottom > from,
            );
            return inside.length
              ? [
                  Math.min(...inside.map((side) => side.left)),
                  Math.max(...inside.map((side) => side.right)),
                ]
              : null;
          },
        },
        0.95,
      );
      const lines: Box[] = [];
      for (let r = 0; r < rows.length; r += 2) {
        const pair = [...rows[r], ...(rows[r + 1] ?? [])];
        lines.push({
          left: Math.min(...pair.map(({ x, space }) => x + space)),
          right: Math.max(...pair.map(({ x, space }) => x - space)),
          top: rows[r][0].y,
          bottom: rows[r + 1]?.[0].y ?? rows[r][0].y,
        });
      }
      round.plan = passOver(lines, {
        lasts: (width) => 0.04 + width / 5200,
        y: (line) => (line.top + line.bottom) / 2,
      }).plan;
      // Where someone with a flash would stand: beside those at the back, who leave some room.
      const at = mix(box.top, box.bottom, 0.2);
      aside = {
        x:
          Math.max(
            ...sides
              .filter((side) => side.top < at + 24 && side.bottom > at - 24)
              .map((side) => side.right),
          ) + (small ? 20 : 34),
        y: at,
      };
      const from = made.element.getBoundingClientRect();
      Object.assign(reach.style, {
        left: `${box.left - from.left - scrollX - 10}px`,
        top: `${box.top - from.top - scrollY - 10}px`,
        width: `${box.right - box.left + 20}px`,
        height: `${box.bottom - box.top + 20}px`,
      });
    },
    *script(): Script {
      yield* plain.script();
      light.vx = -1200;
      yield* build(laid);
      yield* rollCall();
    },
    rest: beside,
    lead(): Place | undefined {
      if (focused) {
        const [sitter] = waiting();
        if (!sitter) return beside();
        const { x, y, size } = sitter;
        return { x: x + 40 * size, y: y - 40 * size };
      }
      const { x, y, on } = pointer;
      const inside =
        x > box.left - 40 &&
        x < box.right + 60 &&
        y > box.top - 30 &&
        y < box.bottom + 30;
      if (on > 0.4 && inside) {
        if (stays < WAITS - 0.4) sent = null;
        return sent ?? { x, y };
      }
      return sent ?? undefined;
    },
    keep() {
      if (made.state !== 'built') return false;
      for (const each of all) each.here = Math.max(each.here, 0);
      return true;
    },
    test: {
      flash: () => (shot < FLASHES ? Math.exp(-shot / 0.075) : 0),
      tension: () => 0,
      ready: () => false,
    },
    finish() {
      plain.finish();
      show(laid);
      show(round);
      for (const each of all) {
        each.here = Math.max(each.here, 9);
        const at = beside();
        const far = Math.max(
          each.space,
          Math.hypot(at.x - each.x, at.y - each.y),
        );
        each.lookX = (at.x - each.x) / far;
        each.lookY = (at.y - each.y) / far;
      }
    },
    clear() {
      plain.clear();
      wipe(laid);
      wipe(round);
      start();
      sent = null;
      next = null;
      status.textContent = '';
    },
    tick(dt: number, now: number) {
      plain.tick(dt, now);
      if (laid.done) laid.clock += dt;
      if (round.done) round.clock += dt;
      if (laid.clock < 0 || stage.still.matches) return;
      clock += dt;
      stays -= dt;
      if (stays < 0) sent = null;
      const here = stage.here(made);
      if (laid.done && here) pass();
      was = { x: light.x, y: light.y };
      for (const each of all) live(each, dt);
      if (next && !stage.busy() && here) {
        if (next.told < 0) stage.perform(made, nudge(next));
        next = null;
      }
      const before = shot;
      shot += dt;
      if (before < NEXT && shot >= NEXT) another();
    },
    draw(frame: Frame) {
      plain.draw(frame);
      const path = laid.plan;
      if (!path || laid.clock < 0) return;
      const age = (x: number, y: number) => laid.clock - litAt(path, x, y);
      const cooling = laid.clock < path.seconds + 1.4;
      const flashed = shot < 1.6 ? Math.exp(-shot / 0.3) : 0;
      const glow =
        cooling || flashed > 0.01
          ? {
              seen: (x: number, y: number) =>
                cooling && age(x, y) < 0 ? 0 : 1,
              heat: (x: number, y: number) =>
                Math.max(
                  flashed,
                  cooling && age(x, y) >= 0 ? Math.exp(-age(x, y) / 0.26) : 0,
                ) * made.shine,
            }
          : undefined;
      // From the back to the front, and in each row every other one is before its neighbors. Those that aren't
      // ready are before all of them.
      for (const row of rows)
        for (const turn of [0, 1, 2]) {
          const some = row.filter(
            (each, i) => (each.prank && each.told < 1 ? 2 : i % 2) === turn,
          );
          drawGuys(
            renderer,
            made.color,
            made.shine,
            light,
            some.map((each) => ({ kind: each.kind, pose: poseOf(each) })),
            pitch,
            glow,
          );
        }
    },
  });
}
