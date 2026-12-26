import { Group, Vector2, Vector4, type Mesh } from 'three';
import { tabOf } from '../../../lib/two-sided-lens';
import { matter, Numbers, side, type Side } from './light';
import { declare, meshOf, type Machine, type Making } from './machine';
import { circle, Pile, rect } from './shape';

export interface Slab {
  group: Group;
  /** Both sides' light, each in the frame of its own side. */
  front: Side;
  back: Side;
  tab: Mesh;
  shown: { mesh: Mesh; move?(mesh: Mesh): void }[];
  machine: Machine<never>;
}

/** The solid itself: board, the plate on its back, the tab, and whatever shows through the front. */
export function makeSlab(
  { design, palette, grain }: Omit<Making, 'shared'>,
  back: Side,
  machine: Machine<never>,
): Slab {
  const { width: W, height: H, thickness: T } = design;
  const group = new Group();
  group.matrixAutoUpdate = false;
  const front = side();
  const numbers = new Numbers();
  const n = numbers.of;
  const { holes, shown, over } = machine;
  const distance = holes
    .map(({ x, y, radius, size }) =>
      size
        ? `box(p, ${n(x, y)}, ${n(size[0] / 2, size[1] / 2)}, ${n(radius)})`
        : `disc(p, ${n(x, y)}, ${n(radius)})`,
    )
    .reduceRight((a, b) => `min(${b}, ${a})`, '1e4');
  const half = new Vector2(W / 2, H / 2);
  const paper = matter(
    front,
    grain,
    { half, thickness: T },
    over?.casters ?? [],
    {
      glsl: declare(numbers) + (over?.glsl ?? ''),
      front: true,
      holes: distance,
      bump: 0.2,
    },
  );
  Object.assign(paper.uniforms, over?.uniforms, {
    N: { value: numbers.list.length ? numbers.list : [new Vector4()] },
  });

  const solid = new Pile().add({
    outline: rect(-W / 2, -H / 2, W, H, 3),
    holes: holes.map(({ x, y, radius, size }) =>
      size
        ? rect(x - size[0] / 2, y - size[1] / 2, ...size, radius)
        : circle(radius, x, y),
    ),
    from: -T / 2 + 2,
    to: T / 2,
    color: palette.cotton,
    caster: 1,
    chamfer: 0.7,
    layers: [
      [-T * 0.2, palette.cotton],
      [T * 0.2, palette.signal],
      [T / 2, palette.cotton],
    ],
  });
  group.add(meshOf(solid, paper, 'board'));

  const { left, width, height, thickness } = tabOf(design);
  const strip = new Pile().add({
    outline: rect(left, -H / 2 - height, width, height + 30, [7, 7, 0, 0]),
    from: -thickness / 2,
    to: thickness / 2,
    color: palette.signal,
    chamfer: 0.9,
    under: true,
  });
  const pull = meshOf(strip, paper, 'tab');
  group.add(pull);

  const seen = shown.map(({ name, pile, move }) => {
    const mesh = meshOf(pile, paper, name);
    group.add(mesh);
    return { mesh, move };
  });

  const rear = machine.group;
  rear.rotation.y = Math.PI;
  rear.position.z = -T / 2;
  group.add(rear);
  const plate = new Pile().add({
    outline: rect(-W / 2, -H / 2, W, H, 3),
    from: -2,
    to: 0,
    color: palette.plaster,
    chamfer: 0.5,
  });
  rear.add(meshOf(plate, machine.material, 'plate'));
  return { group, front, back, tab: pull, shown: seen, machine };
}
