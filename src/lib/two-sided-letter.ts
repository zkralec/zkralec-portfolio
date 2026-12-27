import { clamp, type Design } from './two-sided-lens.ts';

/**
 * The machine behind Contact at /lab/two-sided. A letter lies in a window in the front. It goes down
 * behind the window's lower edge and comes out on the back. There a belt with pins takes it by the holes
 * along its edge and puts it into a box, the only one there is. Its weight pushes a tray down, and the
 * tray swings a flag out past the slab's edge, so both sides show that it has arrived.
 *
 * Lengths are design units. `x` is from the back's left edge, `y` from the top of either side.
 */
export interface Post {
  wide: boolean;
  /** The letter: its middle across the back, its size, and from one of its holes to the next. */
  x: number;
  letter: { width: number; height: number };
  pitch: number;
  /** The window in the front. The letter lies in the middle of it before it goes. */
  window: { y: number; width: number; height: number };
  /** Where its middle is on the back when it is in the box. */
  home: number;
  /** Where it comes out on the back, and how much of its way is inside the slab. */
  out: number;
  through: number;
  /** The belt goes around two wheels, one under the other. Its right side is on the letter's holes. */
  belt: { x: number; top: number; bottom: number; radius: number };
  /** The wheel that scrolling turns, on the belt's upper axle. */
  wheel: number;
  box: { top: number; width: number; height: number };
  /** How far the letter pushes the tray down. */
  sinks: number;
  flag: { x: number; y: number; arm: number; length: number };
}

/** A belt whose round ends are as long as this many holes. */
const radiusOf = (pitch: number, holes: number) => (pitch * holes) / Math.PI;

export function postOf({ width, height }: Design): Post {
  if (width > height)
    return {
      wide: true,
      x: 288,
      letter: { width: 312, height: 196 },
      pitch: 28,
      // As high as the two lines of the headline next to it.
      window: { y: 205, width: 374, height: 258 },
      home: 622,
      out: 350,
      through: 40,
      belt: { x: 92, top: 358, bottom: 554, radius: radiusOf(28, 6) },
      wheel: 120,
      box: { top: 566, width: 360, height: 172 },
      sinks: 30,
      flag: { x: 34, y: 676, arm: 18, length: 72 },
    };
  const down = 0.65 * (height - 590);
  return {
    wide: false,
    x: 185.5,
    letter: { width: 289, height: 126 },
    pitch: 18,
    window: { y: 152 + down, width: 313, height: 142 },
    home: 388 + down,
    out: 229 + down,
    through: 12,
    belt: {
      x: 27,
      top: 236 + down,
      bottom: 344 + down,
      radius: radiusOf(18, 4),
    },
    wheel: 42,
    box: { top: 346 + down, width: 303, height: 116 },
    sinks: 16,
    flag: { x: 14, y: 438 + down, arm: 9.6, length: 34 },
  };
}

/** How far down the front the letter is out of sight. */
export const intoOf = ({ window }: Post) => window.y + window.height / 2;
/** From where the letter is on the front to where the same point of it is on the back. */
const across = (post: Post) => post.out - intoOf(post) - post.through;
/** How far the letter goes in all. */
export const wayOf = (post: Post) => post.home - post.window.y - across(post);

export interface Posting {
  /** The letter's middle on the front and on the back; one of them may be inside the slab. */
  front: number;
  back: number;
  /** How much of the way to the next hole the belt has gone, 0 to 1. */
  belt: number;
  /** How far the wheel has turned, in radians, clockwise on the back. */
  turned: number;
  /** How far the tray is down. */
  tray: number;
  /** How far the flag is up, in radians: 0 hangs down behind the edge. */
  flag: number;
  /** The letter is still on the front, so the reader has it. */
  leaving: boolean;
}

/** How far the lever of the flag swings around while the tray goes all the way down. */
export const swingOf = ({ sinks, flag }: Post) =>
  2 * Math.asin(sinks / 2 / flag.arm);

/** The whole machine at one moment, from 0 to 1. */
export function postingAt(post: Post, time: number): Posting {
  const { window, pitch, letter, belt, sinks, flag } = post;
  const total = wayOf(post);
  const way = total * clamp(time);
  const back = window.y + way + across(post);
  const hole = (back - letter.height / 2 + pitch / 2 - belt.top) / pitch;
  const tray = Math.max(0, way - (total - sinks));
  return {
    front: window.y + way,
    back,
    belt: hole - Math.floor(hole),
    turned: way / belt.radius,
    tray,
    flag: swingOf(post) / 2 - Math.asin((sinks / 2 - tray) / flag.arm),
    leaving: way < intoOf(post) + post.through - window.y,
  };
}

/** Where scrolling has the letter: it waits until the slab is there, and is in the box before the end. */
export const postTime = (held: number) => clamp((held - 0.04) / 0.88);
