/** Small parts made of boxes, in the same format as the models from Blender. */
import { BufferAttribute, BufferGeometry } from 'three';
import type { Joint } from './pack';

/** From and to in x, y and z, the name of its surface, and how open it is to the sky. */
export type Block = [number, number, number, number, number, number, coat: string, open?: number]; // prettier-ignore

const SIDES: [axis: 0 | 1 | 2, way: 1 | -1][] = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]; // prettier-ignore

export function plank(name: string, palette: string[], blocks: Block[]): Joint {
  const position: number[] = [];
  const normal: number[] = [];
  const tag: number[] = [];
  const index: number[] = [];
  for (const [x0, y0, z0, x1, y1, z1, coat, open = 0.9] of blocks) {
    const low = [x0, y0, z0];
    const high = [x1, y1, z1];
    for (const [axis, way] of SIDES) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      const at = position.length / 3;
      for (const [s, t] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ] as const) {
        const p = [0, 0, 0];
        p[axis] = way > 0 ? high[axis]! : low[axis]!;
        p[u] = s ? high[u]! : low[u]!;
        p[v] = t ? high[v]! : low[v]!;
        const n = [0, 0, 0, 0];
        n[axis] = 127 * way;
        position.push(...p);
        normal.push(...n);
        tag.push(palette.indexOf(coat), Math.round(open * 255), 0, 0);
      }
      index.push(...(way > 0 ? [at, at + 1, at + 2, at, at + 2, at + 3] : [at, at + 2, at + 1, at, at + 3, at + 2])); // prettier-ignore
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3)); // prettier-ignore
  geometry.setAttribute('normal', new BufferAttribute(new Int8Array(normal), 4, true)); // prettier-ignore
  geometry.setAttribute('aTag', new BufferAttribute(new Uint8Array(tag), 4));
  geometry.setIndex(new BufferAttribute(new Uint16Array(index), 1));
  return { name, parent: -1, raw: { name, parent: -1 }, extras: {}, geometry };
}
