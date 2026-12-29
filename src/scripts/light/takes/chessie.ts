/**
 * Chesapeake Community Connect, "Chessie": the Bay's own sea serpent, which people have reported since the
 * 1930s. It lives in this one. Hold the light still on the water and it comes to have a look. Move fast and it
 * dives, and comes up somewhere else. Like sea monsters on old maps it's drawn from the side, and like
 * everything here it's made of rows.
 */
import type { Stage } from '../director';
import { light } from '../light';
import type { Frame } from '../piece';
import type { Renderer } from '../render';
import type { Place } from '../rest';
import { view } from '../view';
import { createSea } from './sea';

type Mood = 'under' | 'peeks' | 'swims' | 'looks' | 'dives';

/** How fast it swims, on top and below, in px a second at full size. */
const SWIMS = 27;
const SLIPS = 210;
/** The light scares it when it's this fast, this close. */
const SCARY = 520;
const CLOSE = 120;
/** Slower than this counts as holding still, and how close it comes to a light that does. */
const CALM = 90;
const SHY_OF = 44;
/** Seconds the light waits for it where the visitor sent it. */
const WAITS = 10;
/** Seconds it stays below between two laps. */
const HIDES = 2.6;

/** How far behind its head each hump is, and the tip of its tail, half their width and their height. */
const HUMPS = [
  { behind: 21, wide: 11, tall: 15 },
  { behind: 41, wide: 10, tall: 13 },
  { behind: 59, wide: 8.5, tall: 10.5 },
];
const TAIL = 76;
/** The height of its rows: finer than the water's, or there'd be nothing to see it by. */
const ROW = 2.2;

/** Its outlines as if it faced right, from where they meet the water, in px at full size. */
const HEAD =
  'M-4 0C-9-6-11-12-8.6-19C-7-23.6-4-26-3.4-30.6C-3-34-1.4-37 1-39L.4-44.2L3-44.4L4.4-40.4C6-40.8 8.6-40.8 10-40.4L11-44.4L13.6-44.2L13.4-39C15.8-37.8 17.6-36 18.6-34.6C22-34.2 27.6-33.6 28-29.6C28.2-26 23.6-24.6 18-24.6C12-24.6 7-24.4 4.4-21C2-17.6 1-14 3-9.4C4.4-6 6.6-3 8 0Z';
const EYE = { x: 10.4, high: 33, wide: 2.6, tall: 2.2 };
/** How tall that is, and the top of its neck. Looking up or down the neck gets longer or shorter. */
const TALL = 45;
const NECK = 20;
const TIP = 'M-3.4 0C-3-6-5-10-10-15C-4-14.5 3-9 3.4 0Z';

type Spans = [from: number, to: number][];
/** An outline as the stretches it covers at any height. */
function outline(path: string): (high: number) => Spans {
  const fine = 8;
  const [left, tall, wide] = [16, 46, 48];
  const context = document
    .createElement('canvas')
    .getContext('2d', { willReadFrequently: true });
  if (!context) return () => [];
  context.canvas.width = wide * fine;
  context.canvas.height = tall * fine;
  context.scale(fine, fine);
  context.translate(left, tall);
  context.fill(new Path2D(path));
  const { data } = context.getImageData(0, 0, wide * fine, tall * fine);
  const lines = Array.from({ length: tall * fine }, (_, row) => {
    const spans: Spans = [];
    let from = -1;
    for (let x = 0; x <= wide * fine; x++) {
      const on = x < wide * fine && data[(row * wide * fine + x) * 4 + 3] > 127;
      if (on && from < 0) from = x;
      if (on || from < 0) continue;
      spans.push([from / fine - left, x / fine - left]);
      from = -1;
    }
    return spans;
  });
  return (high) => lines[Math.floor((tall - high) * fine)] ?? [];
}

type Spot = [x: number, y: number];
/** Where it comes up and where it's off to, in the drawing's units: from shore to shore, where the Bay is wide. */
const LAPS: [from: Spot, to: Spot][] = [
  [
    [765, 1330],
    [652, 1378],
  ],
  [
    [590, 1450],
    [722, 1478],
  ],
  [
    [700, 1745],
    [606, 1752],
  ],
  [
    [575, 1158],
    [655, 1168],
  ],
];
/** What has to be water for it to have room, around where its neck comes out, in px at full size. */
const ROOM: Spot[] = [
  [-16, 0],
  [16, 0],
  [-14, -20],
  [14, -20],
  [-14, -38],
  [26, -30],
  [-26, -30],
  [0, -46],
];

export function createChessie(renderer: Renderer, stage: Stage) {
  const base = createSea(renderer, 'chessie');
  const { made, cover, laid, water, onPage, pointed } = base;
  const plain = { ...made };
  const headAt = outline(HEAD);
  const tailAt = outline(TIP);

  const head = { x: 0, y: 0, vx: 0, vy: 0 };
  /** The way it came, newest first, a spot every 2 px of its size, for its body to follow. */
  let way: Place[] = [];
  let mood: Mood = 'under';
  let since = 0;
  let goal: Place = { x: 0, y: 0 };
  /** 0 below the water to 1 all out of it: its head, and its body. */
  let up = 0;
  let body = 0;
  /** Which way it faces, -1 to 1, and whether it looks up or down. */
  let faces = -1;
  let looks = 0;
  let blink = 2;
  let clock = 0;
  let size = 1;
  let lap = 0;
  /** How long it still stays below, and how quickly it went down. */
  let hides = 0;
  let sinks = 0;
  /** Where the visitor has sent the light, by tap or by key, and for how long still. */
  let sent: Place | null = null;
  let stays = 0;
  /** Seconds the light has been holding still on the water. */
  let quiet = 0;

  const haven = ([x, y]: Spot) => {
    const spot = onPage(x, y);
    return water.nearest(spot.x, spot.y);
  };
  const apart = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);
  const turn = (next: Mood) => {
    mood = next;
    since = 0;
  };
  function settle() {
    lap = 0;
    Object.assign(head, haven(LAPS[0][0]), { vx: 0, vy: 0 });
    goal = { x: head.x, y: head.y };
    way = [];
    up = body = 0;
    hides = 0.9;
    turn('under');
  }
  /** Its body is behind it, as if it came from there. */
  function trail(to: Place, level: boolean) {
    const side = to.x < head.x ? -1 : 1;
    const slope = level ? 0 : (to.y - head.y) / Math.max(1, apart(to, head));
    faces = side;
    way = Array.from({ length: 60 }, (_, i) => ({
      x: head.x - side * i * 2 * size,
      y: head.y - slope * i * 2 * size + Math.sin(i / 8) * 2.5 * size,
    }));
  }
  /** Without motion it's just there, on its way across. Calling it finds it somewhere else. */
  let posed = false;
  function pose() {
    const [from, to] = LAPS[lap].map(haven);
    Object.assign(head, to, { vx: 0, vy: 0 });
    trail({ x: 2 * to.x - from.x, y: 2 * to.y - from.y }, false);
    up = body = 1;
    posed = false;
    turn('swims');
  }
  /** Down it goes, quicker or slower, and on to where it'll come up next. */
  function sink(rate: number) {
    if (mood === 'dives' || mood === 'under') return;
    turn('dives');
    sinks = rate;
    // Away from a light that scared it.
    do lap = (lap + 1) % LAPS.length;
    while (rate > 6 && apart(haven(LAPS[lap][0]), light) < 60 * size);
    goal = haven(LAPS[lap][0]);
    hides = rate > 6 ? 0.8 : HIDES;
  }
  function dive() {
    if (mood === 'dives' || mood === 'under') return;
    water.push(head.x, head.y, 11 * size, 8);
    sink(9);
  }
  /**
   * Where to come up for a look at the light, a little way off it and below. Closer if it has to be, which it
   * does on a phone, where the Bay is small next to it. Nowhere if there's no room at all.
   */
  function beside(): Place | undefined {
    let best: Place | undefined;
    let most = 3.4;
    for (const side of [-1, 1])
      for (const near of [1, 0.82])
        for (const low of [10, 24, 38]) {
          const at = water.nearest(
            light.x + side * SHY_OF * near * size,
            light.y + low * size,
          );
          const room = ROOM.filter(([x, y]) =>
            water.wet(at.x + x * size, at.y + y * size),
          ).length;
          const off = Math.abs(apart(at, light) / size - 52 * near) / 14;
          const over = (head.x - light.x) * side < 0 ? 0.6 : 0;
          const fits = room - off - over - (near < 1 ? 0.7 : 0);
          if (fits > most) {
            most = fits;
            best = at;
          }
        }
    return best;
  }

  cover.addEventListener('click', (event) => {
    if (!stage.here(made) || made.state !== 'built') return;
    if (stage.still.matches) {
      lap = (lap + 1) % LAPS.length;
      pose();
      return;
    }
    // Enter calls it: the light goes out on the water and waits.
    const at =
      event.detail === 0
        ? haven(LAPS[lap][1])
        : { x: event.clientX + scrollX, y: event.clientY + scrollY };
    if (water.wet(at.x, at.y)) water.push(at.x, at.y, 9, -9);
    // A mouse stays where it is. After a tap or a key the light waits there by itself.
    if ((event as PointerEvent).pointerType !== 'mouse') {
      sent = at;
      stays = WAITS;
    }
    if (apart({ x: at.x, y: at.y + 18 * size }, head) < 34 * size) dive();
  });
  const WAYS: Record<string, Spot> = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
  };
  // The arrows move the light while the Bay has the focus. Everywhere else they scroll.
  cover.addEventListener('keydown', (event) => {
    const step = WAYS[event.key];
    if (!step || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const from = sent ?? haven(LAPS[1][1]);
    sent = water.nearest(from.x + step[0] * 36, from.y + step[1] * 36);
    stays = WAITS;
  });

  function live(dt: number) {
    since += dt;
    const dx = light.x - head.x;
    const dy = light.y - head.y;
    const far = Math.hypot(dx, dy);
    const fast = Math.hypot(light.vx, light.vy);
    const out = stage.here(made) && water.wet(light.x, light.y);
    quiet = out && fast < CALM ? quiet + dt : 0;
    const visible = mood === 'peeks' || mood === 'swims' || mood === 'looks';
    if (visible && out && fast > SCARY && far < CLOSE * size) dive();

    const spot = quiet > 0.45 ? beside() : undefined;
    const left = apart(goal, head);
    switch (mood) {
      case 'under':
        if (spot) {
          goal = spot;
          hides = Math.min(hides, 0.4);
        }
        if (since < hides || left > 14 * size) break;
        // Just its eyes above the water at first.
        trail(spot ? light : haven(LAPS[lap][1]), !!spot);
        turn('peeks');
        break;
      case 'peeks':
        if (since < 1.1) break;
        if (!spot) goal = haven(LAPS[lap][1]);
        turn('swims');
        break;
      case 'swims':
        if (spot) {
          const off = apart(spot, head);
          goal = spot;
          if (off < 16 * size) turn('looks');
          // It doesn't turn around for it, or come from afar: it goes below and comes up there.
          else if ((spot.x - head.x) * faces < 0 || off > 60 * size) sink(4);
        } else if (left < 6 * size) sink(2.4);
        break;
      case 'looks':
        if (!out || far > 120 * size) sink(3);
        else if (spot && apart(spot, head) > 32 * size) turn('swims');
        // It has seen enough.
        else if (since > 9) sink(4);
        break;
      case 'dives':
        if (since > 0.6) turn('under');
    }

    const wantsUp = mood === 'peeks' ? 0.44 : visible ? 1 : 0;
    const rate = mood === 'dives' || mood === 'under' ? sinks || 9 : 3.6;
    up += (wantsUp - up) * (1 - Math.exp(-dt * rate));
    const wantsBody = mood === 'swims' || mood === 'looks' ? 1 : 0;
    body += (wantsBody - body) * (1 - Math.exp(-dt * rate * 0.8));

    // Its way there, by water.
    water.aim(goal);
    const to = water.ahead(head, 60);
    const off = Math.hypot(to.x - head.x, to.y - head.y);
    const most =
      (mood === 'under' ? SLIPS : mood === 'swims' ? SWIMS : 0) * size;
    const want = Math.min(most, left * 2.2);
    const ease = 1 - Math.exp(-dt * (mood === 'under' ? 6 : 2.4));
    const pull = (d: number) => (off < 1 ? 0 : (d / off) * want);
    head.vx += (pull(to.x - head.x) - head.vx) * ease;
    head.vy += (pull(to.y - head.y) - head.vy) * ease;
    const x = head.x + head.vx * dt;
    const y = head.y + head.vy * dt;
    if (water.wet(x, y)) {
      head.x = x;
      head.y = y;
    } else {
      head.vx *= 0.5;
      head.vy *= 0.5;
      const back = water.nearest(head.x, head.y);
      head.x += (back.x - head.x) * ease;
      head.y += (back.y - head.y) * ease;
    }
    const [newest] = way;
    if (
      !newest ||
      Math.hypot(head.x - newest.x, head.y - newest.y) > 2 * size
    ) {
      way.unshift({ x: head.x, y: head.y });
      way.length = Math.min(way.length, 60);
    }

    const speed = Math.hypot(head.vx, head.vy);
    // What shows of it from above while it's below, and the ripples it makes on top.
    if (mood === 'under' && speed > 30)
      water.push(head.x, head.y, 8 * size, 38 * dt);
    else if (visible)
      water.push(
        head.x,
        head.y + 2,
        8 * size,
        (Math.sin(clock * 4) * 9 - speed * 0.45) * dt,
      );

    // It faces where it's going, or the light if it's looking at that.
    const eyes = mood === 'looks' || (visible && out && far < 150 * size);
    const aims = eyes ? dx : head.vx;
    if (Math.abs(aims) > 3)
      faces += (Math.sign(aims) - faces) * (1 - Math.exp(-dt * 7));
    // Its head is well above the water, so that's where it looks from.
    const nod = mood === 'looks' ? Math.sin(since * 2.1) * 0.25 : 0;
    const wantsLook = eyes
      ? Math.max(-1, Math.min(1, (dy + 33 * size) / 40)) + nod
      : 0;
    looks += (wantsLook - looks) * (1 - Math.exp(-dt * 6));
    blink -= dt;
    if (blink < -0.13) blink = 1.6 + ((clock * 7.7) % 1) * 3;
  }

  const fine = () => Math.max(0.82, size);
  const surface = ({ x, y }: Place) => y - water.height(x, y) * 0.5;
  /** One row of it: from here to there, at this height above the water, if that's above. */
  function row(from: number, to: number, waterline: number, high: number) {
    const thick = 0.36 * ROW * fine();
    if (high < 0 || to - from < 0.5) return;
    const { shine } = made;
    const at = waterline - high;
    const [a, b] = [from + thick, to - thick];
    renderer.stroke(a, at, Math.max(a, b), at, thick, thick, shine, shine);
  }

  function drawHump(at: Place, wide: number, tall: number, rises: number) {
    const pitch = ROW * fine();
    const thick = 5.6 * size;
    const sunk = (1 - rises) * tall;
    const waterline = surface(at);
    for (let high = pitch / 2; high < tall; high += pitch) {
      const outer = wide * Math.sqrt(1 - (high / tall) ** 2);
      const inside = tall - thick;
      const inner =
        high < inside
          ? Math.max(0, wide - thick) * Math.sqrt(1 - (high / inside) ** 2)
          : 0;
      if (inner < 1) row(at.x - outer, at.x + outer, waterline, high - sunk);
      else {
        row(at.x - outer, at.x - inner, waterline, high - sunk);
        row(at.x + inner, at.x + outer, waterline, high - sunk);
      }
    }
  }
  function drawTail(at: Place, rises: number, side: number) {
    const pitch = ROW * fine();
    const waterline = surface(at);
    const sway = Math.sin(clock * 2.4) * 2.4;
    const tall = 15 * size;
    for (let high = pitch / 2; high < tall; high += pitch)
      for (const [from, to] of tailAt(high / size)) {
        const bent = sway * (high / tall) ** 2;
        const a = at.x + (from + bent) * side * size;
        const b = at.x + (to + bent) * side * size;
        row(
          Math.min(a, b),
          Math.max(a, b),
          waterline,
          high - (1 - rises) * tall,
        );
      }
  }
  function drawHead() {
    const pitch = ROW * fine();
    // Turning round it gets narrow for a moment.
    const turned =
      (faces < 0 ? -1 : 1) * Math.max(0.35, Math.abs(faces)) * size;
    const longer = -looks * 4;
    const tall = (TALL + longer) * size;
    const sunk = (1 - up) * tall;
    const waterline = surface(head);
    const place = (x: number) => head.x + (x - 2) * turned;
    for (let high = pitch / 2; high < tall; high += pitch) {
      const at = high / size;
      const source =
        at < NECK + longer ? (at * NECK) / (NECK + longer) : at - longer;
      const eye = Math.abs(source - EYE.high) < EYE.tall && blink > 0;
      for (const [from, to] of headAt(source)) {
        // Its eye is a gap in the rows.
        const parts: Spans =
          eye && from < EYE.x && to > EYE.x
            ? [
                [from, EYE.x - EYE.wide],
                [EYE.x + EYE.wide, to],
              ]
            : [[from, to]];
        for (const part of parts) {
          const [a, b] = part.map(place);
          row(Math.min(a, b), Math.max(a, b), waterline, high - sunk);
        }
      }
    }
  }

  /** What there is of its body: each hump and its tail, where they are and how far out of the water. */
  function parts() {
    const spot = (behind: number): Place | undefined =>
      way[Math.round(behind / 2)];
    const rises = (at: Place, wide: number, i: number) => {
      // Only where there's room: not on land, and not behind its own neck.
      if (!water.wet(at.x - wide, at.y) || !water.wet(at.x + wide, at.y))
        return 0;
      const down = head.y - at.y;
      const aside = Math.abs(at.x - head.x);
      if (down > 0 && down < 44 * size && aside < wide + 3 * size) return 0;
      // They rise and sink one after the other.
      const wave = stage.still.matches
        ? 0.9
        : 0.68 + 0.32 * Math.sin(clock * 3.2 - i * 1.15);
      return Math.max(0, Math.min(1, body * 1.3 - 0.1 - i * 0.05)) * wave;
    };
    const humps = HUMPS.flatMap(({ behind, wide, tall }, i) => {
      const at = spot(behind);
      const high = at ? rises(at, wide * size, i) : 0;
      return at && high > 0.02
        ? [{ at, wide: wide * size, tall: tall * size, high }]
        : [];
    });
    const end = spot(TAIL);
    const before = spot(TAIL - 12);
    const high = end ? rises(end, 5 * size, 3) : 0;
    const tail =
      end && before && high > 0.02
        ? { at: end, high, side: before.x < end.x ? -1 : 1 }
        : undefined;
    return { humps, tail };
  }

  /** The water around it is darker, so it stands out. */
  function darken() {
    if (up <= 0.05) return;
    water.shade(head.x, head.y - 24 * size * up, 24 * size, up * 0.85);
    for (const { at, tall, high } of parts().humps)
      water.shade(at.x, at.y - tall * 0.4, 12 * size, high * 0.8);
  }

  return Object.assign(made, {
    measure() {
      plain.measure();
      size = Math.min(1.2, Math.max(0.72, base.scale() * 2.55));
      if (stage.still.matches) pose();
      else settle();
    },
    clear() {
      plain.clear();
      sent = null;
      if (stage.still.matches) pose();
      else settle();
    },
    lead(): Place | undefined {
      const at = pointed();
      // A finger that has just left still counts as pointing for a moment.
      if (at && stays < WAITS - 0.4) sent = null;
      return sent ?? at;
    },
    tick(dt: number, now: number) {
      plain.tick(dt, now);
      if (!laid.done) return;
      if (stage.still.matches) {
        if (posed) return;
        water.still();
        darken();
        water.flow(0, renderer);
        posed = true;
        return;
      }
      clock += dt;
      stays -= dt;
      if (stays < 0) sent = null;
      const steps = Math.max(1, Math.round(dt * 120));
      if (made.state === 'built')
        for (let i = 0; i < steps; i++) live(dt / steps);
      // The light leaves a wake as well.
      if (stage.here(made) && !stage.busy() && water.wet(light.x, light.y))
        water.push(
          light.x,
          light.y,
          7,
          -Math.min(500, Math.hypot(light.vx, light.vy)) * 0.24 * dt,
        );
      darken();
      if (made.top < view.scroll + view.tall * 1.2) water.flow(dt, renderer);
    },
    draw(frame: Frame) {
      plain.draw(frame);
      if (!laid.done || up < 0.01) return;
      const { humps, tail } = parts();
      for (const { at, wide, tall, high } of humps)
        drawHump(at, wide, tall, high);
      if (tail) drawTail(tail.at, tail.high, tail.side);
      drawHead();
      renderer.drawStrokes(made.color, 0, 0.6);
    },
  });
}
