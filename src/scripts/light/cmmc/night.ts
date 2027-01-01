/**
 * CMMC audit program: the night shift. The light builds an office tower at night, floor by floor, with a
 * computer behind each of its hundred and five windows. Then it goes round like the night guard's flashlight.
 * Most wake up, are fine and go back to sleep. A few are still up: those lean out and watch the light, until
 * someone puts them to bed. When it rushes at them they hide, and peek over the sill. Once the last one
 * sleeps, everyone says thanks.
 *
 * Who's up is made up, and other ones are the next night. It only shows what a check is like.
 */
import type { Stage } from '../director';
import { build, goTo, light, type Build, type Script } from '../light';
import { motion } from '../motion';
import { passOver, plan } from '../path';
import {
  block,
  does,
  extentOf,
  find,
  piece,
  show,
  wipe,
  type Frame,
} from '../piece';
import { pointer } from '../pointer';
import type { Renderer } from '../render';
import type { Box, Place } from '../rest';
import { view, within } from '../view';
import { createVoice } from '../voice';
import {
  ASLEEP,
  drawGuys,
  fits,
  SIZE,
  sizeOf,
  sleepily,
  type Kind,
  type Pose,
} from './guys';
import { clamp, mix, rise } from '../outline';
import { COLUMNS, COMPUTERS, createTower, FLOORS } from './tower';

/** Who's up the first night, and in which window, from the top left. */
const FIRST: [kind: Kind, column: number, floor: number][] = [
  ['tiny', 5, 1],
  ['box', 1, 4],
  ['classic', 4, 7],
  ['laptop', 1, 10],
  ['wide', 5, 12],
];
/** How many floors the light looks at in one crossing, and how close it has to come to wake someone, in floors. */
const AT_ONCE = 2;
const WAKES = 0.88;
/** The light rushes at them when it's this fast and this close, in floors. A calm hand never gets there. */
const RUSH = 15;
const SCARED = 3.6;
/** Then they hide. Their eyes are back over the sill after this long, and the rest of them once it's calm. */
const PEEKS = 0.27;
const HIDES: Record<Kind, number> = {
  box: 1.35,
  laptop: 1.9,
  classic: 1.5,
  wide: 1.6,
  tiny: 1.15,
};
/** How far their eyes are open then. */
const WIDE = 1.12;
/** Seconds of peace before the next night. */
const PEACE = 7;
/** Seconds the light stays where a tap has sent it. */
const WAITS = 3;
/** How far each leans out, in px at full size. */
const LEANS: Record<Kind, number> = {
  box: 17,
  laptop: 9,
  classic: 12,
  wide: 13,
  tiny: 20,
};

interface Guy {
  kind: Kind;
  id: number;
  /** The light has been by. How long ago, and since it was put to bed: below 0 it hasn't been. */
  up: boolean;
  since: number;
  slept: number;
  /** 0 in its window to 1 leaning out, with a spring. */
  out: number;
  speed: number;
  /** When the light last rushed at it, until when it hides, and 0 to 1 how far it peeks over the sill. */
  rushed: number;
  hides: number;
  peek: number;
  /** It went down behind the sill, and hasn't come out again. */
  behind: boolean;
  /** Someone has called it, so it holds still. */
  called: boolean;
  leanX: number;
  leanY: number;
  lookX: number;
  lookY: number;
  tilt: number;
  open: number;
  blinks: number;
}

/** `own`: it's at the top of the project's own page. There it's finished once it's built, without the round. */
export function createCmmc(
  renderer: Renderer,
  stage: Stage,
  { own = false } = {},
) {
  const words = block('cmmc', 'words', 0.42);
  const made = piece(renderer, 'cmmc', [words]);
  const plain = { ...made };
  const room = find('[data-tower]');
  const reach = find<HTMLButtonElement>('[data-reach]');
  const voice = createVoice('[data-status]', stage);
  const tower = createTower(renderer);
  const laid: Build = { clock: -1, done: false };
  const round: Build = { clock: -1, done: false };
  const rooms = new Uint8Array(COMPUTERS * 8);

  let guys: Guy[] = [];
  /** For each window, how long ago the light woke whoever is in it, and how they say thanks. */
  const woken = new Float32Array(COMPUTERS).fill(99);
  const thanks = new Float32Array(COMPUTERS).fill(99);
  let clock = 0;
  /** The same for what they do by themselves, which the visitor can pause. */
  let idles = 0;
  let peace = 0;
  /** Until then nobody ducks: the light has only just finished its round. */
  let calm = 0;
  let focused = false;
  let was: Place = { x: 0, y: 0 };
  let sent: Place | null = null;
  let stays = 0;
  let size = 1;

  const appear = (list: typeof FIRST) => {
    guys = list.map(([kind, column, floor], i) => ({
      kind,
      id: floor * COLUMNS + column,
      up: false,
      since: 0,
      slept: -1,
      out: 0,
      speed: 0,
      rushed: -9,
      hides: 0,
      peek: 0,
      behind: false,
      called: false,
      leanX: 0,
      leanY: 0,
      lookX: 0,
      lookY: 0,
      tilt: 0,
      open: 0,
      blinks: 1.4 + i * 0.8,
    }));
  };
  const waiting = () => guys.filter(({ slept }) => slept < 0);
  const gone = ({ kind, slept }: Guy) => slept > ASLEEP[kind];
  /** The sill it holds on to, from hand to hand. */
  function sillOf({ id }: Guy) {
    const pane = tower.made?.windows[id];
    if (!pane) return { left: 0, right: 0, y: 0 };
    const { left, right, bottom } = pane;
    return { left: left - 2 * size, right: right + 2 * size, y: bottom };
  }
  /** The middle of its case, leaning out: right above its sill. */
  function place(guy: Guy): Place {
    const { x } = tower.middle(guy.id);
    const under = guy.kind === 'laptop' ? 10 : 5;
    return {
      x: x + guy.leanX * size,
      y:
        sillOf(guy).y -
        (sizeOf(guy.kind).tall / 2 + under) * size +
        guy.leanY * size,
    };
  }

  function live(guy: Guy, dt: number) {
    const { x, y } = place(guy);
    const dx = light.x - x;
    const dy = light.y - y;
    const far = Math.hypot(dx, dy);
    const { kind } = guy;
    const floor = tower.made?.floor ?? SIZE;
    const speed = Math.hypot(light.vx, light.vy);
    const fast = speed / floor;
    guy.since += dt;
    if (guy.slept >= 0) guy.slept += dt;
    const awake = guy.slept < 0;

    // Straight at it, and fast: down it goes. Then it has a look, whatever the light does.
    const near = far < SCARED * floor;
    const at = (light.vx * -dx + light.vy * -dy) / Math.max(1, far * speed);
    const free = awake && !guy.called && !stage.busy() && clock > calm;
    if (free && near && fast > RUSH && at > 0.5 && clock - guy.rushed > 1) {
      guy.rushed = clock;
      guy.hides = clock + HIDES[kind];
      guy.behind = true;
      guy.peek = 0;
    }
    // It only comes out again once the light has been calm for a while.
    if (guy.hides > clock && near && fast > RUSH * 0.6)
      guy.hides = Math.max(guy.hides, clock + 0.5);
    const hides = guy.hides > clock && !guy.called;
    const looks = hides && clock - guy.rushed > PEEKS;
    guy.peek +=
      ((looks || !hides ? 1 : 0) - guy.peek) * (1 - Math.exp(-dt * 24));
    const asleep = guy.slept > ASLEEP[kind] - 0.24;

    const wants = !guy.up || guy.since < 0.34 || hides || asleep ? 0 : 1;
    const spring = wants ? 190 : 620;
    guy.speed +=
      (spring * (wants - guy.out) - (wants ? 15 : 44) * guy.speed) * dt;
    guy.out = Math.max(0, guy.out + guy.speed * dt);
    if (wants && guy.out > 0.98) guy.behind = false;

    // They watch the light. The proud one looks away when it's close, with a glance now and then.
    const own = idles + guy.id;
    const away =
      kind === 'classic' && far < 2.6 * floor && (own * 0.42) % 1 > 0.3
        ? -1
        : 1;
    const drowsy = kind === 'wide' && awake;
    const ease = 1 - Math.exp(-dt * (drowsy ? 5 : 15));
    const aim = Math.max(far, 1.1 * floor);
    guy.lookX += ((dx / aim) * away - guy.lookX) * ease;
    guy.lookY += ((dy / aim) * away - guy.lookY) * ease;
    const soft = 1 - Math.exp(-dt * (drowsy ? 3.5 : 9));
    const lean = LEANS[kind];
    // The tiny one can't keep still when the light is close, and the wide one keeps nodding off.
    const eager = kind === 'tiny' ? clamp(1.3 - far / (3.2 * floor)) : 0;
    const nods = drowsy ? rise((own * 0.27) % 1, 0.35, 0.9) : 0;
    guy.leanX += (guy.lookX * lean * away - guy.leanX) * soft;
    // Not so far down that its face is behind its paws.
    const down = Math.min(clamp(guy.lookY * lean * 0.7, -7, 2) + nods * 7, 4);
    guy.leanY +=
      (down - eager * Math.abs(Math.sin(clock * 9)) * 9 - guy.leanY) *
      (eager > 0 ? 1 - Math.exp(-dt * 24) : soft);
    const curious = kind === 'box' ? Math.sin(own * 1.3) * 0.07 : 0;
    guy.tilt += (guy.lookX * 0.13 + curious + nods * 0.1 - guy.tilt) * soft;

    if (!motion.paused) guy.blinks -= dt;
    if (guy.blinks < -0.12)
      guy.blinks = 1.4 + ((own * 7.3) % 1) * (drowsy ? 1.2 : 3.2);
    const tired = drowsy
      ? 0.62 - 0.45 * nods + 0.3 * clamp(2 - far / floor)
      : 1;
    // With only its eyes over the sill, they're as wide as they go.
    const wide = hides ? WIDE : guy.blinks < 0 ? 0.04 : tired;
    guy.open += (wide - guy.open) * (1 - Math.exp(-dt * 38));
  }

  /** Behind its window: below the sill, or so far over it that its eyes show. */
  function hidden({ kind, id, peek }: Guy) {
    const { tall, rim, eye } = sizeOf(kind);
    const [, above, below] = rim;
    const { left, right, top, bottom } = tower.made?.windows[id] ?? {
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
    };
    const small = Math.min(size, fits(kind, right - left));
    // From the top of its case to right under its eyes, and as far over the sill as leaves them whole.
    const eyes = tall / 2 + (above - below) / 2 + eye[1];
    const over = clamp((bottom - top) / small - eye[1] * 2 * WIDE - 1, 1, 6);
    return {
      x: (left + right) / 2,
      y: bottom + (tall / 2 + 4 - (eyes + 4 + over) * peek) * small,
      small,
    };
  }
  /** How it looks right now. */
  function poseOf(guy: Guy): Pose {
    const { x, y } = place(guy);
    const inside = guy.behind
      ? hidden(guy)
      : { ...tower.middle(guy.id), small: size * 0.5 };
    const out = clamp((guy.out - 0.3) / 0.7, 0, 1.25);
    // It squeezes through its window.
    const squeeze = clamp(guy.speed / 9, -0.25, 0.25);
    const pose: Pose = {
      x: mix(inside.x, x, Math.min(1, out)),
      y: mix(inside.y, y, out),
      sill: sillOf(guy),
      size: mix(inside.small, size, Math.min(1.06, out)),
      tilt: guy.tilt * Math.min(1, out),
      wider: 1 - squeeze * 0.4,
      higher: 1 + squeeze * 0.4,
      lookX: guy.lookX,
      lookY: guy.lookY,
      open: guy.open,
      happy: 0,
      tight: 0,
      mouth: 0,
      screen: 1,
      lid: 1,
      ears: [1, 1],
      // It never lets go of the sill while it hides.
      hands: guy.behind ? 1 : clamp(out * 1.4 - 0.3),
      polite: 0,
    };
    const pane = tower.made?.windows[guy.id];
    if (guy.behind) {
      // Its paws go apart, so they aren't before its eyes.
      const apart = 3 * size * (1 - Math.min(1, out));
      pose.sill.left -= apart;
      pose.sill.right += apart;
    }
    if (guy.behind && pane && out < 0.9) {
      // Its window is around it, and lets it through as it comes out.
      const opens = rise(out, 0.05, 0.45) * 70 * size;
      pose.behind = {
        left: pane.left - opens,
        right: pane.right + opens,
        top: pane.top - opens,
        bottom: pane.bottom,
      };
    }
    if (guy.kind === 'tiny') {
      const sway = Math.sin(idles * 5 + guy.id) * 0.06;
      pose.ears = [1 - sway, 1 + sway];
    }
    if (guy.slept >= 0) sleepily(guy.kind, guy.slept, pose);
    return pose;
  }

  /** Wakes whoever the light passes, and finds the ones that are up. */
  function pass(dt: number) {
    const { made: built } = tower;
    if (!built) return;
    const reachOf = WAKES * built.floor;
    const [ax, ay] = [was.x, was.y];
    const [bx, by] = [light.x - ax, light.y - ay];
    const long = bx * bx + by * by;
    for (let id = 0; id < COMPUTERS; id++) {
      woken[id] += dt;
      thanks[id] += dt;
      const { x, y } = tower.middle(id);
      const u = long > 0 ? clamp(((x - ax) * bx + (y - ay) * by) / long) : 0;
      if (Math.hypot(x - ax - bx * u, y - ay - by * u) > reachOf) continue;
      const guy = guys.find((each) => each.id === id);
      if (guy) {
        if (!guy.up) Object.assign(guy, { up: true, since: 0 });
      } else if (woken[id] > 0.75) woken[id] = 0;
      // It stays awake for as long as the light does.
      else woken[id] = Math.min(woken[id], 0.2);
    }
  }

  /** What's in every window, for the shader. */
  function fill() {
    for (let id = 0; id < COMPUTERS; id++) {
      const { x, y } = tower.middle(id);
      const far = Math.max(40, Math.hypot(light.x - x, light.y - y));
      let look = [(light.x - x) / far, (light.y - y) / far];
      const t = woken[id];
      const own = ((id * 7.31) % 1) * 0.16;
      // Up, all well, and back to sleep.
      let glow = rise(t, 0, 0.05) * (1 - rise(t, 0.62 + own, 0.95 + own));
      let open = rise(t, 0.02, 0.1) * (1 - rise(t, 0.32 + own, 0.38 + own));
      let happy = t > 0.35 + own && t < 0.6 + own ? 1 : 0;
      let low = 0;
      let lamp = 0;
      const s = thanks[id];
      if (s > 0 && s < 2) {
        glow = Math.max(glow, rise(s, 0, 0.16) * (1 - rise(s, 1, 1.5)) * 0.9);
        open = Math.max(open, rise(s, 0.04, 0.16) * (1 - rise(s, 0.48, 0.56)));
        happy = s > 0.52 && s < 1.08 ? 1 : happy;
      }
      const guy = guys.find((each) => each.id === id);
      if (guy) {
        const fades =
          guy.slept < 0
            ? 1
            : 1 -
              rise(guy.slept, ASLEEP[guy.kind] - 0.1, ASLEEP[guy.kind] + 0.3);
        const lit = guy.up ? rise(guy.since, 0, 0.06) * fades : 0;
        if (guy.slept < 0 || fades > 0) {
          glow = lit;
          open = guy.slept < 0 ? guy.open : 0;
          happy = 0;
          look = [guy.lookX, guy.lookY];
          low = guy.behind || guy.out > 0.3 ? 1 : 0;
          lamp = 1;
          // It puts its lamp out too.
          if (guy.behind) glow *= 0.12 + 0.88 * rise(guy.out, 0.4, 0.9);
        }
      }
      rooms.set(
        [
          glow,
          open,
          look[0] / 2 + 0.5,
          look[1] / 2 + 0.5,
          low,
          happy,
          lamp,
          0,
        ].map((value) => Math.round(clamp(value) * 255)),
        id * 8,
      );
    }
  }

  const mood = ({ up, slept, behind, peek }: Guy) => {
    if (!up) return 'waits';
    if (slept >= 0) return 'sleeps';
    return behind ? (peek > 0.5 ? 'peeks' : 'hides') : 'watches';
  };

  /** The light goes over and pats one, which is all it needs. It dozes off by itself. */
  function* tuck(guy: Guy): Script {
    guy.called = true;
    const above = () => {
      const { x, y } = poseOf(guy);
      return within({
        x: x + 5 * size,
        y: y - (sizeOf(guy.kind).tall / 2 + 9) * size,
      });
    };
    yield* goTo(above, 9, 1.6);
    sleep(guy);
    for (let t = 0; t < 0.3;) {
      const dt = yield;
      t += dt;
      const { x, y } = above();
      const down = Math.abs(Math.sin((t / 0.3) * Math.PI * 2)) * 11 * size;
      light.vx = (x - light.x) / dt;
      light.vy = (y + down - light.y) / dt;
      light.x = x;
      light.y = y + down;
    }
    light.vx *= 0.1;
    light.vy = -90;
  }
  function sleep(guy: Guy) {
    if (guy.slept >= 0) return;
    guy.slept = 0;
    const left = waiting().length;
    voice.say(left ? `${left} still up` : 'Everyone’s asleep');
    if (left) return;
    // From the last one's window it goes round the whole house.
    const from = tower.middle(guy.id);
    const floor = tower.made?.floor ?? SIZE;
    for (let id = 0; id < COMPUTERS; id++) {
      const { x, y } = tower.middle(id);
      thanks[id] =
        -ASLEEP[guy.kind] -
        0.45 -
        Math.hypot(x - from.x, y - from.y) / (floor * 13);
    }
  }
  /** Whoever the light hasn't found is up as well, one after the other. */
  function rouse(apart = 0) {
    calm = clock + 0.7;
    guys.forEach((guy, i) => {
      if (!guy.up) Object.assign(guy, { up: true, since: -i * apart });
    });
  }
  function* rounds(): Script {
    round.done = false;
    round.clock = -1;
    yield* build(round, 2);
    rouse();
  }
  function* another(): Script {
    const kinds = FIRST.map(([kind]) => kind).sort(() => Math.random() - 0.5);
    let before = -9;
    appear(
      kinds.map((kind, i) => {
        let column: number;
        do column = Math.floor(Math.random() * COLUMNS);
        while (Math.abs(column - before) < 2);
        before = column;
        return [kind, column, 1 + i * 3 - Math.floor(Math.random() * 2)];
      }),
    );
    yield* rounds();
    voice.say(`${guys.length} still up`);
  }

  /** The one that's meant: by key the next one down, otherwise the one under the finger, or its window. */
  function meant(at: Place | null) {
    const left = waiting().filter(({ up }) => up);
    if (!at) return left[0];
    const off = (guy: Guy) => {
      const { x, y } = place(guy);
      const { wide, tall } = sizeOf(guy.kind);
      const inside = tower.middle(guy.id);
      return Math.min(
        Math.hypot(
          Math.max(0, Math.abs(at.x - x) - (wide / 2) * size),
          Math.max(0, Math.abs(at.y - y) - (tall / 2) * size),
        ),
        Math.max(0, Math.hypot(at.x - inside.x, at.y - inside.y) - 12 * size),
      );
    };
    const [nearest] = left.sort((a, b) => off(a) - off(b));
    return nearest && off(nearest) < 20 ? nearest : undefined;
  }
  let next: Guy | null = null;
  reach.addEventListener('click', (event) => {
    if (!stage.here(made) || made.state !== 'built') return;
    // A click that comes from nowhere on the page is a key.
    const byKey = event.detail === 0;
    voice.after(byKey);
    const at = { x: event.clientX + scrollX, y: event.clientY + scrollY };
    const guy = meant(byKey ? null : at);
    if (!guy) {
      // A tap anywhere else sends the light there.
      if (!byKey && pointer.touch) {
        sent = at;
        stays = WAITS;
      }
      return;
    }
    if (stage.still.matches) {
      sleep(guy);
      guy.slept = 99;
      fill();
      return;
    }
    sent = null;
    if (stage.busy()) {
      // One it was on its way to goes to sleep all the same.
      const called = guys.find((each) => each.called && each.slept < 0);
      if (!called) {
        next = guy;
        return;
      }
      if (called !== guy) sleep(called);
      else return;
    }
    stage.perform(made, tuck(guy));
  });
  reach.addEventListener('focus', () => {
    focused = reach.matches(':focus-visible');
  });
  reach.addEventListener('blur', () => {
    focused = false;
  });

  /** Beside the tower, about as high as the ones that watch it. */
  function beside(): Place {
    const { made: built } = tower;
    if (!built) return light;
    const left = waiting();
    const heightsOf = left.map((guy) => tower.middle(guy.id).y);
    const y = heightsOf.length
      ? heightsOf.reduce((sum, each) => sum + each, 0) / heightsOf.length
      : mix(built.top, built.foot, 0.6);
    return {
      x: built.right + (view.width < 768 ? 22 : 30),
      y: y + built.floor,
    };
  }
  const roomOnPage = (): Box => {
    const { left, right, top, bottom } = room.getBoundingClientRect();
    return {
      left: left + scrollX,
      right: right + scrollX,
      top: top + scrollY,
      bottom: bottom + scrollY,
    };
  };

  /** All of them are up and look at a spot: there's no light that goes round to wake them. */
  function awake(at: Place) {
    for (const guy of waiting())
      Object.assign(guy, {
        up: true,
        since: 9,
        out: 1,
        open: guy.kind === 'wide' ? 0.55 : 1,
        speed: 0,
        behind: false,
      });
    for (const guy of guys) {
      const { x, y } = tower.middle(guy.id);
      const far = Math.max(60, Math.hypot(at.x - x, at.y - y));
      guy.lookX = (at.x - x) / far;
      guy.lookY = (at.y - y) / far;
      guy.leanX = guy.lookX * LEANS[guy.kind];
      guy.leanY = guy.lookY * LEANS[guy.kind] * 0.7;
      guy.tilt = guy.lookX * 0.13;
    }
  }
  reach.hidden = false;
  appear(FIRST);
  return Object.assign(made, {
    extent: () => extentOf([words.plan, laid.plan]),
    measure() {
      plain.measure();
      // A phone's, either way up.
      const small = view.width < 768 || view.tall < 480;
      const painted = tower.paint(
        roomOnPage(),
        view.density,
        small ? 7 / 3 : 3,
      );
      if (!painted) return;
      // On a phone they're bigger next to their windows, or there'd be no faces to see.
      size = (painted.floor / SIZE) * (small ? 1.24 : 1.08);
      laid.plan = plan(painted, 0.92);
      const floors: Box[] = [];
      for (let i = 0; i < FLOORS; i += AT_ONCE) {
        const [first, last] = [i, Math.min(FLOORS, i + AT_ONCE) - 1].map(
          (floor) => painted.windows[floor * COLUMNS],
        );
        floors.push({
          left: painted.windows[COLUMNS * 4].left,
          right: painted.windows[COLUMNS * 5 - 1].right,
          top: first.top,
          bottom: last.bottom,
        });
      }
      round.plan = passOver(floors, {
        lasts: (width) => 0.04 + width / 5200,
        y: ({ top, bottom }) => (top + bottom) / 2,
      }).plan;
      const own = made.element.getBoundingClientRect();
      // Its ring stays on a phone's screen.
      const around = clamp(painted.left - 8, 4, 18);
      Object.assign(reach.style, {
        left: `${painted.left - own.left - scrollX - around}px`,
        top: `${painted.top - own.top - scrollY - around}px`,
        width: `${painted.right - painted.left + around * 2}px`,
        height: `${painted.foot - painted.top + around}px`,
      });
      // Without motion they look where the light rests, now that it's known where that is.
      if (stage.still.matches && laid.done) awake(beside());
      fill();
    },
    *script(): Script {
      yield* plain.script();
      light.vx = -1200;
      yield* build(laid);
      if (own) rouse(0.11);
      else yield* rounds();
    },
    rest: beside,
    lead(): Place | undefined {
      const { made: built } = tower;
      if (!built) return;
      if (focused) {
        const [guy] = waiting().filter(({ up }) => up);
        if (!guy) return beside();
        const { x, y } = place(guy);
        return { x: x + 62 * size, y: y - 10 * size };
      }
      const { x, y, on } = pointer;
      const inside =
        x > built.left - 40 &&
        x < built.right + 60 &&
        y > built.top - 30 &&
        y < built.foot + 24;
      if (on > 0.4 && inside) {
        if (stays < WAITS - 0.4) sent = null;
        return sent ?? { x, y };
      }
      return sent ?? undefined;
    },
    keep() {
      if (made.state !== 'built') return false;
      for (const guy of guys) guy.up = true;
      return true;
    },
    finish() {
      plain.finish();
      show(laid);
      show(round);
      awake(beside());
      fill();
    },
    clear() {
      plain.clear();
      wipe(laid);
      wipe(round);
      appear(FIRST);
      woken.fill(99);
      thanks.fill(99);
      peace = 0;
      sent = null;
      next = null;
      voice.hush();
    },
    tick(dt: number, now: number) {
      plain.tick(dt, now);
      voice.tick(dt);
      if (laid.done) laid.clock += dt;
      if (round.done) round.clock += dt;
      if (laid.clock < 0 || stage.still.matches) return;
      clock += dt;
      if (!motion.paused) idles += dt;
      stays -= dt;
      if (stays < 0) sent = null;
      const here = stage.here(made);
      if (laid.done && here) pass(dt);
      was = { x: light.x, y: light.y };
      const steps = Math.max(1, Math.round(dt * 240));
      for (const guy of guys)
        for (let s = 0; s < steps; s++) live(guy, dt / steps);
      fill();
      does(room, guys.map(mood).join(' '));
      if (next && !stage.busy() && here) {
        if (next.slept < 0) stage.perform(made, tuck(next));
        next = null;
      }
      const quiet = guys.every(gone) && made.state === 'built' && here;
      if (!quiet || stage.busy()) peace = 0;
      else if (!motion.paused) peace += dt;
      if (peace > PEACE) stage.perform(made, another());
    },
    draw(frame: Frame) {
      plain.draw(frame);
      const { made: built } = tower;
      if (!laid.plan || !built) return;
      const { shine } = made;
      tower.draw(laid.plan, {
        clock: laid.clock,
        color: made.color,
        shine,
        rooms,
        open: guys.map((guy) => ({
          id: guy.id,
          by:
            clamp((guy.out - 0.3) / 0.7) *
            (guy.slept < 0
              ? 1
              : 1 - rise(guy.slept, ASLEEP[guy.kind] - 0.4, ASLEEP[guy.kind])) *
            0.95,
        })),
      });
      drawGuys(
        renderer,
        made.color,
        shine,
        light,
        guys
          .filter(
            (guy) => guy.up && !gone(guy) && (guy.behind || guy.out > 0.3),
          )
          .map((guy) => ({ kind: guy.kind, pose: poseOf(guy) })),
        built.pitch,
      );
    },
  });
}
