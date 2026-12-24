/**
 * The three versions at /lab/hero-depth: what scrolling and the pointer do to the hero's rings, and
 * the currents that keep them alive. Plain numbers, no DOM and no clock;
 * src/scripts/hero-depth/field.ts turns them into a picture.
 *
 * Every version starts as the Eye exactly as the poster shows it. The rings do sit at different
 * depths, but each is sized so that from the first viewpoint they line up into the flat disc. Depth
 * appears only once something moves, so the poster stays right for all three.
 */
import { random } from './archive.ts';

export const versions = {
  fly: {
    title: 'Fly through',
    description:
      'The disc is the mouth of a tunnel, with the innermost ring farthest away. Scrolling moves you down the middle: the outer rings pass first, then the inner ones, and the last is gone as the work comes up.',
  },
  tilt: {
    title: 'Tilt',
    description:
      'The rings are stacked like a bowl, the outer ones closer to you. Scrolling lays the bowl back and the pointer turns it, so the rings slide past each other. You never move through them.',
  },
  unroll: {
    title: 'Unroll',
    description:
      'Nothing gets closer and nothing tilts. Scrolling opens every ring at the top and straightens it, the outer ones first, until each repo is one thread in a band under the headline.',
  },
} as const;
export type VersionName = keyof typeof versions;

/** Where the scene stands. All zeros is the Eye as the poster shows it. */
export interface Pose {
  /** How far toward the innermost ring the viewer has moved, as a share of the way. */
  fly: number;
  /** Radians the disc's top leans away, and its right side turns away. */
  pitch: number;
  yaw: number;
  /** How far the rings have straightened, 0 to 1. */
  unroll: number;
}

export const REST: Pose = { fly: 0, pitch: 0, yaw: 0, unroll: 0 };

/** How much of the way to the innermost ring the flight covers. By then the ring is out of view. */
export const FLIGHT = 0.8;
/** Above 1 the flight starts slowly, so there are rings left to pass until the hero is gone. */
const FLIGHT_CURVE = 1.45;
const LEAN_BACK = 0.5;
/** The most the pointer turns the disc, in radians. */
const POINTER_TURN = 0.13;
/** The bowl also sways by itself, so a phone, which has no pointer, shows its depth too. */
const SWAY = 0.035;
/** The rings lie flat once this share of the hero has scrolled by, while the band is in view. */
const FLAT_BY = 0.62;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};

export interface Moved {
  /** The share of the hero that has scrolled out of view, 0 to 1. */
  progress: number;
  /** Where the pointer pulls, from the middle of the hero to its edges: -1 to 1, y up. */
  lean: [number, number];
  /** Seconds of motion of its own so far, and how much of it is allowed yet, 0 to 1. */
  clock: number;
  alive: number;
}

/** The pose a version asks for. */
export function poseOf(
  version: VersionName,
  { progress, lean, clock, alive }: Moved,
): Pose {
  const p = clamp01(progress);
  if (version === 'fly') return { ...REST, fly: FLIGHT * p ** FLIGHT_CURVE };
  if (version === 'unroll') return { ...REST, unroll: smooth(p / FLAT_BY) };
  return {
    ...REST,
    pitch:
      LEAN_BACK * smooth(p / 0.9) +
      POINTER_TURN * lean[1] +
      SWAY * alive * Math.sin(clock * 0.31),
    yaw: POINTER_TURN * lean[0] + SWAY * alive * Math.sin(clock * 0.23 + 1),
  };
}

// -------------------------------------------------------------------------------------- Currents

export interface Wave {
  /** Radians per disc radius, along x and y. */
  k: [number, number];
  /** The way it pushes: across its own direction, so particles never bunch up. */
  push: [number, number];
  phase: number;
  /** Radians a second. */
  rate: number;
}

export const WAVES = 5;

/**
 * Slow currents that carry the particles around their places: the curl of a few plane waves with
 * fixed random directions. Together their push averages 1.
 */
export const waves: Wave[] = Array.from({ length: WAVES }, (_, i) => {
  // Evenly spread directions, so the field has no grain.
  const angle = Math.PI * (i / WAVES + 0.1 * random(7, i, 0)) * 2;
  const length = 0.34 + 0.4 * random(7, i, 1);
  const [x, y] = [Math.cos(angle), Math.sin(angle)];
  const strength = Math.sqrt(2 / WAVES);
  return {
    k: [(x * Math.PI * 2) / length, (y * Math.PI * 2) / length],
    push: [y * strength, -x * strength],
    phase: Math.PI * 2 * random(7, i, 2),
    rate: (0.3 + 0.4 * random(7, i, 3)) * (i % 2 ? -1 : 1),
  };
});
