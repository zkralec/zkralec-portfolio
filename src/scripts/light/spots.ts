/**
 * What the light points out in a picture. Once the picture is built the light draws a line around one part of
 * it, the rest dims a little, and that part's caption under the picture lights up. It goes on to another part
 * when someone points at that, taps it, or gets to its caption, and never by itself. When nobody is using it the
 * whole picture is bright again. The line stays, with the light at its corner.
 */
import type { Stage } from './director';
import { goTo, light, type Script } from './light';
import { clamp, mix } from './outline';
import { ease, unease } from './path';
import { does, type Piece } from './piece';
import type { Pointing } from './picture';
import type { Color, Renderer } from './render';
import type { Box, Place } from './rest';
import { view, within } from './view';

/** What it's about has this much room to the line, in px. */
const ROOM = 8;
/** Half the line's width. */
const WIDE = 0.9;
/** How much darker the rest is. */
const DIMS = 0.42;
/** Seconds the rest stays that way after the light has got there, and after the pointer or the focus has left. */
const STAYS = 3.6;
const LEAVES = 0.6;
/** A mouse that's only passing by is on it for less than this. */
const PASSES = 0.07;
/** How long the line stays hot. */
const COOLS = 0.34;

interface Side {
  from: Place;
  to: Place;
  at: number;
  lasts: number;
}
interface Line {
  spot: number;
  sides: Side[];
  lasts: number;
  /** Seconds since the light began it. It keeps going while it cools. */
  clock: number;
  done: boolean;
  /** 0 to 1: how much of it has gone. */
  out: number;
}

/** The way around a box: from its lower right corner and back there, slower in the turns. */
function around(spot: number, { left, right, top, bottom }: Box): Line {
  const corners = [
    { x: right, y: bottom },
    { x: left, y: bottom },
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
  ];
  let at = 0;
  const sides = corners.slice(1).map((to, i): Side => {
    const from = corners[i];
    const lasts = 0.045 + Math.hypot(to.x - from.x, to.y - from.y) / 4600;
    at += lasts;
    return { from, to, at: at - lasts, lasts };
  });
  return { spot, sides, lasts: at, clock: -1, done: false, out: 0 };
}
const placeOn = ({ from, to }: Side, part: number): Place => ({
  x: mix(from.x, to.x, part),
  y: mix(from.y, to.y, part),
});

export function createSpots(
  renderer: Renderer,
  stage: Stage,
  made: Piece,
  figure: Element,
) {
  const marks = [...figure.querySelectorAll<HTMLElement>('.mark')];
  const captions = [...figure.querySelectorAll<HTMLButtonElement>('.spot')];
  const frame = figure.querySelector<HTMLElement>('.frame');
  let boxes: Box[] = [];
  const kept = marks.map(() => 0);
  let dim = 0;
  let lines: Line[] = [];
  /** It's all there, even if it isn't known yet where. */
  let finished = false;

  /** The one the light is at, or on its way to, and whether it has yet to set off. */
  let now = 0;
  let sets = false;
  /** The one that the mouse is on and for how long, and the one with the focus. */
  let over: number | undefined;
  let since = 0;
  let focused: number | undefined;
  /** Someone has tapped one. Until it's no longer in use the light stays there. */
  let tapped = false;
  let use = 0;

  function mark() {
    captions.forEach((each, i) => {
      if (i === now) each.setAttribute('aria-current', 'true');
      else each.removeAttribute('aria-current');
    });
  }
  function turnTo(spot: number) {
    if (spot === now) return;
    now = spot;
    sets = true;
    mark();
  }
  for (const each of [marks, captions])
    each.forEach((element, i) => {
      element.addEventListener('pointerenter', ({ pointerType }) => {
        if (pointerType === 'touch') return;
        over = i;
        since = 0;
      });
      element.addEventListener('pointerleave', () => {
        if (over === i) over = undefined;
      });
      element.addEventListener('click', () => {
        turnTo(i);
        tapped = true;
        use = STAYS;
      });
    });
  captions.forEach((each, i) => {
    each.disabled = false;
    each.addEventListener('focus', () => {
      if (each.matches(':focus-visible')) focused = i;
    });
    each.addEventListener('blur', () => {
      focused = undefined;
    });
  });
  mark();

  /** All of it at once. */
  function complete() {
    const box = boxes[now];
    sets = false;
    finished = true;
    if (!box) return;
    const line = around(now, box);
    lines = [{ ...line, clock: 60, done: true }];
    kept.forEach((_, i) => (kept[i] = i === now ? 1 : 0));
  }
  function* point(): Script {
    sets = false;
    use = Math.max(use, STAYS);
    const line = around(now, boxes[now]);
    lines.push(line);
    yield* goTo(() => within(line.sides[0].from), 12, 1.6);
    line.clock = 0;
    while (line.clock < line.lasts) {
      const dt = yield;
      line.clock += dt * light.rate;
      const side =
        line.sides.findLast(({ at }) => at <= line.clock) ?? line.sides[0];
      const part = ease((line.clock - side.at) / side.lasts);
      const { x, y } = within(placeOn(side, part));
      light.vx = (x - light.x) / dt;
      light.vy = (y - light.y) / dt;
      light.x = x;
      light.y = y;
    }
    line.done = true;
    light.vx = light.vy = 0;
  }

  /** A line in the project's color, white-hot where it's new. */
  function drawLine(line: Line, color: Color, shine: number) {
    const power = shine * (1 - line.out);
    const parts = line.sides.flatMap((side) => {
      const long = Math.hypot(side.to.x - side.from.x, side.to.y - side.from.y);
      const cold = line.clock - line.lasts > COOLS * 6;
      const count = cold ? 1 : Math.ceil(long / 14);
      const drawn = line.done
        ? 1
        : ease(clamp((line.clock - side.at) / side.lasts));
      const heat = (part: number) =>
        Math.exp(
          -Math.max(0, line.clock - side.at - side.lasts * unease(part)) /
            COOLS,
        );
      return Array.from({ length: Math.ceil(drawn * count) }, (_, i) => {
        const [a, b] = [i / count, Math.min(drawn, (i + 1) / count)];
        return {
          from: placeOn(side, a),
          to: placeOn(side, b),
          heat: [heat(a), heat(b)],
        };
      });
    });
    const draw = (powers: (heat: number) => number, white: number) => {
      for (const { from, to, heat } of parts)
        renderer.stroke(
          from.x,
          from.y,
          to.x,
          to.y,
          WIDE,
          WIDE,
          ...(heat.map(powers) as [number, number]),
        );
      renderer.drawStrokes(color, 0, white);
    };
    draw(() => power, 0.35);
    draw((heat) => heat * power, 1);
  }

  const inUse = () =>
    use > 0 || focused !== undefined || (over !== undefined && since > PASSES);
  return {
    pointing: (): Pointing => ({ boxes, kept, dim }),
    /** Someone wants the light here. */
    asks() {
      const box = boxes[now];
      return (
        (over !== undefined || focused !== undefined || tapped) &&
        box !== undefined &&
        box.bottom > view.scroll &&
        box.top < view.scroll + view.tall
      );
    },
    /** At the line's corner. */
    rest(): Place | undefined {
      const box = boxes[now];
      return box && { x: box.right, y: box.bottom };
    },
    /** `shown`: the picture's own box, which the lines stay inside of. */
    measure(shown: Box) {
      boxes = marks.map((each) => {
        const { left, right, top, bottom } = each.getBoundingClientRect();
        return {
          left: Math.max(shown.left + 2, left + scrollX - ROOM),
          right: Math.min(shown.right - 2, right + scrollX + ROOM),
          top: Math.max(shown.top + 2, top + scrollY - ROOM),
          bottom: Math.min(shown.bottom - 2, bottom + scrollY + ROOM),
        };
      });
      if (finished || lines.length) complete();
    },
    point,
    complete,
    clear() {
      lines = [];
      kept.fill(0);
      dim = use = now = 0;
      sets = tapped = finished = false;
      mark();
    },
    tick(dt: number) {
      const at = (rate: number) =>
        stage.still.matches ? 1 : 1 - Math.exp(-dt * rate);
      since += dt;
      const wish = over !== undefined && since > PASSES ? over : focused;
      if (wish !== undefined) {
        turnTo(wish);
        use = Math.max(use, LEAVES);
      }
      const line = lines.at(-1);
      if (sets && made.state === 'built') {
        if (stage.still.matches) complete();
        else if (!stage.busy() || stage.doing(made))
          stage.perform(made, point());
      } else if (line?.done && wish === undefined) use = Math.max(0, use - dt);
      if (use === 0) tapped = false;

      for (const each of lines) {
        if (each.done) each.clock += dt;
        if (each !== lines.at(-1)) each.out += dt / 0.2;
      }
      lines = lines.filter(({ out }) => out < 1);
      const used = inUse() && lines.length > 0;
      dim += ((used ? DIMS : 0) - dim) * at(used ? 8 : 3);
      const shown = lines.at(-1);
      kept.forEach((share, i) => {
        const is = shown?.spot === i && shown.clock >= 0;
        kept[i] = share + ((is ? 1 : 0) - share) * at(10);
      });
      if (!frame) return;
      const what = !shown?.done ? 'draws' : used ? 'points at' : 'rests at';
      does(frame, shown ? `${what} ${shown.spot + 1}` : 'waits');
    },
    draw(color: Color, shine: number) {
      for (const line of lines)
        if (line.clock >= 0) drawLine(line, color, shine);
    },
  };
}
