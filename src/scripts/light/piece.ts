/** A piece of the page: its text, how the light builds it, and where the light rests after. */
import { inkOf, layoutOf, rowsOf, type Anchor, type TextLayout } from './ink';
import { build, light, type Build, type Script } from './light';
import { plan, type Ends, type Plan } from './path';
import type { Color, Letters, PrintLook, Renderer } from './render';
import type { Place } from './rest';
import { view } from './view';

export function find<T extends Element = HTMLElement>(selector: string) {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`${location.pathname} has no ${selector}`);
  return element;
}

/** A color token as the shaders take it. */
export function colorOf(element: Element, token: string) {
  const hex = getComputedStyle(element).getPropertyValue(token).trim();
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Color;
}

/**
 * Says in the HTML what a drawing is up to, as `data-does`. The canvas can't be asked, and the tests want to
 * know. No style depends on it, so it costs no frames.
 */
export function does(element: HTMLElement, what: string) {
  if (element.dataset.does !== what) element.dataset.does = what;
}

/** Text the light builds in one go. */
export interface Block extends Build {
  element: HTMLElement;
  letters?: Letters;
  seconds: number;
  /** The sides the light comes in from and leaves by. */
  ends: Ends;
  /** Large type, whose edges are cut into rows. */
  big: boolean;
  /** Its own color, if it isn't its piece's. */
  color?: Color;
  /** 0 to 1: its rows going dark. */
  out: number;
  /** It showed as plain text before the light came, and stays until the light has gone over it. */
  there?: boolean;
}

export const block = (
  piece: string,
  ink: string,
  seconds: number,
  look?: Ends & { big?: boolean },
) =>
  blockOf(find(`[data-piece='${piece}'] [data-ink='${ink}']`), seconds, look);

export function blockOf(
  element: HTMLElement,
  seconds: number,
  { big = false, ...ends }: Ends & { big?: boolean } = {},
): Block {
  return {
    element,
    seconds,
    ends,
    big,
    clock: -1,
    done: false,
    out: 0,
  };
}

/** Takes a block's letters off the page, and plans the light's way through them. */
export function measure(
  renderer: Renderer,
  item: Block,
  ink = inkOf(item.element, view.density),
) {
  const { density } = view;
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
  item.plan = plan({ top: ink.top, bottom: foot, ink: ink.ink }, item.seconds, {
    end: oneLine ? ink.end.x : undefined,
    ...item.ends,
  });
  item.letters = renderer.print(
    ink,
    item.plan,
    pitch,
    item.big ? rowsOf(ink, foot, pitch, density) : null,
    item.letters,
  );
}

export function show(item: Build) {
  item.done = true;
  item.clock = Math.max(item.clock, 60);
}
export function wipe(item: Build) {
  item.done = false;
  item.clock = -1;
}
export const endOf = (item: Block): Place => item.letters?.ink.end ?? light;

/** Every bit of a piece's text that's on the page by now, whoever draws it. */
export const writtenIn = ({ blocks, texts }: Piece): TextLayout[] => [
  ...texts,
  ...blocks.flatMap(
    ({ done, there, letters }) => ((done || there) && letters?.ink) || [],
  ),
];

/** What's true of the whole page while a frame is drawn. */
export interface Frame {
  /** Reduced motion: nothing moves. */
  still: boolean;
  dt: number;
  pointer: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    /** 0 to 1: how much it's there, and up to 1.3: how fast it is. */
    on: number;
    push: number;
  };
  /** How far the pointer has plucked the rows under it sideways. */
  shift: number;
}

export interface Piece {
  name: string;
  element: HTMLElement;
  color: Color;
  /** Where its section starts, and its height. */
  top: number;
  tall: number;
  /** It's built once, as a whole. If the light has to leave early what there is fades, and it waits again. */
  state: 'waiting' | 'building' | 'built' | 'fading';
  /** How bright it is: 1, or less while it fades. */
  shine: number;
  blocks: Block[];
  /** Text of it that the page shows by itself, from the start (`data-text`). The light keeps off it. */
  texts: TextLayout[];
  /** What the light builds first. */
  first: () => Plan | undefined;
  /** The top and bottom of all it draws. */
  extent: () => [top: number, bottom: number];
  /** Whether it can start, once enough of it shows. */
  ready: () => boolean;
  measure: () => void;
  script: () => Script;
  /** Where the light rests when it's done. */
  rest: () => Place;
  /** The link it rests under instead, as its underline. */
  under?: () => Anchor | undefined;
  /** Where the visitor has the light go once it's built, if anywhere. */
  lead?: () => Place | undefined;
  /** Someone points at it. The light comes, even from another piece. */
  asks?: () => boolean;
  /** Where the light is when the page opens on it, if not at its first row. */
  opens?: () => Place;
  /** Shows it finished: for reduced motion, and when the page's layout changes. */
  finish: () => void;
  /** Takes it back to nothing. */
  clear: () => void;
  /** The light has to leave in the middle of something. True if what's there stays. */
  keep?: () => boolean;
  /** How the light holds itself for the reaction test: its flash and tension, 0 to 1, and whether it waits. */
  test?: {
    flash: (now: number) => number;
    tension: () => number;
    ready: () => boolean;
  };
  tick: (dt: number, now: number) => void;
  draw: (frame: Frame) => void;
}

/** The top and bottom of everything some plans build. */
export function extentOf(plans: (Plan | undefined)[]): [number, number] {
  let top = Infinity;
  let bottom = -Infinity;
  for (const path of plans) {
    if (!path) continue;
    top = Math.min(top, path.foot - path.reach * path.passes.length);
    bottom = Math.max(bottom, path.foot);
  }
  return [top, bottom];
}

/** A piece that's only text, built block by block. The others start as one and add to it. */
export function piece(
  renderer: Renderer,
  name: string,
  blocks: Block[],
): Piece {
  const element = find(`[data-piece='${name}']`);
  const plain = [...element.querySelectorAll<HTMLElement>('[data-text]')];
  const made: Piece = {
    name,
    element,
    color: colorOf(element, '--ink'),
    top: 0,
    tall: 0,
    state: 'waiting',
    shine: 1,
    blocks,
    texts: [],
    first: () => blocks[0]?.plan,
    extent: () => extentOf(blocks.map((each) => each.plan)),
    ready: () => true,
    measure() {
      for (const each of blocks) measure(renderer, each);
      made.texts = plain.flatMap((each) => layoutOf(each) ?? []);
    },
    *script() {
      for (const each of blocks) yield* build(each);
    },
    rest: () => endOf(blocks[blocks.length - 1]),
    finish: () => blocks.forEach(show),
    clear: () => blocks.forEach(wipe),
    tick(dt) {
      for (const each of blocks) if (each.done) each.clock += dt;
    },
    draw(frame) {
      for (const each of blocks) drawBlock(renderer, made, each, frame);
    },
  };
  return made;
}

/** A piece that's there from the start, all of it the page's own text. The light only comes by. */
export function reading(renderer: Renderer, name: string): Piece {
  const made = piece(renderer, name, []);
  made.state = made.element.dataset.state = 'built';
  return Object.assign(made, {
    extent(): [number, number] {
      const lines = made.texts.flatMap((each) => each.lines);
      return [
        Math.min(...lines.map(({ top }) => top)),
        Math.max(...lines.map(({ bottom }) => bottom)),
      ];
    },
    rest: () => made.texts.at(-1)?.end ?? light,
  });
}

export function drawBlock(
  renderer: Renderer,
  { color, shine }: Piece,
  item: Block,
  { pointer, shift }: Frame,
  more: Partial<PrintLook> = {},
) {
  const { letters, big, there } = item;
  if (!letters || (item.clock < 0 && !there)) return;
  const { size } = letters.ink;
  renderer.drawPrint(letters, {
    clock: item.clock,
    color: item.color ?? color,
    big,
    there,
    shine: there ? 1 : shine,
    out: item.out,
    pluck: [
      pointer.x,
      pointer.y,
      // The bigger the letters, the further their rows give.
      big && item.done ? (shift * Math.min(230, size)) / 120 : 0,
      Math.max(60, size * 0.6),
    ],
    ...more,
  });
}
