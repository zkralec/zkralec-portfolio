/** Loads the small model files written by scripts/tiny-crew/pack.py: a tree of named joints, one mesh each. */
import { BufferAttribute, BufferGeometry, Object3D } from 'three';

interface Raw {
  name: string;
  parent: number;
  t?: [number, number, number];
  q?: [number, number, number, number];
  extras?: Record<string, number | number[]>;
  count?: number;
  tris?: number;
  lo?: [number, number, number];
  span?: [number, number, number];
  v?: number;
  n?: number;
  g?: number;
  i?: number;
}

export interface Joint {
  name: string;
  parent: number;
  raw: Raw;
  extras: Record<string, number | number[]>;
  geometry?: BufferGeometry;
}

export class Pack {
  private constructor(
    readonly palette: string[],
    private joints: Joint[],
  ) {}

  static async load(url: string): Promise<Pack> {
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(`No models at ${url}`);
    const zipped = response.body.pipeThrough(new DecompressionStream('gzip'));
    const data = await new Response(zipped).arrayBuffer();
    const length = new DataView(data).getUint32(0, true);
    const text = new TextDecoder().decode(new Uint8Array(data, 4, length));
    const { palette, parts } = JSON.parse(text) as { palette: string[]; parts: Raw[] }; // prettier-ignore
    const joints = parts.map((raw) => ({
      name: raw.name,
      parent: raw.parent,
      raw,
      extras: raw.extras ?? {},
      geometry: raw.count ? unpack(raw, data, 4 + length) : undefined,
    }));
    return new Pack(palette, joints);
  }

  /** A model's joints, its root first. */
  model(name: string): Joint[] {
    const root = this.joints.findIndex((j) => j.parent < 0 && j.name === name);
    if (root < 0) throw new Error(`No model named ${name}`);
    const inside = new Set([root]);
    return this.joints.filter(
      (joint, index) =>
        index === root || (inside.has(joint.parent) && inside.add(index)),
    );
  }

  /** The model as a tree of nodes, to be moved by its joints. What to draw on each is up to `dress`. */
  build(
    name: string,
    dress?: (joint: Joint, node: Object3D) => void,
  ): Record<string, Object3D> {
    const nodes = new Map<number, Object3D>();
    const named: Record<string, Object3D> = {};
    for (const joint of this.model(name)) {
      const node = new Object3D();
      const { t, q } = joint.raw;
      node.name = joint.name;
      if (t) node.position.fromArray(t);
      if (q) node.quaternion.fromArray(q);
      Object.assign(node.userData, joint.extras);
      nodes.set(this.joints.indexOf(joint), node);
      nodes.get(joint.parent)?.add(node);
      named[joint.name] = node;
      dress?.(joint, node);
    }
    return named;
  }
}

function unpack(raw: Raw, data: ArrayBuffer, start: number): BufferGeometry {
  const { count = 0, tris = 0, lo = [0, 0, 0], span = [0, 0, 0] } = raw;
  const v = new Uint16Array(data, start + raw.v!, count * 3);
  const n = new Int8Array(data, start + raw.n!, count * 3);
  const g = new Uint8Array(data, start + raw.g!, count * 3);
  const steps = new Int16Array(data, start + raw.i!, tris * 3);
  const position = new Float32Array(count * 3);
  const normal = new Int8Array(count * 4);
  const tag = new Uint8Array(count * 4);
  for (let axis = 0; axis < 3; axis++)
    for (let k = 0; k < count; k++) {
      position[k * 3 + axis] = lo[axis]! + (v[axis * count + k]! / 65535) * span[axis]!; // prettier-ignore
      normal[k * 4 + axis] = n[axis * count + k]!;
      tag[k * 4 + axis] = g[axis * count + k]!;
    }
  const index = new Uint16Array(tris * 3);
  let at = 0;
  for (let k = 0; k < index.length; k++) index[k] = at += steps[k]!;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 4, true));
  geometry.setAttribute('aTag', new BufferAttribute(tag, 4));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}
