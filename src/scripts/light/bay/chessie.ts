/**
 * Chesapeake Community Connect. The light builds the Bay and checks five places around it, and each passes.
 * Then Chessie comes up, the Bay's own sea serpent, which nobody wrote a test for. It's in the mood to play and
 * the light is its toy: it chases that around the Bay like a cat after a laser pointer, leaps over the land to
 * show off, and once the light holds still it comes up under it, balances it on its nose and flips it back.
 *
 * What it does is written as a script, like what the light does: `lives` is all of it, from the top.
 */
import type { Stage } from '../director';
import { light, type Script } from '../light';
import { does, type Frame } from '../piece';
import { pointer } from '../pointer';
import type { Color, Renderer } from '../render';
import type { Place } from '../rest';
import { view, within } from '../view';
import { createVoice } from '../voice';
import { arc, findJumps, type Arc, type Jump } from './leap';
import { clamp, mix, rise } from '../outline';
import { createChart } from './chart';
import { createPlaces } from './places';
import { createSerpent, LONG, type Coil, type Neck } from './serpent';
import { createSplash } from './splash';

type Spot = [x: number, y: number];
/** Where it shows itself first, in the drawing's units, and the ends of the Bay its body can lie towards. */
const HOME: Spot = [655, 1210];
const NORTH: Spot = [600, 250];
const SOUTH: Spot = [830, 1850];
/** Up the James River. */
const WEST: Spot = [300, 1760];
/** Where the light goes when it's called by key, one after the other. */
const CALLS: Spot[] = [
  [560, 1010],
  [640, 1420],
  [520, 640],
];

/** Its speed after the light, in units a second, and how fast it can change that. */
const RUNS = 165;
const PULLS = 560;
/** Seconds it stays up at least, and how long it waits for a light that does nothing. */
const STAYS = 5.2;
const WAITS = 6;
/** Seconds of chasing before it shows off, the first time and from then on. */
const CHASES = 2.8;
const AGAIN = 5;
/** Seconds a light has to hold still to be asking for it. */
const STILL = 0.32;
/** Seconds the light is on its nose. */
const HOLDS = 2;
/** The light holds still when it's slower than this, in px a second. */
const CALM = 90;
/** Seconds the light stays where a tap or a key has sent it. */
const SENT = 9;
/** How far apart its loops are, and how much closer they look up or down the page. */
const GAP = 28;
const FLAT = 0.9;
/**
 * Across the page its loops stand up this high. Up or down it, which is how the Bay runs, they'd be in a pile
 * that way: there its body lies on the water and winds this far to one side and the other instead.
 */
const HIGH = 13;
const LIES = 4;
const WINDS = 11;
/** How much paler than the water it is, 0 to 1. */
const PALE = 0.55;
/** How far from its nose the light sits, which is about half the light. */
const PERCH = 2.4;

export function createBay(renderer: Renderer, stage: Stage) {
  const base = createChart(renderer);
  const { made, cover, laid, water, onPage, pointed } = base;
  const plain = { ...made };
  const serpent = createSerpent(renderer);
  const splash = createSplash(renderer);
  const places = createPlaces(renderer, water);
  const checks = [...document.querySelectorAll<SVGPathElement>('[data-check]')];
  const voice = createVoice('[data-sighting]', stage);

  let size = 1;
  let clock = 0;
  let jumps: Jump[] = [];
  let last: Jump | undefined;

  /** Where its neck comes out of the water, how that moves and where to. */
  const at = { x: 0, y: 0, vx: 0, vy: 0 };
  let goal: Place | undefined;
  /** The way it came, newest first, a spot every other unit, for its body to follow. */
  let way: Place[] = [];
  /** How far its humps have rolled along that, in humps. */
  let roll = 0;
  /** How it holds itself, and how it means to. */
  const now = {
    up: 0,
    body: 0,
    high: 34,
    lean: 4,
    nod: 0,
    mouth: 0,
    faces: -1,
  };
  const want = { ...now };
  let rises = 0;
  let look: Place = light;
  let blinks = 2;
  let open = 1;
  /** It's in the air: the way through that, and how far along its nose is. */
  let flight: { way: Arc; far: number; faces: number } | undefined;

  /** It has the light on its nose, and 0 to 1 how firmly. */
  let has = false;
  let grip = 0;
  /** Where the visitor has sent the light, by tap or by key, and for how long still. */
  let sent: Place | undefined;
  let stays = 0;
  let calls = 0;
  /** Seconds the light has held still, and where it was when they last finished playing. */
  let quiet = 0;
  let done: Place | undefined;
  /** It has leapt already since it came up. */
  let again = false;
  /** It has yet to show itself. */
  let greets = true;
  let was = false;
  /** The light has set off to check the places. */
  let checking = false;
  let life: Script = lives();

  const apart = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);
  /** The same along its body, which is seen from the side. */
  const along = (a: Place, b: Place) =>
    Math.hypot(a.x - b.x, (a.y - b.y) / FLAT);
  const haven = ([x, y]: Spot) => {
    const spot = onPage(x, y);
    return water.nearest(spot.x, spot.y);
  };
  /** Where the visitor has the light, if that's on the Bay. */
  const toy = () =>
    stage.here(made) && made.state === 'built'
      ? (sent ?? pointed())
      : undefined;
  /** The light is out on the water, and has done something since they last played. */
  const tempted = () =>
    !!toy() && !has && (!done || apart(done, light) > 20 * size);

  const doing = () => {
    if (flight) return 'leaps';
    if (has) return 'balances';
    return now.up > 0.5 ? 'up' : 'under';
  };

  // --------------------------------------------------------------------------------- What it does
  function* pause(seconds: number, meanwhile?: (t: number) => void): Script {
    for (let t = 0; t < seconds;) {
      t += yield;
      meanwhile?.(t);
    }
  }
  function* lives(): Script {
    // First the checks. This isn't one of them.
    while (!places.done()) yield;
    yield* pause(0.18);
    for (;;) {
      while (!greets && !tempted()) yield;
      again = false;
      // By itself it comes up in the open. Otherwise some way off, so there's something to chase.
      yield* surface(tempted() ? near(62) : haven(HOME));
      greets = false;
      let until = clock + STAYS;
      for (let idle = 0; clock < until || (toy() && idle < WAITS);) {
        if (tempted()) {
          yield* play();
          idle = 0;
          until = clock + STAYS;
          continue;
        }
        idle += yield;
        watch(idle);
      }
      yield* sink();
    }
  }
  function* play(): Script {
    let chased = again ? CHASES - AGAIN : 0;
    for (let t = 0; toy();) {
      const dt = yield;
      t += dt;
      chased += dt;
      const close = chase() < 24;
      if (chased > CHASES || (close && quiet > STILL && t > 0.7)) break;
    }
    if (!toy()) return;
    yield* jump();
    again = true;
    // It gives the light a moment to come to rest.
    for (let t = 0; t < 0.3 && quiet < STILL;) t += yield;
    if (toy() && quiet > STILL && (yield* juggle())) return;
    if (now.up < 0.5) yield* surface(at);
  }

  /** Comes up out of the water, with its body behind it. */
  function* surface(spot: Place): Script {
    lie(spot);
    splash.throw(spot, 12, 9 * size, 120 * size);
    water.push(spot.x, spot.y, 9 * size, -9);
    Object.assign(want, { up: 1, body: 1, high: 34, lean: 4, mouth: 0 });
    yield* pause(0.4, () => regard(light));
  }
  function* sink(): Script {
    goal = undefined;
    Object.assign(want, { up: 0, body: 0, mouth: 0, nod: 0.1 });
    water.push(at.x, at.y, 9 * size, 7);
    yield* pause(1);
  }
  /** Upright, with its eyes on the light. If that's right there and does nothing, it asks for more. */
  function watch(idle: number) {
    goal = undefined;
    const asks = !!toy() && idle > 1 && (idle % 1.9) / 1.9 < 0.3;
    const hop = asks ? Math.sin(((idle % 1.9) / 0.57) * Math.PI) : 0;
    const breath = Math.sin(clock * 1.7);
    Object.assign(want, {
      up: 1,
      body: 1,
      high: 34 + breath + hop * 7,
      lean: 4 - hop * 3,
      mouth: asks ? 0.9 : 0,
    });
    regard(light);
  }
  /** After it, stretched out low. Returns how far off the light still is, in units. */
  function chase() {
    const fast = clamp(Math.hypot(at.vx, at.vy) / size / 90);
    goal = water.nearest(light.x - now.faces * 20 * size, light.y + 24 * size);
    const off = apart(serpent.nose(neck()), light) / size;
    Object.assign(want, {
      up: 1,
      body: 1,
      high: mix(31, 18, fast),
      lean: mix(5, 15, fast),
      // It snaps at it when it's close.
      mouth: off < 30 ? 0.5 + 0.5 * Math.sin(clock * 16) : 0.3 * fast,
    });
    regard(light);
    return Math.min(off, apart(goal, at) / size);
  }
  /** Over the land, all of it, and back in. */
  function* jump(): Script {
    const chosen = choose();
    if (!chosen) return;
    last = chosen;
    const { from, to } = chosen;
    // Like a cat: down, a wiggle, and then it's off.
    goal = undefined;
    yield* pause(0.42, () => {
      Object.assign(want, { high: 7, lean: 10, mouth: 0, nod: -0.1 });
      want.faces = to.x < from.x ? -1 : 1;
    });
    Object.assign(want, { up: 0, body: 0 });
    yield* pause(0.2);
    const [x, y] = [at.x, at.y];
    yield* pause(0.22, (t) => {
      at.x = mix(x, from.x, rise(t, 0, 0.2));
      at.y = mix(y, from.y, rise(t, 0, 0.2));
      water.push(at.x, at.y, 7 * size, 1.2);
    });

    const air = arc(chosen);
    const faces = to.x < from.x ? -1 : 1;
    const nose = 30 * size;
    const crossed = [false, false, false];
    const over = (i: number, spot: Place, count: number, fast: number) => {
      if (crossed[i]) return;
      crossed[i] = true;
      splash.throw(spot, count, 11 * size, fast * size, faces * 0.18);
      water.push(spot.x, spot.y, 12 * size, i ? 10 : -10);
    };
    for (let t = -0.05; ;) {
      t += yield;
      const far = air.after(t) - nose;
      flight = { way: air, far, faces };
      Object.assign(at, air.spot(clamp(far, 0, air.long)));
      if (far > -nose) over(0, from, 26, 190);
      if (far > air.long - nose) over(1, to, 34, 230);
      if (far > air.long + LONG * 0.85 * size) over(2, to, 10, 150);
      if (far > air.long + (LONG + 12) * size) break;
    }
    flight = undefined;
    Object.assign(at, to, { vx: 0, vy: 0 });
    now.up = now.body = rises = 0;
  }
  /** Comes up under the light, has it on its nose for a while, and gives it back. False if it got away. */
  function* juggle(): Generator<void, boolean, number> {
    const spot = beneath(light);
    lie(spot);
    const side = light.x < spot.x ? -1 : 1;
    const high = clamp((spot.y - light.y) / size - 26, 12, 42);
    Object.assign(now, { faces: side, nod: -1.1, high: high - 4 });
    Object.assign(want, { faces: side, nod: -1.1, high, lean: 2, mouth: 0 });
    splash.throw(spot, 14, 9 * size, 130 * size);
    water.push(spot.x, spot.y, 9 * size, -9);
    Object.assign(want, { up: 1, body: 1 });
    look = light;
    for (let t = 0; t < 0.9;) {
      t += yield;
      // Moving again? Then that's what it goes after.
      if (!toy() || quiet === 0) return false;
      if (now.up > 0.72 && perch().y < light.y + 4) break;
    }
    if (apart(perch(), light) > 22 * size) return false;
    has = true;
    grip = 0;
    stage.perform(made, isHeld());
    voice.say('Chessie balances the light on its nose');
    const held = toy() ?? light;
    const from = { ...held };
    let t = 0;
    while (t < HOLDS && has) {
      t += yield;
      want.lean = 2 + Math.sin(t * 3.4) * 4;
      want.nod = -1.12 + Math.sin(t * 3.4 + 0.7) * 0.1;
      want.high = high + Math.sin(t * 6.8) * 1.4;
      const to = toy();
      if (t > 0.45 && to && apart(to, from) > 26 * size) break;
    }
    // Down for a swing, and up with it.
    Object.assign(want, { high: high - 9, nod: -0.75 });
    yield* pause(0.17);
    Object.assign(want, { high: high + 7, nod: -1.4 });
    now.nod = mix(now.nod, -1.4, 0.5);
    yield* pause(0.07);
    has = false;
    yield* pause(1.1, (s) => {
      if (s > 0.12) {
        want.high = 34;
        want.lean = 4;
        regard(light);
      }
      // Pleased with itself.
      want.mouth = s > 0.2 ? 0.8 : 0;
    });
    done = { x: light.x, y: light.y };
    voice.say('and flips it back to you');
    return true;
  }
  /** The light lies on its nose. `tick` keeps it there, since that's where its nose is known. */
  function* isHeld(): Script {
    while (has) yield;
    const from = { x: light.x, y: light.y };
    const lasts = 0.62;
    const high = 34 * size;
    for (let t = 0; t < lasts;) {
      const dt = yield;
      t += dt;
      const u = Math.min(1, t / lasts);
      const to = within(toy() ?? made.rest());
      const x = mix(from.x, to.x, u);
      const y = mix(from.y, to.y, u) - 4 * high * u * (1 - u);
      light.vx = (x - light.x) / dt;
      light.vy = (y - light.y) / dt;
      light.x = x;
      light.y = y;
    }
    light.vx *= 0.4;
    light.vy *= 0.4;
  }

  // -------------------------------------------------------------------------------- Where it goes
  /** The way by water from one spot towards another, a spot every other unit of its body. */
  function walk(from: Place, to: Place, far: number) {
    const step = 2 * size;
    const spots = [{ x: from.x, y: from.y }];
    water.aim(to);
    for (let gone = 0; gone < far; gone += step) {
      const here = spots[spots.length - 1];
      const next = water.ahead(here, 40);
      const off = along(next, here);
      if (off < 1) break;
      const part = Math.min(1, step / off);
      spots.push({
        x: mix(here.x, next.x, part),
        y: mix(here.y, next.y, part),
      });
    }
    return spots;
  }
  /** Down the Bay if there's any of that left, or else up: this way its body is in front of its neck. */
  function towards(from: Place) {
    const south = haven(SOUTH);
    return south.y - from.y > 9 * size ? south : haven(NORTH);
  }
  /** Puts it there, below the water, with its body along the way it could have come. */
  function lie({ x, y }: Place) {
    const spot = water.nearest(x, y);
    Object.assign(at, spot, { vx: 0, vy: 0 });
    // The first of these that all of it fits along. This way it's in front of its neck, if there's room.
    way = [];
    for (const end of [SOUTH, WEST, NORTH]) {
      const spots = walk(spot, haven(end), (LONG + 6) * size);
      if (spots.length > way.length) way = spots;
      if (way.length > LONG / 2 + 1) break;
    }
    goal = undefined;
    now.up = now.body = rises = 0;
    now.faces = want.faces = light.x < spot.x ? -1 : 1;
  }
  /** A spot this many units from the light by water. */
  function near(far: number) {
    const from = water.nearest(light.x, light.y);
    const long = far * size;
    const spots = walk(from, towards(from), long / FLAT);
    return spots.find((spot) => apart(spot, from) > long) ?? spots[0];
  }
  /** Where it has to come up to have the light on its nose, or as near to that as there's water. */
  function beneath({ x, y }: Place) {
    let best = water.nearest(x, y + 52 * size);
    let least = Infinity;
    for (let high = 40; high <= 68; high += 4)
      for (const side of [-1, 1])
        for (const off of [11, 6, 16]) {
          const ideal = { x: x + side * off * size, y: y + high * size };
          const spot = water.nearest(ideal.x, ideal.y);
          const cost =
            apart(spot, ideal) * 3 +
            Math.abs(high - 54) * size +
            Math.abs(off - 11) * size +
            (side === now.faces ? 6 * size : 0);
          if (cost < least) {
            least = cost;
            best = spot;
          }
        }
    return best;
  }
  /** The leap that fits best: close by, on screen, down near the light, and not the same one twice. */
  function choose() {
    let best: Jump | undefined;
    let least = Infinity;
    const top = view.scroll + 8;
    const bottom = view.scroll + view.tall - 8;
    for (const each of jumps) {
      const { from, to, high, cost } = each;
      if ((from.y + to.y) / 2 - high - 12 * size < top) continue;
      if (Math.max(from.y, to.y) > bottom) continue;
      const sum =
        apart(from, at) +
        apart(to, light) * 1.3 +
        cost +
        (each === last ? 80 * size : 0);
      if (sum < least) {
        least = sum;
        best = each;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------------------------- How it moves
  /** Turns to something, and nods up or down to it. */
  function regard(to: Place) {
    look = to;
    const dx = to.x - at.x;
    if (Math.abs(dx) > 9 * size) want.faces = Math.sign(dx);
    const eyes = at.y - (now.high + 6) * size;
    const angle = Math.atan2(to.y - eyes, Math.abs(dx) + 14 * size);
    want.nod = clamp(angle, -0.75, 0.42);
  }
  function move(dt: number) {
    clock += dt;
    // Up like a cork, down like a stone.
    const [pull, drag] = want.up > 0.5 ? [120, 13] : [260, 30];
    rises += ((want.up - now.up) * pull - rises * drag) * dt;
    now.up = Math.max(0, now.up + rises * dt);
    const eased = (rate: number) => 1 - Math.exp(-dt * rate);
    now.body += (want.body - now.body) * eased(want.body > 0.5 ? 4.5 : 9);
    now.high += (want.high - now.high) * eased(11);
    now.lean += (want.lean - now.lean) * eased(8);
    now.nod += (want.nod - now.nod) * eased(12);
    now.mouth += (want.mouth - now.mouth) * eased(20);
    now.faces += (want.faces - now.faces) * eased(11);
    blinks -= dt;
    if (blinks < -0.12) blinks = 1.8 + Math.random() * 3;
    open += ((blinks < 0 ? 0 : 1) - open) * eased(40);
    if (flight) return;

    let wantX = 0;
    let wantY = 0;
    if (goal) {
      water.aim(goal);
      const to = water.ahead(at, 60);
      const off = apart(to, at);
      // It has weight: it's a little late in slowing down.
      const speed = Math.min(RUNS * size, apart(goal, at) * 5);
      if (off > 1) {
        wantX = ((to.x - at.x) / off) * speed;
        wantY = ((to.y - at.y) / off) * speed;
      }
    }
    const [ax, ay] = [wantX - at.vx, wantY - at.vy];
    const change = Math.hypot(ax, ay);
    const most = PULLS * size * dt;
    const part = change > most ? most / change : 1;
    at.vx += ax * part;
    at.vy += ay * part;
    const x = at.x + at.vx * dt;
    const y = at.y + at.vy * dt;
    if (water.wet(x, y)) {
      at.x = x;
      at.y = y;
    } else {
      // Along the shore.
      const back = water.nearest(x, y);
      at.vx *= 0.8;
      at.vy *= 0.8;
      at.x += (back.x - at.x) * eased(20);
      at.y += (back.y - at.y) * eased(20);
    }
    const fast = Math.hypot(at.vx, at.vy);
    roll += (0.2 + (fast / (GAP * size)) * 0.6) * dt;
    if (!way.length || along(at, way[0]) > 2 * size) {
      way.unshift({ x: at.x, y: at.y });
      way.length = Math.min(way.length, LONG / 2 + 6);
    }
    if (now.up > 0.2)
      water.push(
        at.x,
        at.y + 2,
        8 * size,
        (Math.sin(clock * 5) * 9 - (fast / size) * 0.5) * dt,
      );
  }

  // --------------------------------------------------------------------------------- How it looks
  const surfaceAt = ({ x, y }: Place) => y - water.height(x, y) * 0.5;
  const neck = (): Neck => ({
    at,
    water: surfaceAt(at),
    faces: now.faces,
    up: now.up,
    high: now.high,
    lean: now.lean,
    nod: now.nod,
    look,
    open,
    mouth: now.mouth,
  });
  /** Where the light is while it's on its nose. */
  function perch(): Place {
    const { x, y } = serpent.nose(neck());
    return { x: x + Math.sin(clock * 6.1) * 0.7 * size, y: y - PERCH * size };
  }
  /** A spot along its body, this many units behind its neck, if that much of it is out yet. */
  function spine(behind: number): Place | undefined {
    const first = way[0] ?? at;
    const i = Math.max(0, behind * size - along(at, first)) / (2 * size);
    const a = way[Math.floor(i)];
    const b = way[Math.floor(i) + 1];
    return a && b && { x: mix(a.x, b.x, i % 1), y: mix(a.y, b.y, i % 1) };
  }
  /** 0 where its body goes across the page, 1 where it goes up or down it. */
  function lies(behind: number, spot: Place) {
    const before = spine(behind - 6) ?? spot;
    const steep =
      Math.abs(before.y - spot.y) / Math.max(0.1, apart(before, spot));
    return rise(steep, 0.3, 0.8);
  }
  /** Where a part of its body is, to the side of the way it came: one loop to the left, the next to the right. */
  function aside(behind: number, spot: Place, lying: number): Place {
    const wave = Math.PI * (behind / GAP - roll);
    const off = -Math.cos(wave - Math.PI / 4) * WINDS * lying;
    return { x: spot.x + off * rise(behind, 4, 22) * size, y: spot.y };
  }
  /** 0 to 1: whether a part of its body can be out there. Right behind an upright head it'd look like a hat. */
  function clear({ x, y }: Place) {
    const upright = rise(now.high, 20, 28);
    const above = rise((at.y - y) / size, 12, 22);
    const beside = rise(Math.abs(x - at.x) / size, 22, 34);
    return 1 - upright * above * (1 - beside);
  }
  /** 0 to 1: how much room there is for it. Where its body turns back, what's nearer its head goes over the rest. */
  function room(behind: number, place: Place, coils: Coil[]) {
    let most = 1;
    for (const { at: there, behind: before, out } of coils) {
      if (before > behind - 18) break;
      const off = rise(apart(there, place) / size, 9, 15);
      most = Math.min(most, 1 - out * (1 - off));
    }
    return most;
  }
  /** Its body from the neck on, and how far each part of it is out of the water. */
  function winding() {
    const coils: Coil[] = [];
    for (let behind = 2; behind < LONG; behind += 1.1) {
      const spot = spine(behind);
      if (!spot) break;
      const lying = lies(behind, spot);
      // A tail that stands up begins here.
      if (behind > LONG - 6 && lying < 0.5) break;
      const place = aside(behind, spot, lying);
      const out =
        rise(behind, mix(6, 0, lying), mix(20, 6, lying)) *
        clamp(now.body * 1.8 - (behind / LONG) * 0.8) *
        clear(place) *
        room(behind, place, coils);
      const wave = Math.sin(2 * Math.PI * (behind / GAP - roll));
      const high = wave * mix(HIGH, LIES, lying) + mix(1, 0.4, lying);
      coils.push({
        at: place,
        water: surfaceAt(place),
        high: mix(-9, high, out),
        behind,
        out,
        // The feet of a loop that stands are in the water sooner than the back of one that lies.
        shows: mix(-9, high, out) > mix(-1, -4.2, lying),
      });
    }
    return coils;
  }
  /** What's out of the water of it in one piece. */
  function loopsOf(coils: Coil[]) {
    const loops: Coil[][] = [[]];
    for (const coil of coils)
      if (coil.shows) loops[loops.length - 1].push(coil);
      else if (loops[loops.length - 1].length) loops.push([]);
    return loops.filter(({ length }) => length > 3);
  }
  function drawSwimming() {
    const coils = winding();
    const loops = loopsOf(coils);
    const spot = spine(LONG - 3);
    // Up or down the page its tail lies on the water like the rest of it. Across, it stands up.
    const flat = spot ? rise(lies(LONG - 3, spot), 0.3, 0.7) : 0;
    const flukeOf = (loop: Coil[]) => {
      const { behind, out } = loop[loop.length - 1];
      return behind > LONG - 4 ? flat * out : 0;
    };
    const [first] = loops;
    // Where its body comes towards us from its neck, the two are one.
    const joins =
      first?.[0].behind < 5 &&
      first[Math.min(8, first.length - 1)].at.y > at.y &&
      first[first.length >> 1].at.y > at.y;
    const parts = [
      {
        y: at.y + 0.5,
        draw: () =>
          joins
            ? serpent.drawNeck(neck(), first, flukeOf(first))
            : serpent.drawNeck(neck()),
      },
    ];
    for (const loop of joins ? loops.slice(1) : loops)
      parts.push({
        y: loop[loop.length >> 1].at.y,
        draw: () => serpent.drawLoop(loop, flukeOf(loop)),
      });
    if (spot && flat < 0.95) {
      const end = aside(LONG - 3, spot, lies(LONG - 3, spot));
      const before = spine(LONG - 14) ?? spot;
      const side = end.x - spot.x + (spot.x - before.x) * 2;
      parts.push({
        y: end.y,
        draw: () =>
          serpent.drawTail({
            at: end,
            water: surfaceAt(end),
            high:
              (1 - flat) *
              clamp(now.body * 1.8 - 0.8) *
              clear(end) *
              room(LONG, end, coils),
            side: side > 0 ? -1 : 1,
            sway: Math.sin(clock * (want.high < 10 ? 19 : 3.4)),
          }),
      });
    }
    // What's further down the page is in front.
    for (const part of parts.sort((a, b) => a.y - b.y)) part.draw();
  }
  function drawFlying({ way: air, far }: NonNullable<typeof flight>) {
    const count = 44;
    serpent.drawLeap({
      beads: Array.from({ length: count + 1 }, (_, i) =>
        air.spot(far - (i / count) * LONG * size),
      ),
      look: light,
      mouth: 0.6,
    });
  }

  // ------------------------------------------------------------------------------------- The visitor
  cover.addEventListener('click', (event) => {
    if (!stage.here(made) || made.state !== 'built') return;
    calls += 1;
    if (stage.still.matches) {
      pose();
      return;
    }
    // A click that comes from nowhere on the page is a key.
    const byKey = event.detail === 0;
    voice.after(byKey);
    const spot = byKey
      ? haven(CALLS[(calls - 1) % CALLS.length])
      : { x: event.clientX + scrollX, y: event.clientY + scrollY };
    if (water.wet(spot.x, spot.y)) water.push(spot.x, spot.y, 9, -9);
    done = undefined;
    // A mouse stays where it is. After a tap or a key the light waits there by itself.
    if (byKey || pointer.touch) {
      sent = spot;
      stays = SENT;
    }
    voice.say('Here comes Chessie');
  });
  // A finger that has been leading it leaves the light where it lifts off.
  cover.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'mouse' || !toy()) return;
    sent = { x: event.clientX + scrollX, y: event.clientY + scrollY };
    stays = SENT;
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
    const from = sent ?? haven(CALLS[1]);
    sent = water.nearest(from.x + step[0] * 36, from.y + step[1] * 36);
    stays = SENT;
    voice.after(true);
  });

  // ------------------------------------------------------------------------------------- The piece
  function settle() {
    now.up = now.body = rises = 0;
    want.up = want.body = 0;
    flight = undefined;
    goal = undefined;
    has = false;
    sent = done = undefined;
    greets = true;
    again = false;
    was = false;
    splash.clear();
    voice.hush();
    life = lives();
  }
  /** Without motion it's just there, with the light on its nose. Calling it finds it somewhere else. */
  let posed = false;
  function pose() {
    const spots = [HOME, ...CALLS.slice(0, 2)];
    lie(haven(spots[calls % spots.length]));
    Object.assign(now, { up: 1, body: 1, high: 30, lean: 3, nod: -1.1 });
    now.mouth = 0;
    now.faces = calls % 2 ? 1 : -1;
    open = 1;
    roll = 0.3;
    clock = 0;
    look = perch();
    posed = false;
  }
  const begin = () => (stage.still.matches ? pose() : settle());
  cover.hidden = false;

  return Object.assign(made, {
    measure() {
      plain.measure();
      const scale = base.scale();
      size = 2.57 * Math.min(1.2, Math.max(0.72, scale * 2.55));
      const start = onPage(0, 0);
      const end = onPage(963, 2000);
      jumps = findJumps(
        water,
        { left: start.x, top: start.y, right: end.x, bottom: end.y },
        size,
      );
      last = undefined;
      places.fit(
        checks.map(({ dataset }) => {
          const [x, y] = (dataset.check ?? '').split(' ').map(Number);
          return onPage(x, y);
        }),
        Math.min(2.3, Math.max(1.5, scale * 5)),
      );
      begin();
    },
    finish() {
      plain.finish();
      places.finish();
    },
    clear() {
      plain.clear();
      places.clear();
      checking = false;
      calls = 0;
      begin();
    },
    keep: () => made.state === 'built',
    lead(): Place | undefined {
      if (stage.still.matches) return perch();
      const spot = pointed();
      // A finger that has just left still counts as pointing for a moment.
      if (spot && stays < SENT - 0.4) sent = undefined;
      return sent ?? spot;
    },
    tick(dt: number, time: number) {
      plain.tick(dt, time);
      voice.tick(dt);
      if (!laid.done) return;
      if (stage.still.matches) {
        if (posed) return;
        water.still();
        water.flow(0, renderer);
        posed = true;
        return;
      }
      const here = stage.here(made);
      if (made.state === 'built' && !places.done()) {
        if (checking) {
          if (!stage.busy()) places.carryOn(dt);
        } else if (here && !stage.busy()) {
          checking = true;
          stage.perform(made, places.check());
        }
      }
      places.tick(dt);
      if (made.state === 'built') {
        // Someone who comes back gets to see it as well.
        if (here && !was && now.up < 0.1) greets = true;
        was = here;
        if (!stage.busy()) has = false;
        const calm = here && Math.hypot(light.vx, light.vy) < CALM;
        quiet = calm ? quiet + dt : 0;
        // While they play the light stays.
        stays -= flight || has ? 0 : dt;
        if (stays < 0) sent = undefined;
        const steps = Math.max(1, Math.round(dt * 120));
        for (let i = 0; i < steps; i++) {
          life.next(dt / steps);
          move(dt / steps);
        }
        if (has) {
          grip = Math.min(1, grip + dt / 0.14);
          const { x, y } = within(perch());
          light.x = mix(light.x, x, grip);
          light.y = mix(light.y, y, grip);
          light.vx = light.vy = 0;
        }
      }
      does(made.element, places.done() ? doing() : `${places.passed()} passed`);
      splash.tick(dt);
      // The light leaves a wake as well.
      if (here && !stage.busy() && water.wet(light.x, light.y))
        water.push(
          light.x,
          light.y,
          7,
          -Math.min(500, Math.hypot(light.vx, light.vy)) * 0.24 * dt,
        );
      if (made.top < view.scroll + view.tall * 1.2) water.flow(dt, renderer);
    },
    draw(frame: Frame) {
      plain.draw(frame);
      if (!laid.done) return;
      const { color, shine } = made;
      places.draw(color, shine);
      const pale = color.map((part) => mix(part, 1, PALE)) as Color;
      serpent.dress({
        color: pale,
        shine,
        size,
        pitch: 1.2 * size,
        lamp: light,
      });
      if (flight) drawFlying(flight);
      else if (now.up > 0.01 || now.body > 0.02) drawSwimming();
      splash.draw(color, shine);
    },
  });
}
