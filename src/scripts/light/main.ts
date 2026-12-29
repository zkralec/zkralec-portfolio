/**
 * /lab/light. There is one light. This decides where it goes: down the page to the next piece as the visitor
 * scrolls, through that piece's rows once at its own speed, then to rest at the end of the last line, or
 * under a link. Scroll position is only read.
 */
import lilyFile from '../../assets/lab/artata-lily.bin?url';
import { unpackLily, type Lily } from '../../lib/lily';
import { inkOf, rowsOf } from './ink';
import { along, litAt, plan, type Pass, type Plan } from './path';
import { createRenderer, type Color, type Letters } from './render';
import { clearOf, type Place } from './rest';

/** What the light is doing. It gets the time since it was last asked, in seconds. */
type Script = Generator<void, void, number>;

/** Something a plan builds. The clock runs from the first row and keeps going while the rows cool. */
interface Build {
  plan?: Plan;
  clock: number;
  done: boolean;
}
interface Block extends Build {
  element: HTMLElement;
  letters?: Letters;
  seconds: number;
  startRight: boolean;
  big: boolean;
  out: number;
}
interface Piece {
  name: string;
  element: HTMLElement;
  /** Where its section starts, and the top and bottom of all it draws. */
  top: number;
  high: number;
  low: number;
  color: Color;
  /** It's built once, as a whole. If the light has to leave early what there is fades, and it waits again. */
  state: 'waiting' | 'building' | 'built' | 'fading';
  /** How bright it is: 1, or less while it fades. */
  shine: number;
  blocks: Block[];
}

/** How far the lily turns each way, in radians: 35 degrees, so it's never seen from its edge. */
const SWAY = (35 * Math.PI) / 180;
/** Its angle this many seconds after it lifted. It leaves slowly and is fastest facing forward. */
const sway = (seconds: number) =>
  SWAY *
  Math.sin((0.27 / SWAY) * (seconds - 1.2 * (1 - Math.exp(-seconds / 1.2))));

const canvas = document.querySelector<HTMLCanvasElement>('[data-light-canvas]');
const renderer = canvas && createRenderer(canvas);
if (canvas && renderer) void start(canvas, renderer);
else document.documentElement.classList.remove('lit');

async function start(
  canvas: HTMLCanvasElement,
  renderer: NonNullable<ReturnType<typeof createRenderer>>,
) {
  const root = document.documentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const find = <T extends HTMLElement>(selector: string) => {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error(`/lab/light has no ${selector}`);
    return element;
  };

  // ------------------------------------------------------------------------------------ The pieces
  const block = (
    piece: string,
    ink: string,
    seconds: number,
    options: { startRight?: boolean; big?: boolean } = {},
  ): Block => ({
    element: find(`[data-piece='${piece}'] [data-ink='${ink}']`),
    seconds,
    startRight: options.startRight ?? false,
    big: options.big ?? false,
    clock: -1,
    done: false,
    out: 0,
  });
  const title = block('name', 'title', 1.36, { big: true });
  const line = block('name', 'line', 0.26, { startRight: true });
  const artata = block('artata', 'words', 0.5);
  const triage = block('triage', 'words', 0.36);
  const ticket = block('triage', 'ticket', 0.98);
  const team = block('triage', 'team', 0.42, { big: true });
  const sprint = block('sprint', 'words', 0.42);
  const time = block('sprint', 'time', 0.72, { big: true });
  const links = block('links', 'links', 0.85, { big: true });

  /** A color token as the shaders take it. */
  const colorOf = (element: Element, token: string) => {
    const hex = getComputedStyle(element).getPropertyValue(token).trim();
    return [1, 3, 5].map(
      (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
    ) as Color;
  };
  const piece = (name: string, blocks: Block[]): Piece => {
    const element = find(`[data-piece='${name}']`);
    return {
      name,
      element,
      top: 0,
      high: 0,
      low: 1,
      color: colorOf(element, '--ink'),
      state: 'waiting',
      shine: 1,
      blocks,
    };
  };
  const pieces = [
    piece('name', [title, line]),
    piece('artata', [artata]),
    piece('triage', [triage, ticket, team]),
    piece('sprint', [sprint, time]),
    piece('links', [links]),
  ];
  const [, artataPiece, triagePiece, sprintPiece] = pieces;
  const voidColor = colorOf(root, '--color-light-void');

  // ---------------------------------------------------------------------------------------- Layout
  let width = 1;
  let height = 1;
  let density = 1;
  let scroll = scrollY;
  // Without its canvas the page is its HTML again.
  canvas.addEventListener('webglcontextlost', () =>
    root.classList.remove('lit'),
  );

  function measure(item: Block, begin?: number) {
    const ink = inkOf(item.element, density);
    if (!ink) {
      item.letters = item.plan = undefined;
      return;
    }
    const oneLine = ink.bottom - ink.top < ink.size * 1.25;
    // Small words get finer rows, or the dot of an i melts into its stem.
    const finest = Math.min(3, ink.size / 17);
    const wanted = item.big
      ? Math.min(5.5, Math.max(finest, ink.size / 44))
      : 2.5;
    const pitch = Math.round(wanted * density) / density;
    // Big letters stand on a whole row, whatever hangs below it.
    const baseline = Math.round(ink.baseline * density) / density;
    const foot = item.big
      ? baseline + Math.ceil((ink.bottom - baseline) / pitch) * pitch
      : ink.bottom;
    item.plan = plan(
      { top: ink.top, bottom: foot, ink: ink.ink },
      item.seconds,
      item.startRight,
      oneLine ? ink.end.x : undefined,
      begin,
    );
    item.letters = renderer.letters(
      ink,
      item.plan,
      pitch,
      item.big ? rowsOf(ink, foot, pitch, density) : null,
      item.letters,
    );
  }

  const lily: Build & {
    source?: Lily;
    stage: HTMLElement;
    x: number;
    y: number;
    radius: number;
    dot: number;
    /** Seconds since it left the page, or -1 while it lies on it. */
    lifted: number;
    /** Its file is still on the way. */
    late: boolean;
  } = {
    stage: find('[data-lily]'),
    clock: -1,
    done: false,
    x: 0,
    y: 0,
    radius: 1,
    dot: 2,
    lifted: -1,
    late: true,
  };

  function measureLily() {
    const { source } = lily;
    if (!source) return;
    const box = lily.stage.getBoundingClientRect();
    const reach = Math.min(box.width * 0.46, box.height * 0.42);
    const pitch = Math.round(Math.max(2.5, reach / 84) * density) / density;
    lily.radius = reach;
    lily.dot = pitch * 0.62;
    lily.x = box.left + scrollX + box.width / 2;
    lily.y =
      Math.round(
        (box.top + scrollY + box.height / 2 + reach * 0.034) * density,
      ) / density;
    // Every particle moves to the middle of its row, so the flower is made of rows from any side.
    const step = pitch / reach;
    const count = source.positions.length / 3;
    const positions = new Float32Array(source.positions);
    let low = Infinity;
    let high = -Infinity;
    for (let i = 0; i < count; i++) {
      const y = (Math.floor(positions[i * 3 + 1] / step) + 0.5) * step;
      positions[i * 3 + 1] = y;
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    const rows = Math.round((high - low) / step) + 1;
    const lefts = new Float32Array(rows).fill(Infinity);
    const rights = new Float32Array(rows).fill(-Infinity);
    for (let i = 0; i < count; i++) {
      const row = Math.round((positions[i * 3 + 1] - low) / step);
      const x = lily.x + positions[i * 3] * reach;
      lefts[row] = Math.min(lefts[row], x);
      rights[row] = Math.max(rights[row], x);
    }
    const bottom = lily.y - (low - step / 2) * reach;
    lily.plan = plan(
      {
        top: bottom - rows * pitch,
        bottom,
        ink(top, foot) {
          let left = Infinity;
          let right = -Infinity;
          const from = Math.max(0, Math.floor((bottom - foot) / pitch + 0.01));
          const to = Math.min(rows, Math.ceil((bottom - top) / pitch - 0.01));
          for (let row = from; row < to; row++) {
            left = Math.min(left, lefts[row]);
            right = Math.max(right, rights[row]);
          }
          return right < left ? null : [left, right];
        },
      },
      1.95,
      false,
    );
    const lit = new Float32Array(count);
    for (let i = 0; i < count; i++)
      lit[i] = litAt(
        lily.plan,
        lily.x + positions[i * 3] * reach,
        lily.y - positions[i * 3 + 1] * reach,
      );
    renderer.lily({ positions, colors: source.colors }, lit);
  }

  /** The sentence that decided, line by line from the top: a second pass over letters already there. */
  const again = { passes: [] as Pass[], clock: -1, seconds: 0, dim: 0 };
  function measureAgain() {
    const lines = ticket.letters?.ink.marked ?? [];
    let at = 0;
    let from = 0;
    again.passes = lines.map((marked, i) => {
      // Ends on the right, where the team's name is.
      const goesRight = (lines.length - i) % 2 === 1;
      if (i === 0) from = goesRight ? marked.left - 8 : marked.right + 8;
      const next = lines[i + 1] ?? marked;
      const to = goesRight
        ? Math.max(marked.right, next.right) + 10
        : Math.min(marked.left, next.left) - 10;
      const lasts = 0.065 + Math.abs(to - from) / 6400;
      const pass = {
        at,
        lasts,
        from,
        to,
        y: (marked.top + marked.bottom) / 2,
      };
      at += lasts;
      from = to;
      return pass;
    });
    again.seconds = at;
  }

  /** Takes the top and bottom of everything a piece draws. */
  function extend(item: Piece) {
    const drawn = item.blocks.flatMap(({ letters }) =>
      letters ? [letters.ink] : [],
    );
    const plans = item === artataPiece && lily.plan ? [lily.plan] : [];
    const highs = [
      ...drawn.map(({ top }) => top),
      ...plans.map(
        ({ passes, reach }) => passes[passes.length - 1].y - reach / 2,
      ),
    ];
    const lows = [
      ...drawn.map(({ bottom }) => bottom),
      ...plans.map(({ foot }) => foot),
    ];
    if (item === sprintPiece) lows.push(waiting.y);
    item.high = Math.min(...highs);
    item.low = Math.max(...lows);
  }

  const anchors = [
    ...document.querySelectorAll<HTMLAnchorElement>("[data-ink='links'] a"),
  ].map((element) => ({ element, left: 0, right: 0, y: 0 }));
  const track = find<HTMLButtonElement>('[data-track]');
  const waiting: Place = { x: 0, y: 0 };

  function layout() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    density = Math.min(devicePixelRatio, 2);
    renderer.resize(width, height, density);
    scroll = scrollY;
    for (const item of pieces)
      item.top = item.element.getBoundingClientRect().top + scrollY;
    // Under the ticket, as on a phone, the team's name is entered from its right: the thread stays clear of it.
    team.startRight =
      team.element.getBoundingClientRect().left <
      ticket.element.getBoundingClientRect().right - 40;
    for (const item of [
      title,
      line,
      artata,
      triage,
      ticket,
      team,
      sprint,
      links,
    ])
      measure(item);
    // The light waits on the lowest row of the number it's about to build.
    const shown = time.element.textContent;
    if (!shown) time.element.textContent = '0.000';
    const ink = inkOf(time.element, 1);
    waiting.x = width / 2;
    waiting.y = (ink?.bottom ?? 0) - 6;
    if (shown) measure(time);
    else time.element.textContent = '';
    measureAgain();
    measureLily();
    for (const item of pieces) extend(item);
    const context = document.createElement('canvas').getContext('2d');
    for (const anchor of anchors) {
      const box = anchor.element.getClientRects()[0];
      const style = getComputedStyle(anchor.element);
      if (context)
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const rise =
        context?.measureText('G').fontBoundingBoxAscent ?? box.height;
      anchor.left = box.left + scrollX;
      anchor.right = box.right + scrollX;
      anchor.y = box.top + scrollY + rise + parseFloat(style.fontSize) * 0.13;
    }
  }

  // ------------------------------------------------------------------------------------- The light
  const light = { x: 0, y: 0, vx: 0, vy: 0, wide: 4.5 };
  /** The other end of the light while it's an underline, or while it draws back into a point. */
  const tail = { x: 0, y: 0, out: false };
  const TRAIL = 72;
  const trail = new Float32Array(TRAIL * 2);
  let newest = 0;
  let script: Script | null = null;
  let running = pieces[0];
  let active = pieces[0];
  let rate = 1;
  const thread: { x: number; y: number; at: number }[] = [];

  /** Heads for a place the way something with weight does: it can only change its speed so fast. */
  function steer(goal: Place, dt: number, power = 1) {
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

  function* goTo(goal: () => Place, near = 16, power = 1.45): Script {
    for (let spent = 0; spent < 1.6;) {
      const dt = yield;
      spent += dt;
      if (steer(goal(), dt, rate * power) < near) return;
    }
  }

  /** The light never leaves the screen. It lays rows below the fold from along the bottom edge. */
  function within({ x, y }: Place): Place {
    const edge = 12;
    return {
      x: Math.min(width - 6, Math.max(6, x)),
      y: Math.min(scroll + innerHeight - edge, Math.max(scroll + edge, y)),
    };
  }

  const spot: [number, number] = [0, 0];
  function* follow(path: Plan, item: { clock: number }): Script {
    along(path, item.clock, spot);
    const begun = item.clock;
    const start = within({ x: spot[0], y: spot[1] });
    const offX = light.x - start.x;
    const offY = light.y - start.y;
    while (item.clock < path.seconds) {
      const dt = yield;
      item.clock += dt * rate;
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
  function entry(path: Plan | undefined): Place {
    const [first] = path?.passes ?? [];
    return first ? { x: first.from, y: first.y } : { x: light.x, y: light.y };
  }

  function* build(item: Build): Script {
    const { plan: path } = item;
    if (!path) return;
    yield* goTo(() => within(entry(path)));
    item.clock = 0;
    yield* follow(path, item);
    item.done = true;
  }
  function* wait(seconds: number): Script {
    for (let spent = 0; spent < seconds;) {
      spent += yield;
      Object.assign(light, within(light));
    }
  }

  let born = 0;
  const scripts: Record<string, () => Script> = {
    *name() {
      yield* wait(0.26);
      yield* build(title);
      light.vx = 900;
      yield* build(line);
    },
    *artata() {
      yield* build(lily);
      if (lily.plan) lily.lifted = 0;
      light.vx = 1500;
      yield* build(artata);
    },
    *triage() {
      yield* build(triage);
      light.vx = 1500;
      yield* build(ticket);
      yield* wait(0.06);
      light.vx = 700;
      const [first] = again.passes;
      if (first) {
        yield* goTo(() => within({ x: first.from, y: first.y }));
        again.clock = 0;
        yield* follow(
          { passes: again.passes, foot: 0, reach: 1, seconds: again.seconds },
          again,
        );
      }
      // Straight on across to the name, leaving a thread.
      light.vx = 2600;
      const across = goTo(() => within(entry(team.plan)), 10);
      while (true) {
        const dt = yield;
        if (across.next(dt).done) break;
        thread.push({ x: light.x, y: light.y, at: clock });
      }
      yield* build(team);
    },
    *sprint() {
      yield* build(sprint);
    },
    *links() {
      yield* build(links);
    },
  };

  /** Shows a piece finished: for reduced motion, and when the page's layout changes. */
  function finish(item: Piece) {
    item.state = 'built';
    item.shine = 1;
    for (const each of item.blocks) {
      if (each === time) continue;
      each.done = true;
      each.clock = Math.max(each.clock, 60);
    }
    if (item.name === 'artata') {
      lily.done = true;
      lily.clock = 60;
      lily.lifted = Math.max(lily.lifted, 3);
    }
    if (item === triagePiece) again.clock = 60;
  }
  /** Takes a piece back to nothing, to be built from its first row again. */
  function clear(item: Piece) {
    item.state = 'waiting';
    item.shine = 1;
    for (const each of item.blocks) {
      if (each === time) continue;
      each.done = false;
      each.clock = -1;
    }
    if (item === artataPiece) {
      lily.done = false;
      lily.clock = lily.lifted = -1;
    }
    if (item === triagePiece) {
      again.clock = -1;
      again.dim = 0;
      thread.length = 0;
    }
  }
  /** The light goes on without finishing it. */
  function abandon(item: Piece) {
    script = null;
    // It drops what it was doing, and most of the speed it was doing it at.
    light.vx *= 0.12;
    light.vy *= 0.12;
    if (item === sprintPiece && sprint.done) {
      // It was building someone's time. That's theirs, however fast they left.
      time.clock = 60;
      time.done = true;
      item.state = 'built';
    } else item.state = 'fading';
  }

  const endOf = (item: Block): Place => item.letters?.ink.end ?? light;
  function rest(item: Piece): Place {
    if (item === sprintPiece) return time.done ? endOf(time) : waiting;
    return endOf(item.blocks[item.blocks.length - 1]);
  }
  /** The light never leaves the screen: where it wants to be, or the nearest spot that shows. */
  function shown(place: Place): Place {
    const edge = 26;
    return {
      x: Math.min(width - 14, Math.max(14, place.x)),
      y: Math.min(
        scroll + innerHeight - edge,
        Math.max(scroll + edge, place.y),
      ),
    };
  }
  /** Where it is when there's nothing to build. Once the page holds still, never on text. */
  function idle(): Place {
    const goal = shown(
      active.state === 'built' ? rest(active) : travel(active),
    );
    if (pace > 60) return goal;
    const written = pieces.flatMap(({ blocks }) =>
      blocks.flatMap(({ done, letters }) =>
        done && letters ? letters.ink.lines : [],
      ),
    );
    const edge = 14;
    const screen = {
      left: edge,
      right: width - edge,
      top: scroll + edge,
      bottom: scroll + innerHeight - edge,
    };
    return clearOf(written, goal, screen, 8);
  }

  // -------------------------------------------------------------------------------------- Pointing
  let link: (typeof anchors)[number] | null = null;
  let linkFrom = 0;
  let linkTo = 0;
  let linked = false;
  const point = (to: typeof link) => {
    if (to === link) return;
    link = to;
    linked = false;
    if (!to) return;
    const leftNearer =
      Math.abs(light.x - to.left) < Math.abs(light.x - to.right);
    linkFrom = leftNearer ? to.left + 2 : to.right - 2;
    linkTo = leftNearer ? to.right - 2 : to.left + 2;
  };
  for (const anchor of anchors) {
    const { element } = anchor;
    element.addEventListener('pointerenter', () => point(anchor));
    element.addEventListener('pointerleave', () => point(null));
    element.addEventListener('focus', () => {
      if (element.matches(':focus-visible')) point(anchor);
    });
    element.addEventListener('blur', () => point(null));
  }

  const pointer = {
    x: -9999,
    y: -9999,
    vx: 0,
    vy: 0,
    on: 0,
    push: 0,
    seen: false,
  };
  let wasX = -9999;
  let wasY = -9999;
  let pointerX = -9999;
  let pointerY = -9999;
  addEventListener(
    'pointermove',
    (event) => {
      pointerX = event.clientX;
      pointerY = event.clientY;
      pointer.seen = true;
    },
    { passive: true },
  );
  const leave = () => {
    pointer.seen = false;
  };
  document.addEventListener('pointerleave', leave);
  addEventListener('pointercancel', leave);
  addEventListener('pointerup', (event) => {
    if (event.pointerType !== 'mouse') leave();
  });

  let spare: Place = light;
  /** Moves the light when nothing is being built. */
  function roam(dt: number) {
    if (link && !script) {
      if (!linked) {
        if (steer({ x: linkFrom, y: link.y }, dt, 1.5) < 7) {
          linked = true;
          tail.x = linkFrom;
          tail.y = link.y;
          tail.out = true;
          light.y = link.y;
          light.vy = 0;
        }
      } else steer({ x: linkTo, y: link.y }, dt, 1.9);
    } else steer(spare, dt);
    if (tail.out && !linked) {
      const pull = 1 - Math.exp(-dt * 26);
      tail.x += (light.x - tail.x) * pull;
      tail.y += (light.y - tail.y) * pull;
      if (Math.hypot(light.x - tail.x, light.y - tail.y) < 1) tail.out = false;
    }
  }
  const next = (item: Piece): Build | undefined =>
    item === artataPiece ? lily : item.blocks[0];
  /** It sets off for a piece once a good third of it shows. */
  const LEAVES = 0.62;
  /** The share of a piece's drawing that's on screen, or of the screen if that's the smaller. */
  const inView = ({ high, low }: Piece) =>
    (Math.min(scroll + innerHeight, low + 8) - Math.max(scroll, high - 8)) /
    Math.min(innerHeight, low - high + 16);
  /**
   * A piece starts once all of it shows, or most of it does and the page is coming to a stop. Not
   * while it's only flying by: then it's built when the visitor comes back.
   */
  const starts = (item: Piece) => {
    if (item === artataPiece && lily.late) return false;
    const share = inView(item);
    return (share > 0.995 && pace < 1300) || (share > 0.66 && pace < 260);
  };
  /** The scroll position at which all of a piece shows, coming from above. */
  const begins = ({ high, low }: Piece) =>
    Math.min(low + 8 - innerHeight, high);
  /** Until then it goes down the page at the visitor's own pace, and arrives as the lowest row does. */
  function travel(item: Piece): Place {
    const first = entry(next(item)?.plan);
    const index = pieces.indexOf(item);
    if (index < 1 || !next(item)?.plan) return first;
    const from = rest(pieces[index - 1]);
    const leaves = item.top - innerHeight * LEAVES;
    const part = Math.min(
      1,
      Math.max(0, (scroll - leaves) / Math.max(1, begins(item) - leaves)),
    );
    const across = part * part * (3 - 2 * part);
    return {
      x: from.x + (first.x - from.x) * across,
      y: from.y + (first.y - from.y) * part,
    };
  }

  // --------------------------------------------------------------------------- Hold, flash, let go
  let held = false;
  let armed = false;
  let goAt = Infinity;
  let flashAt = -Infinity;
  let flashed = false;
  let tension = 0;
  let clearing = false;

  function press() {
    if (held || active !== sprintPiece) return;
    held = true;
    armed = flashed = false;
    goAt = Infinity;
    if (time.clock >= 0) clearing = true;
    time.done = false;
  }
  function release(at: number) {
    if (!held) return;
    held = false;
    const took = at - flashAt;
    const fair = flashed && took >= 100;
    armed = flashed = false;
    goAt = Infinity;
    show(fair ? (took / 1000).toFixed(3) : 'False start', !fair);
  }
  function show(text: string, isFalse: boolean) {
    time.element.textContent = text;
    if (!isFalse) {
      const unit = document.createElement('span');
      unit.className = 'sr-only';
      unit.textContent = ' seconds';
      time.element.append(unit);
    }
    time.element.toggleAttribute('data-false', isFalse);
    clearing = false;
    time.out = 0;
    time.seconds = isFalse ? 0.5 : 0.72;
    measure(time, isFalse ? undefined : light.x);
    if (still.matches) {
      time.clock = 60;
      time.done = true;
      return;
    }
    running = sprintPiece;
    time.clock = -1;
    time.done = false;
    script = build(time);
  }
  /** Gives up without a verdict, when the browser takes the touch for a scroll or the window loses focus. */
  function drop() {
    held = armed = flashed = false;
    goAt = Infinity;
  }
  track.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    track.setPointerCapture(event.pointerId);
    press();
  });
  // A click doesn't take the focus, so its ring only shows for people who tab here.
  track.addEventListener('mousedown', (event) => event.preventDefault());
  track.addEventListener('pointerup', (event) => release(event.timeStamp));
  track.addEventListener('pointercancel', drop);
  track.addEventListener('contextmenu', (event) => event.preventDefault());
  addEventListener('blur', drop);
  // While the light waits here the space bar is the test's, unless something else has the focus.
  const isHold = (event: KeyboardEvent) => {
    const { activeElement } = document;
    const free =
      activeElement === track ||
      activeElement === document.body ||
      activeElement?.id === 'main-content';
    return (
      active === sprintPiece &&
      free &&
      (event.code === 'Space' ||
        (event.code === 'Enter' && activeElement === track))
    );
  };
  addEventListener('keydown', (event) => {
    if (!isHold(event) || event.metaKey || event.ctrlKey || event.altKey)
      return;
    event.preventDefault();
    if (!event.repeat) press();
  });
  addEventListener('keyup', (event) => {
    if (held && (event.code === 'Space' || event.code === 'Enter'))
      release(event.timeStamp);
  });

  function sprintFrame(now: number, dt: number) {
    if (clearing) {
      time.out = Math.min(1, time.out + dt / 0.2);
      if (time.out === 1 || still.matches) {
        clearing = false;
        time.clock = -1;
        time.out = 0;
      }
    }
    if (held && active !== sprintPiece) drop();
    const there = Math.hypot(light.x - waiting.x, light.y - waiting.y) < 6;
    if (held && !armed && !script && !clearing && there) {
      armed = true;
      goAt = now + 1100 + Math.random() * 2300;
    }
    if (armed && !flashed && now >= goAt) {
      flashed = true;
      flashAt = now;
    }
    tension += ((held && !flashed ? 1 : 0) - tension) * (1 - Math.exp(-dt * 9));
  }

  // ----------------------------------------------------------------------------------- Every frame
  let clock = 0;
  let last = performance.now();
  /** How fast the page is scrolling, in px a second. */
  let pace = 0;
  const pluck = { shift: 0, speed: 0 };
  const color: Color = [...pieces[0].color];

  function direct(dt: number) {
    const at = scrollY;
    pace += (Math.abs(at - scroll) / dt - pace) * (1 - Math.exp(-dt * 10));
    scroll = at;
    const line = scroll + innerHeight * LEAVES;
    active = pieces.findLast((item) => item.top <= line) ?? pieces[0];
    if (still.matches) return;
    // It hurries when the visitor is already on the way to the next piece.
    rate = script && running !== active ? 2.2 : 1;
    if (script && running !== active && inView(running) < 0.15)
      abandon(running);
    for (const item of pieces)
      if (item.state === 'fading') {
        item.shine -= dt / 0.25;
        if (item.shine <= 0) clear(item);
      }
    if (script || active.state !== 'waiting' || !starts(active)) return;
    active.state = 'building';
    running = active;
    script = scripts[active.name]();
    script.next(0);
  }

  function frame(now: number) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    clock += dt;
    born += dt;
    direct(dt);

    if (still.matches) {
      const goal = link ? { x: link.right - 2, y: link.y } : idle();
      light.x = goal.x;
      light.y = goal.y;
      tail.out = linked = link !== null;
      if (link) {
        tail.x = link.left + 2;
        tail.y = link.y;
      }
      for (let i = 0; i < TRAIL; i++) trail.set([light.x, light.y], i * 2);
    } else {
      // Small steps, so the light's path and trail are the same at any frame rate.
      const steps = Math.max(1, Math.round(dt * 480));
      spare = idle();
      for (let i = 0; i < steps; i++) {
        if (script) {
          if (script.next(dt / steps).done) {
            script = null;
            running.state = 'built';
          }
        } else roam(dt / steps);
        newest = (newest + 1) % TRAIL;
        trail[newest * 2] = light.x;
        trail[newest * 2 + 1] = light.y;
      }
    }
    for (const item of pieces)
      for (const each of item.blocks) if (each.done) each.clock += dt;
    if (lily.done) lily.clock += dt;
    if (lily.lifted >= 0) lily.lifted += dt;
    if (again.clock >= 0 && again.clock >= again.seconds) again.clock += dt;
    if (again.clock >= 0)
      again.dim += (1 - again.dim) * (1 - Math.exp(-dt * 5));
    sprintFrame(now, dt);

    // The pointer, in page px. Its speed is what plucks rows and drags particles.
    const smooth = 1 - Math.exp(-dt * 22);
    const jumped = wasX < -999;
    pointer.vx += ((jumped ? 0 : (pointerX - wasX) / dt) - pointer.vx) * smooth;
    pointer.vy += ((jumped ? 0 : (pointerY - wasY) / dt) - pointer.vy) * smooth;
    wasX = pointerX;
    wasY = pointerY;
    pointer.x = pointerX + scrollX;
    pointer.y = pointerY + scroll;
    const fast = Math.min(1.3, Math.hypot(pointer.vx, pointer.vy) / 420);
    pointer.push +=
      (fast - pointer.push) *
      (1 - Math.exp(-dt * (fast > pointer.push ? 24 : 2.6)));
    pointer.on +=
      ((pointer.seen && !still.matches ? 1 : 0) - pointer.on) * smooth;
    pluck.speed +=
      (pointer.vx * pointer.on * 9 - pluck.shift * 520 - pluck.speed * 13) * dt;
    pluck.shift += pluck.speed * dt;
    const shift = Math.max(-15, Math.min(15, pluck.shift));

    draw(now, dt, shift);
  }

  function draw(now: number, dt: number, shift: number) {
    const toward = 1 - Math.exp(-dt * 7);
    for (let i = 0; i < 3; i++)
      color[i] += (active.color[i] - color[i]) * (still.matches ? 1 : toward);
    const flash = flashed ? 0.16 + 0.84 * Math.exp(-(now - flashAt) / 150) : 0;
    renderer.begin(scroll, light, 0.75 + flash * 3, voidColor);

    if (lily.clock >= 0) {
      const s = lily.lifted;
      const lift = s < 0 ? 0 : still.matches ? 1 : Math.min(1, s / 1.7);
      renderer.drawLily({
        clock: lily.clock,
        color: artataPiece.color,
        lift,
        spin: still.matches ? -0.5 : s < 0 ? 0 : sway(s),
        tilt: 0.3,
        place: [lily.x, lily.y, lily.radius],
        // What it leaves flat on the page is gone by the time it's up.
        imprint: s < 0 ? 0 : (1 - lift) ** 2,
        shine: artataPiece.shine,
        size: lily.dot,
        pointer: [
          pointer.x,
          pointer.y,
          pointer.on * pointer.push,
          Math.min(66, lily.radius * 0.19),
        ],
        sweep: [pointer.vx, pointer.vy],
        step: s < 0 || still.matches ? 0 : Math.min(dt, 1 / 30),
      });
    }
    for (const item of pieces)
      for (const each of item.blocks) {
        if (!each.letters || each.clock < 0) continue;
        renderer.drawLetters(each.letters, {
          clock: each.clock,
          color: item.color,
          big: each.big,
          shine: item.shine,
          out: each.out,
          again:
            each === ticket && again.clock >= 0
              ? { plan: again.passes, clock: again.clock, dim: again.dim }
              : undefined,
          pluck: [
            pointer.x,
            pointer.y,
            // The bigger the letters, the further their rows give.
            each.big && each.done
              ? (shift * Math.min(230, each.letters.ink.size)) / 120
              : 0,
            Math.max(60, each.letters.ink.size * 0.6),
          ],
        });
      }

    for (let i = 4; i < thread.length; i += 4) {
      const a = thread[i - 4];
      const b = thread[i];
      const heat =
        (0.34 + 0.66 * Math.exp(-(clock - b.at) / 0.45)) * triagePiece.shine;
      renderer.stroke(a.x, a.y, b.x, b.y, 0.75, 0.75, heat, heat);
    }
    renderer.drawStrokes(triagePiece.color, 0);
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
    if (flash > 0.02)
      renderer.stroke(
        0,
        light.y,
        width,
        light.y,
        2.4 * flash,
        2.4 * flash,
        flash,
        flash,
      );
    renderer.drawStrokes(color, 0);

    // The light itself.
    const ready =
      active === sprintPiece &&
      active.state === 'built' &&
      !script &&
      !time.done;
    const want = tail.out && linked ? 1.9 : ready ? 7.4 - 4 * tension : 4.6;
    light.wide += (want - light.wide) * (1 - Math.exp(-dt * 20));
    const breath = still.matches
      ? 0
      : Math.sin(clock * 2.6) * (ready ? 1.1 * (1 - tension) : 0.22);
    const birth = still.matches ? 1 : Math.min(1, born / 0.16);
    const shake = still.matches ? 0 : tension * 0.8;
    const wide = (light.wide + breath) * birth + flash * 74;
    const hx = light.x + Math.sin(clock * 91) * shake;
    const hy = light.y + Math.sin(clock * 117 + 1) * shake;
    const from = tail.out ? tail : { x: hx, y: hy };
    renderer.stroke(from.x, from.y, hx, hy, wide, wide, 1, 1);
    renderer.drawStrokes(color, 74 + flash * 60);
  }

  // ------------------------------------------------------------------------------------------ Begin
  const response = fetch(lilyFile)
    .then(async ({ body }) => {
      if (!body) return;
      const plain = body.pipeThrough(new DecompressionStream('gzip'));
      const bytes = await new Response(plain).arrayBuffer();
      lily.source = unpackLily(new Uint8Array(bytes));
    })
    // Without its file the piece is its words.
    .catch(console.error);
  // The letters are drawn from the page's fonts, so those come first.
  await Promise.race([
    Promise.all(
      [title, line, team, triage, links].map(({ element }) => {
        const style = getComputedStyle(element.querySelector('p') ?? element);
        return document.fonts.load(
          `${style.fontWeight} 40px ${style.fontFamily}`,
          element.textContent ?? '',
        );
      }),
    ),
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]);
  layout();
  root.dataset.light = 'on';
  if (still.matches) pieces.forEach(finish);
  active =
    pieces.findLast((item) => item.top <= scrollY + innerHeight * LEAVES) ??
    pieces[0];
  Object.assign(light, shown(entry(next(active)?.plan)));
  for (let i = 0; i < TRAIL; i++) trail.set([light.x, light.y], i * 2);
  last = performance.now();
  requestAnimationFrame(frame);
  void response.then(() => {
    lily.late = false;
    measureLily();
    extend(artataPiece);
  });

  let size = '';
  new ResizeObserver(() => {
    const now = `${canvas.clientWidth} ${canvas.clientHeight} ${devicePixelRatio}`;
    if (!size) size = now;
    if (now === size) return;
    size = now;
    if (script) {
      finish(running);
      script = null;
    }
    thread.length = 0;
    layout();
  }).observe(canvas);
  still.addEventListener('change', () => {
    script = null;
    pieces.forEach(finish);
  });
}
