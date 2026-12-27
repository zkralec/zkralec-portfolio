/**
 * Loads the model files written by scripts/tiny-crew (bin.py): a JSON header with the parts of every
 * model, then their vertices. A model is a tree of named parts, so a robot is posed by its joints.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  type Material,
  type Object3D,
} from 'three';

interface Prim {
  m: string;
  count: number;
  v: number;
  n: number;
  i: number;
  tris: number;
  wide: boolean;
  x?: number;
  xs?: number;
}
interface Part {
  name: string;
  parent: number;
  t: [number, number, number];
  q: [number, number, number, number];
  extras: Record<string, number>;
  prims: Prim[];
}
export type Paint = Record<string, Material>;

export class Kit {
  private geometries = new Map<Prim, BufferGeometry>();

  private constructor(
    private parts: Part[],
    private data: ArrayBuffer,
    private start: number,
  ) {}

  static async load(url: string): Promise<Kit> {
    const data = await (await fetch(url)).arrayBuffer();
    const length = new DataView(data).getUint32(0, true);
    const header = JSON.parse(
      new TextDecoder().decode(new Uint8Array(data, 4, length)),
    ) as { nodes: Part[] };
    return new Kit(header.nodes, data, 4 + length);
  }

  has(name: string): boolean {
    return this.parts.some((part) => part.parent < 0 && part.name === name);
  }

  /** A new copy of a model. Parts keep their names; geometry is shared between copies. */
  make(name: string, paint: Paint): Object3D {
    const root = this.parts.findIndex(
      (part) => part.parent < 0 && part.name === name,
    );
    if (root < 0) throw new Error(`No model named ${name}`);
    const made = new Map<number, Object3D>();
    this.parts.forEach((part, index) => {
      if (index !== root && !made.has(part.parent)) return;
      const node = new Group();
      node.name = part.name;
      node.position.fromArray(part.t);
      node.quaternion.fromArray(part.q);
      node.userData = { ...part.extras };
      for (const prim of part.prims) {
        const material = paint[prim.m];
        if (!material) throw new Error(`${name} needs a material "${prim.m}"`);
        const mesh = new Mesh(this.geometry(prim), material);
        mesh.name = prim.m;
        mesh.castShadow = !material.userData['ghost'];
        mesh.receiveShadow = true;
        node.add(mesh);
      }
      made.set(index, node);
      if (index !== root) made.get(part.parent)?.add(node);
    });
    return made.get(root)!;
  }

  private geometry(prim: Prim): BufferGeometry {
    const known = this.geometries.get(prim);
    if (known) return known;
    const { data, start } = this;
    const geometry = new BufferGeometry();
    const positions = new Float32Array(data, start + prim.v, prim.count * 3);
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    const normals = new Int16Array(data, start + prim.n, prim.count * 4);
    geometry.setAttribute('normal', new BufferAttribute(normals, 4, true));
    const Index = prim.wide ? Uint32Array : Uint16Array;
    geometry.setIndex(
      new BufferAttribute(new Index(data, start + prim.i, prim.tris * 3), 1),
    );
    if (prim.x !== undefined && prim.xs) {
      const extra = new Float32Array(
        data,
        start + prim.x,
        prim.count * prim.xs,
      );
      geometry.setAttribute('extra', new BufferAttribute(extra, prim.xs));
    }
    this.geometries.set(prim, geometry);
    return geometry;
  }
}
