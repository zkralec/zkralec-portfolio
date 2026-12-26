/**
 * Draws the machines for the pictures that stand in for the scene. Only scripts/two-sided/stills.ts asks
 * for this: no page loads it.
 */
import {
  Group,
  Vector2,
  type Material,
  type Mesh,
  type Scene,
  type ShaderMaterial,
  type Texture,
} from 'three';
import {
  eyeAt,
  slabAt,
  wallAt,
  type Design,
  type Side,
} from '../../../lib/two-sided-lens';
import { matter, side as lightOf } from './light';
import type { Label, Machine, Palette } from './machine';
import type { Paint } from './shape';
import { makeSlab, type Slab } from './slab';
import { View, type Moment } from './view';

export interface Shot {
  /** Which slab, and which side of it. */
  index: number;
  side: Side;
  state: Pick<Moment, 'loop' | 'sorter' | 'post'>;
}

export interface Taken {
  /** PNGs: the slab with its machine and without, each on its own paper and on dark paper. */
  whole: [own: string, dark: string];
  bare: [own: string, dark: string];
  labels: Record<string, Label>;
}

const DARK: Paint = [44, 44, 44];

/** What a view keeps to itself. */
interface Open {
  scene: Scene;
  slabs: Slab[];
  wall: { wall: ShaderMaterial };
}

/** `around` is how much there is to see past the slab, in design units; `scale` is px per unit. */
export async function takeStills(
  design: Design,
  palette: Palette,
  fonts: { slab: string },
  shots: Shot[],
  around: number,
  scale: number,
): Promise<Taken[]> {
  const { width, height, thickness } = design;
  const canvas = document.createElement('canvas');
  const view = new View(canvas, design, palette, fonts);
  await view.build();
  view.resize(width + 2 * around, height + 2 * around, 1, scale);
  const { scene, slabs, wall } = view as unknown as Open;
  const { uColor, uEdge } = wall.wall.uniforms;
  const lit = [uColor.value.clone(), uEdge.value.clone()];

  const shared = lightOf();
  const { uGrain } = (slabs[0].machine.material as ShaderMaterial).uniforms;
  const grain = uGrain.value as Texture;
  const nothing: Machine<never> = {
    group: new Group(),
    holes: [],
    shown: [],
    outside: [],
    set() {},
    labels: () => ({}),
    material: matter(
      shared,
      grain,
      { half: new Vector2(width / 2, height / 2), thickness },
      [],
    ) as Material,
  };
  const empty = makeSlab({ design, palette, grain }, shared, nothing);
  empty.group.visible = false;
  scene.add(empty.group);

  /** Another color for the slab itself and the wall; the machine keeps its own. */
  const dye = ({ group }: Slab, dark: boolean) => {
    group.traverse((part) => {
      if (part.name !== 'board' && part.name !== 'plate') return;
      const { paint } = (part as Mesh).geometry.attributes;
      const kept: Float32Array = (part.userData.paint ??= Float32Array.from(
        { length: paint.count * 3 },
        (_, i) => paint.getComponent(Math.floor(i / 3), i % 3),
      ));
      for (let i = 0; i < paint.count * 3; i++)
        paint.setComponent(
          Math.floor(i / 3),
          i % 3,
          dark ? DARK[i % 3] / 255 : kept[i],
        );
      paint.needsUpdate = true;
    });
    if (dark) for (const { value } of [uColor, uEdge]) value.setScalar(0.02);
    else [uColor, uEdge].forEach(({ value }, i) => value.copy(lit[i]));
  };

  const taken = shots.map(({ index, side, state }): Taken => {
    const turned = side === 'back' ? 1 : 0;
    const eye = eyeAt(design, turned);
    const matrix = slabAt(design, 0, { turned });
    const moment: Moment = {
      left: -width / 2 - around,
      top: height / 2 + around,
      eye,
      wall: wallAt(design, turned),
      slabs: slabs.map((_, i) => ({ matrix, near: i === index, tab: 1 })),
      ...state,
    };
    const shoot = (slab: Slab) =>
      [false, true].map((dark) => {
        dye(slab, dark);
        view.draw(moment, [false, false, false]);
        return canvas.toDataURL('image/png');
      }) as [string, string];
    const slab = slabs[index];
    const whole = shoot(slab);
    const labels =
      side === 'back'
        ? view.labels(index, matrix, eye)
        : ({} as Taken['labels']);
    slab.group.visible = false;
    slabs[index] = empty;
    const bare = shoot(empty);
    slabs[index] = slab;
    empty.group.visible = false;
    return { whole, bare, labels };
  });
  view.dispose();
  return taken;
}
