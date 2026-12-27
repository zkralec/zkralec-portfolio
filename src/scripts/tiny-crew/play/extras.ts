/** Small things drawn many at a time: ropes and hoses, halos and dust, and the dark under what stands. */
import {
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import type { Light } from './paint';
import type { View } from './view';

/** Copies of one shape, each with a few numbers of its own that are written anew for every frame. */
class Copies {
  readonly geometry = new InstancedBufferGeometry();
  private fields: { at: Float32Array; size: number; attribute: InstancedBufferAttribute }[]; // prettier-ignore
  private count = 0;

  constructor(
    shape: BufferGeometry,
    private most: number,
    fields: Record<string, number>,
  ) {
    this.geometry.setIndex(shape.index);
    this.geometry.setAttribute('position', shape.getAttribute('position'));
    this.fields = Object.entries(fields).map(([name, size]) => {
      const at = new Float32Array(most * size);
      const attribute = new InstancedBufferAttribute(at, size);
      attribute.setUsage(DynamicDrawUsage);
      this.geometry.setAttribute(name, attribute);
      return { at, size, attribute };
    });
    this.geometry.instanceCount = 0;
  }

  /** One more copy in this frame. */
  put(...values: number[]): void {
    if (this.count >= this.most) return;
    let k = 0;
    for (const { at, size } of this.fields)
      for (let i = 0; i < size; i++) at[this.count * size + i] = values[k++]!;
    this.count++;
  }

  /** Hands this frame's copies over and starts again. */
  flush(): void {
    this.geometry.instanceCount = this.count;
    for (const { attribute } of this.fields) attribute.needsUpdate = true;
    this.count = 0;
  }
}

export interface Line {
  from: Vector3;
  to: Vector3;
  /** Its shape: hangs down by this much in the middle, or bends towards a point. */
  sag?: number;
  by?: Vector3;
  radius: number;
  coat: number;
  /** How much of it is paid out, 0 to 1, and how thick its end is. */
  out?: number;
  end?: number;
}

export class Extras {
  private strands = new Copies(tube(), 72, { aFrom: 3, aMid: 3, aTo: 3, aLook: 4 }); // prettier-ignore
  private sprites = new Copies(new PlaneGeometry(2, 2), 96, { aAt: 3, aSize: 2, aColor: 4 }); // prettier-ignore
  private blobs = new Copies(flat(), 32, { aAt: 3, aShape: 4 });
  private middle = new Vector3();

  constructor(view: View, light: Light) {
    const add = (copies: Copies, material: Mesh['material'], order: number) => {
      const mesh = new Mesh(copies.geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      return mesh;
    };
    view.scene.add(
      add(this.strands, light.strands(), 1),
      add(this.blobs, light.blobs(), 6),
      add(this.sprites, light.sprites(), 7),
    );
    view.casters.add(add(this.strands, light.caster('strands'), 0));
  }

  line({ from, to, sag = 0, by, radius, coat, out = 1, end = 0 }: Line): void {
    const { middle } = this;
    if (by) middle.copy(by);
    else
      middle
        .addVectors(from, to)
        .multiplyScalar(0.5)
        .setY(middle.y - sag);
    this.strands.put(from.x, from.y, from.z, middle.x, middle.y, middle.z, to.x, to.y, to.z, radius, coat, out, end); // prettier-ignore
  }

  /** Light when `cover` is 0; dust, smoke and the like as it grows. */
  halo(
    at: Vector3,
    wide: number,
    high: number,
    r: number,
    g: number,
    b: number,
    cover = 0,
  ): void {
    this.sprites.put(at.x, at.y, at.z, wide, high, r, g, b, cover);
  }

  /** Darkness on the ground around something of this half size. */
  dark(
    x: number,
    y: number,
    z: number,
    wide: number,
    deep: number,
    turn: number,
    strength: number,
  ): void {
    this.blobs.put(x, y + 0.004, z, wide, deep, turn, strength);
  }

  flush(): void {
    this.strands.flush();
    this.sprites.flush();
    this.blobs.flush();
  }
}

/** A tube of unit radius along z, 0 to 1. */
function tube(): BufferGeometry {
  return new CylinderGeometry(1, 1, 1, 7, 12, true)
    .rotateX(Math.PI / 2)
    .translate(0, 0, 0.5);
}

function flat(): BufferGeometry {
  // The blob's shader lays it down itself: y of the plane becomes depth.
  return new PlaneGeometry(2, 2).rotateX(-Math.PI / 2).rotateX(Math.PI / 2);
}
