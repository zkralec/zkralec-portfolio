/**
 * The little guys of "night shift" and "class photo": old computers of five kinds. What they look like, and how
 * each goes to sleep. A case is made of rows, and the eyes are whole and bright.
 */
import type { Color, Renderer } from '../render';
import type { Place } from '../rest';
import {
  across,
  clamp,
  heights,
  lay,
  mix,
  rise,
  rounded,
  swell,
  without,
  type Outline,
} from './outline';

export type Kind = 'box' | 'laptop' | 'classic' | 'wide' | 'tiny';

interface Build {
  /** The case, and how much of it is around the screen: beside it, above it and below it. */
  wide: number;
  tall: number;
  round: number;
  rim: [side: number, above: number, below: number];
  /** Half its eyes' width and height, and half of what's between them. */
  eye: [wide: number, tall: number];
  apart: number;
}
/** In px, when a floor is this high. */
export const SIZE = 42;
const BUILDS: Record<Kind, Build> = {
  box: {
    wide: 68,
    tall: 56,
    round: 13,
    rim: [8, 7.5, 12],
    eye: [4.6, 8.6],
    apart: 11,
  },
  laptop: {
    wide: 80,
    tall: 52,
    round: 6,
    rim: [5.5, 5.5, 7],
    eye: [4.8, 8.2],
    apart: 13,
  },
  classic: {
    wide: 56,
    tall: 68,
    round: 8,
    rim: [7.5, 7.5, 22],
    eye: [4.3, 8.4],
    apart: 9.5,
  },
  wide: {
    wide: 92,
    tall: 50,
    round: 7,
    rim: [5.5, 5.5, 8],
    eye: [5, 7.8],
    apart: 15,
  },
  tiny: {
    wide: 54,
    tall: 48,
    round: 16,
    rim: [7.5, 7, 10],
    eye: [4.8, 8.8],
    apart: 9.5,
  },
};
export const sizeOf = (kind: Kind) => BUILDS[kind];

/** How one is right now. What isn't given is as when it's just looking. */
export interface Pose {
  /** The middle of its case on the page, and the sill it holds on to. */
  x: number;
  y: number;
  sill: { left: number; right: number; y: number };
  size: number;
  tilt: number;
  /** How much wider and higher than usual. */
  wider: number;
  higher: number;
  /** Where it looks, -1 to 1 each way, and how far its eyes are open. */
  lookX: number;
  lookY: number;
  open: number;
  /** 0 to 1: eyes closed for joy, and squeezed shut. */
  happy: number;
  tight: number;
  /** 0 to 1: how far its mouth is open. */
  mouth: number;
  /** 1 to 0: its screen is on, or has gone out in a line and then a dot, like an old tube. */
  screen: number;
  /** 1 to 0: how far a laptop is open. */
  lid: number;
  /** The tiny one's antennas, 1 upright to 0 hanging. */
  ears: [number, number];
  /** Hands on the sill, 0 to 1. One can be before its mouth. */
  hands: number;
  polite: number;
  /** How bright it is next to the others, 1 unless it's given. */
  bright?: number;
  /** It shows its back. */
  back?: boolean;
  /** 0 to 1: how far its tongue is out, with one eye closed. */
  tongue?: number;
}
/** While the light builds them: 0 or 1 where it has been, and how hot the rows there still are. */
export interface Glow {
  seen: (x: number, y: number) => number;
  heat: (x: number, y: number) => number;
}

/** What going to sleep does to each of them, this long after the pat, and how long it takes until it's gone. */
export const ASLEEP: Record<Kind, number> = {
  box: 1.5,
  laptop: 1.5,
  classic: 1.65,
  wide: 1.7,
  tiny: 1.6,
};
export function sleepily(kind: Kind, t: number, pose: Pose) {
  const drowsy = (from: number, to: number) => {
    pose.open *= 1 - rise(t, from, to);
  };
  const yawn = (from: number, to: number, most = 1) => {
    const wide = swell(t, from, to) ** 0.7;
    pose.mouth = Math.max(pose.mouth, wide * most);
    pose.tight = Math.max(pose.tight, rise(wide, 0.35, 0.7));
    pose.y -= wide * 4 * pose.size;
    pose.higher += wide * 0.07;
    pose.lookX *= 1 - wide;
    pose.lookY *= 1 - wide;
  };
  switch (kind) {
    case 'box':
      // Wriggles with joy, and goes out like an old tube.
      pose.happy = 1 - rise(t, 0.34, 0.42);
      pose.tilt += Math.sin(t * 26) * 0.13 * (1 - rise(t, 0.25, 0.4));
      yawn(0.4, 1);
      drowsy(0.92, 1.1);
      pose.screen = 1 - rise(t, 1.08, 1.34);
      break;
    case 'laptop':
      // Too shy to be looked at, so it hides behind its own lid. Then it closes it for good.
      pose.happy = 1 - rise(t, 0.4, 0.5);
      pose.lid = 1 - 0.55 * swell(t, 0.02, 0.5) - rise(t, 1.02, 1.36);
      yawn(0.48, 1, 0.7);
      drowsy(0.9, 1.05);
      break;
    case 'classic': {
      // Not tired at all. Then the biggest yawn of them, behind its hand, and it's gone at once.
      const no = swell(t, 0, 0.42);
      pose.x += Math.sin(t * 30) * 5 * no * pose.size;
      pose.tilt -= Math.sin(t * 30) * 0.05 * no;
      pose.open *= 1 - 0.55 * rise(t, 0.05, 0.2);
      yawn(0.42, 1.14, 1.25);
      pose.polite = swell(t, 0.42, 1.2) ** 0.5;
      const falls = rise(t, 1.14, 1.26);
      pose.tilt += (falls - 0.25 * swell(t, 1.26, 1.44)) * 0.34;
      pose.y += falls * 9 * pose.size;
      drowsy(1.1, 1.18);
      break;
    }
    case 'wide': {
      // Half asleep already. It stretches as far as it goes, and slowly comes apart.
      const stretch = swell(t, 0.16, 1.1);
      pose.wider += stretch * 0.2;
      pose.higher -= stretch * 0.08;
      yawn(0.16, 1.1, 0.9);
      drowsy(0.95, 1.2);
      pose.tilt += rise(t, 1.05, 1.5) * 0.16;
      pose.y += rise(t, 1.05, 1.5) * 6 * pose.size;
      break;
    }
    case 'tiny': {
      // Jumps for joy. One antenna drops, and then the other.
      const jump = Math.abs(Math.sin(t * 12.5)) * (1 - rise(t, 0.4, 0.52));
      pose.y -= jump * 13 * pose.size;
      pose.higher += jump * 0.12;
      pose.wider -= jump * 0.07;
      pose.happy = 1 - rise(t, 0.5, 0.58);
      yawn(0.54, 1.06);
      pose.ears = [1 - rise(t, 1.02, 1.16), 1 - rise(t, 1.2, 1.36)];
      drowsy(1, 1.2);
    }
  }
}

const HALF = Math.PI / 2;
const kindIsTired = (kind: Kind) => kind === 'wide' || kind === 'classic';

/** Draws some of them: what's behind each goes first, so they stand in front of the wall. */
export function drawGuys(
  renderer: Renderer,
  color: Color,
  shine: number,
  lamp: Place,
  poses: { kind: Kind; pose: Pose }[],
  pitch: number,
  glow?: Glow,
) {
  const thick = pitch * 0.33;
  const drawn = poses.map(({ kind, pose }) => {
    const build = BUILDS[kind];
    const { size, tilt } = pose;
    const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
    const wide = build.wide * pose.wider;
    const tall = build.tall * pose.higher * (kind === 'laptop' ? pose.lid : 1);
    // A laptop's lid closes down onto its keys, and the others give around their middle.
    const drop = kind === 'laptop' ? (build.tall - tall) / 2 : 0;
    const on = (x: number, y: number): Place => ({
      x: pose.x + (x * cos - (y + drop) * sin) * size,
      y: pose.y + (x * sin + (y + drop) * cos) * size,
    });
    const place = (outline: Outline) => outline.map(({ x, y }) => on(x, y));
    const [side, above, below] = build.rim;
    const low = tall / build.tall;
    const screen = {
      wide: Math.max(1, wide - side * 2),
      tall: Math.max(1, tall - (above + below) * low),
      y: ((above - below) / 2) * low,
    };
    return {
      kind,
      pose,
      build,
      on,
      screen,
      tall,
      wide,
      outer: place(rounded(wide, Math.max(4, tall), build.round)),
      inner: place(
        rounded(screen.wide, screen.tall, build.round * 0.62).map(
          ({ x, y }) => ({ x, y: y + screen.y }),
        ),
      ),
      around: place(
        rounded(wide + 7, Math.max(4, tall) + 7, build.round + 3.5),
      ),
      keys:
        kind === 'laptop'
          ? place(
              rounded(build.wide + 8, 7, 3).map(({ x, y }) => ({
                x,
                y: y + tall / 2 + 4.5,
              })),
            )
          : null,
    };
  });
  type Drawn = (typeof drawn)[number];

  /** Rows of an outline, each at the same place on it wherever it goes. */
  const fill = (
    outline: Outline,
    from: number,
    holes: Outline[],
    bright: (x: number, y: number) => number,
    step = pitch,
    half = thick,
  ) => {
    const [top, bottom] = heights(outline);
    for (
      let y = from + (Math.ceil((top - from) / step - 0.5) + 0.5) * step;
      y < bottom;
      y += step
    )
      lay(
        renderer,
        without(
          across(outline, y),
          holes.flatMap((hole) => across(hole, y)),
        ),
        y,
        half,
        (x) => bright(x, y),
      );
  };
  const seen = glow?.seen ?? (() => 1);
  /** The side towards the light is brighter. */
  const lit =
    (base: number, { bright = 1 }: Pose) =>
    (x: number, y: number) => {
      const far = Math.hypot(lamp.x - x, lamp.y - y);
      return shine * seen(x, y) * (base * bright + 0.32 * Math.exp(-far / 120));
    };

  /** What's not case: its screen, or from behind some slots. */
  const holesOf = ({ pose, inner, wide, on }: Drawn) =>
    pose.back
      ? [-7, 0, 7].map((y) =>
          rounded(wide * 0.5, 2.6, 1).map((at) => on(at.x, at.y + y)),
        )
      : [inner];
  const antennas = ({ pose, on, tall }: Drawn): [Place, Place][] =>
    [-1, 1].map((side, i) => {
      const up = pose.ears[i];
      const turn = mix(2.5, 0.42, up) * side - HALF;
      const root = { x: side * 11, y: -tall / 2 + 1 };
      return [
        on(root.x, root.y),
        on(root.x + Math.cos(turn) * 17, root.y + Math.sin(turn) * 17),
      ];
    });
  /** Its paws on the sill. A laptop has its keys there, and one paw may be before a mouth instead. */
  const pawsOf = ({ kind, pose }: Drawn): Place[] => {
    if (pose.hands < 0.05 || kind === 'laptop') return [];
    const { left, right, y } = pose.sill;
    const down = y - 2 * pose.size + (1 - pose.hands) * 9 * pose.size;
    const paws = [{ x: left, y: down }];
    if (pose.polite < 0.1) paws.push({ x: right, y: down });
    return paws;
  };
  const beforeMouth = ({ pose, build, on }: Drawn): Place => {
    const mouth = on(4, build.tall * 0.27);
    return {
      x: mix(pose.sill.right, mouth.x, pose.polite),
      y: mix(pose.sill.y, mouth.y, pose.polite),
    };
  };
  const drawPaw = ({ x, y }: Place, size: number) => {
    for (const [k, w] of [
      [-1, 3.4],
      [0, 5],
      [1, 4],
    ])
      renderer.stroke(
        x - w * size,
        y + k * pitch,
        x + w * size,
        y + k * pitch,
        thick,
        thick,
        0.95 * shine,
        0.95 * shine,
      );
  };
  const hidePaw = ({ x, y }: Place, size: number) =>
    renderer.stroke(x - 3, y, x + 3, y, 7 * size, 7 * size, 1, 1);

  // What's behind them goes, first behind their paws and then behind the rest.
  for (const each of drawn)
    for (const paw of pawsOf(each)) hidePaw(paw, each.pose.size);
  renderer.drawStrokes([1, 1, 1], 0, 1, true);
  for (const each of drawn)
    for (const paw of pawsOf(each)) drawPaw(paw, each.pose.size);
  renderer.drawStrokes(color, 0, 0.3);
  for (const each of drawn) {
    const { size } = each.pose;
    fill(each.around, each.pose.y, [], seen, 1.5, 1);
    if (each.kind === 'tiny')
      for (const [a, b] of antennas(each))
        renderer.stroke(
          a.x,
          a.y,
          b.x,
          b.y,
          4.5 * size,
          5.5 * size,
          seen(a.x, a.y),
          seen(b.x, b.y),
        );
    if (each.keys) fill(each.keys, each.pose.y, [], seen, 1.5, 1.6);
  }
  renderer.drawStrokes([1, 1, 1], 0, 1, true);

  // The cases.
  for (const each of drawn) {
    const { pose, outer, inner, keys } = each;
    const { size } = pose;
    fill(outer, pose.y, holesOf(each), lit(0.86, pose));
    if (pose.screen > 0.3 && !pose.back)
      fill(inner, pose.y, [], () => 0.13 * shine);
    if (keys) fill(keys, pose.y, [], lit(0.86, pose));
    if (pose.back) continue;
    if (each.kind === 'classic') {
      // Its slot, under the screen.
      const [a, b] = [
        each.on(2, each.tall / 2 - 10),
        each.on(16, each.tall / 2 - 10),
      ];
      const power = shine * seen(a.x, a.y) * (pose.bright ?? 1);
      renderer.stroke(a.x, a.y, b.x, b.y, 1.5 * size, 1.5 * size, power, power);
    }
    if (each.kind === 'tiny')
      for (const [a, b] of antennas(each)) {
        const power = shine * seen(b.x, b.y) * (pose.bright ?? 1);
        const thin = 1.2 * size;
        renderer.stroke(
          a.x,
          a.y,
          b.x,
          b.y,
          thin,
          thin,
          0.7 * power,
          0.8 * power,
        );
        renderer.stroke(b.x, b.y, b.x, b.y, 3 * size, 3 * size, power, power);
      }
  }
  renderer.drawStrokes(color, 0, 0.28);
  if (glow) {
    // Rows the light has only just laid are still white.
    for (const each of drawn)
      fill(each.outer, each.pose.y, holesOf(each), glow.heat);
    renderer.drawStrokes(color, 0, 1);
  }

  // Their faces, whole and bright.
  for (const each of drawn) {
    const { pose, build, on, screen } = each;
    const { size } = pose;
    const line = (
      ax: number,
      ay: number,
      bx: number,
      by: number,
      half: number,
      bright = 1,
    ) => {
      const [a, b] = [on(ax, ay), on(bx, by)];
      const power = bright * shine * mix(0.35, 1, pose.bright ?? 1);
      renderer.stroke(
        a.x,
        a.y,
        b.x,
        b.y,
        half * size,
        half * size,
        power,
        power,
      );
    };
    if (pose.screen < 1) {
      // The picture falls to a line, and the line to a dot.
      const wide = clamp((pose.screen - 0.12) / 0.6);
      if (pose.screen > 0.02)
        line(
          (-wide * screen.wide) / 2.4,
          screen.y,
          (wide * screen.wide) / 2.4,
          screen.y,
          mix(1.6, 1.3, wide),
        );
      continue;
    }
    if (pose.back || (each.kind === 'laptop' && pose.lid < 0.3)) continue;
    const room = each.tall / build.tall;
    const middleX =
      pose.lookX * (screen.wide / 2 - build.apart - build.eye[0] - 2.5);
    const middleY =
      screen.y -
      (pose.mouth > 0.1 ? 3.5 * pose.mouth : 1) +
      pose.lookY * (screen.tall / 2 - build.eye[1] - 1.5) * 0.9;
    const [eyeWide, eyeTall] = [build.eye[0], build.eye[1] * room];
    for (const side of [-1, 1]) {
      const x =
        middleX + side * build.apart * (1 - 0.12 * Math.abs(pose.lookX));
      if (pose.happy > 0.5) {
        // ^ ^
        const [w, h] = [eyeWide * 1.35, 4.6 * room];
        for (let k = 0; k < 4; k++) {
          const [a, b] = [k, k + 1].map((n) => (n / 4) * 2 - 1);
          line(
            x + a * w,
            middleY + h * (a * a) - h / 2,
            x + b * w,
            middleY + h * (b * b) - h / 2,
            1.9,
          );
        }
      } else if (pose.tight > 0.5 || (side > 0 && (pose.tongue ?? 0) > 0.5)) {
        // > <
        const w = eyeWide * 0.95;
        for (const up of [-1, 1])
          line(
            x - side * w,
            middleY + up * 4.4 * room,
            x + side * -w * -0.9,
            middleY,
            1.8,
          );
      } else {
        const open = clamp(pose.open);
        if (kindIsTired(each.kind) && open > 0.2 && open < 0.95) {
          // Its lid is down that far, and flat.
          const lid = middleY + eyeTall * (1 - 2 * open);
          for (let y = lid; y < middleY + eyeTall - 0.4; y += 1.3) {
            const under = Math.max(0, y - (middleY + eyeTall - eyeWide));
            const w = Math.sqrt(Math.max(0, eyeWide ** 2 - under ** 2));
            line(x - w + 0.8, y, x + w - 0.8, y, 0.9);
          }
          line(x - eyeWide, lid, x + eyeWide, lid, 1.1);
          continue;
        }
        const half = mix(1.5, eyeWide, clamp(open * 1.6));
        const reach = Math.max(0, eyeTall * open - half);
        const flat = Math.max(0, eyeWide * 1.25 * (1 - clamp(open * 1.6)));
        // Closed eyes hang a little lower.
        const y = middleY + (1 - open) * 3.5 * room;
        line(x - flat, y - reach, x + flat, y + reach, half);
      }
    }
    if (pose.tongue) {
      const y = middleY + eyeTall + 4;
      line(middleX - 5, y, middleX + 5, y, 1.4);
      line(middleX + 1.5, y + 1, middleX + 1.5, y + 7 * pose.tongue, 3.1, 0.8);
    }
    if (pose.mouth > 0.08) {
      const half = mix(2, 7.2, pose.mouth);
      const tall = mix(0, 3.6, pose.mouth);
      const y = middleY + eyeTall + 1.5 + half * 0.5;
      line(0, y - tall, 0, y + tall, half * 0.92, 0.82);
    }
  }
  renderer.drawStrokes(color, 0, 0.86);

  const polite = drawn.filter(({ pose }) => pose.polite >= 0.1);
  for (const each of polite) hidePaw(beforeMouth(each), each.pose.size);
  renderer.drawStrokes([1, 1, 1], 0, 1, true);
  for (const each of polite) drawPaw(beforeMouth(each), each.pose.size);
  renderer.drawStrokes(color, 0, 0.3);
}
