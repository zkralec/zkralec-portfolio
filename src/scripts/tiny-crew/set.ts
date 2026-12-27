/** Pieces every set is built from: the headline standing on its page letters, and long stepped decks. */
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  type Material,
} from 'three';
import type { Kit, Paint } from './kit';
import type { ShiftLens } from './lens';
import type { Letter } from './page';

export interface Stood {
  letter: Letter;
  node: Group;
  /** Size of an em in world units, and the depth of the front face. */
  em: number;
  z: number;
}

/** Puts a model of each letter exactly over the page's letter. `depth` gives the line's distance. */
export function stand(
  kit: Kit,
  lens: ShiftLens,
  letters: Letter[],
  paint: Paint,
  depth: (letter: Letter) => number,
): { group: Group; stood: Stood[] } {
  const group = new Group();
  const stood = letters
    .filter(({ char }) => kit.has(char))
    .map((letter) => {
      const z = depth(letter);
      const em = letter.size / lens.scale(z);
      const node = kit.make(letter.char, paint) as Group;
      node.position.copy(lens.point(letter.x, letter.baseline, z));
      node.scale.setScalar(em);
      group.add(node);
      return { letter, node, em, z };
    });
  return { group, stood };
}

/** A strip of quads along x: `profile` is (z, y) from back to front, one material per segment. */
export function deck(
  profile: [number, number][],
  materials: Material[],
  half = 60,
): Group {
  const group = new Group();
  for (let k = 0; k < profile.length - 1; k++) {
    const [z0, y0] = profile[k]!;
    const [z1, y1] = profile[k + 1]!;
    const length = Math.hypot(z1 - z0, y1 - y0);
    const ny = (z1 - z0) / length;
    const nz = -(y1 - y0) / length;
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new Float32BufferAttribute(
        [-half, y0, z0, -half, y1, z1, half, y1, z1, half, y0, z0],
        3,
      ),
    );
    geometry.setAttribute(
      'normal',
      new Float32BufferAttribute(
        Array.from({ length: 4 }, () => [0, ny, nz]).flat(),
        3,
      ),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const mesh = new Mesh(geometry, materials[k]);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
