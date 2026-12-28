/** Puts machines together from their models: a tree of joints to move, and one mesh that follows them. */
import { InstancedBufferGeometry, Mesh, Object3D } from 'three';
import { Hand } from './hand';
import type { Joint, Pack } from './pack';
import { merge, type Joints, type Light } from './paint';
import type { View } from './view';

export interface Built {
  named: Record<string, Object3D>;
  nodes: Object3D[];
}

export class Machines {
  constructor(
    private view: View,
    private light: Light,
    private joints: Joints,
    private pack: Pack,
  ) {}

  /** Different machines in one mesh, by name or made here. With `mirror` they also show in the water. */
  assemble(parts: (string | Joint)[], mirror = false): Built[] {
    const all = parts.map((part) =>
      typeof part === 'string'
        ? { model: this.pack.model(part), named: this.pack.build(part) }
        : { model: [part], named: { [part.name]: new Object3D() } },
    );
    const built = all.map(({ model, named }) => ({
      named,
      nodes: model.map((joint) => named[joint.name]!),
    }));
    const first = this.joints.follow(built.flatMap(({ nodes }) => nodes));
    const geometry = merge(all.flatMap(({ model }) => model));
    this.show(new Mesh(geometry, this.light.crew(first)), 1);
    this.view.casters.add(plain(new Mesh(geometry, this.light.caster('crew', first)))); // prettier-ignore
    if (mirror) this.show(new Mesh(geometry, this.light.crew(first, 0, true)), 3); // prettier-ignore
    return built;
  }

  /** The deckhands: one model, drawn as often as there are robots. The first `aboard` are over water. */
  hands(
    scales: number[],
    aboard: number,
  ): { hands: Hand[]; show(count: number): void } {
    const model = this.pack.model('hand');
    const order = model.map(({ name }) => name);
    const hands = scales.map((scale) => new Hand(this.pack.build('hand'), order, scale)); // prettier-ignore
    const first = this.joints.follow(hands.flatMap(({ nodes }) => nodes));
    const shape = merge(model);
    const copies = () => {
      const geometry = new InstancedBufferGeometry();
      geometry.setIndex(shape.index);
      for (const [name, attribute] of Object.entries(shape.attributes))
        geometry.setAttribute(name, attribute);
      return geometry;
    };
    const geometry = copies();
    const below = copies();
    below.instanceCount = aboard;
    this.show(new Mesh(geometry, this.light.crew(first, model.length)), 1);
    this.view.casters.add(plain(new Mesh(geometry, this.light.caster('crew', first, model.length)))); // prettier-ignore
    this.show(new Mesh(below, this.light.crew(first, model.length, true)), 3);
    return {
      hands,
      show: (count) => {
        geometry.instanceCount = count;
        below.instanceCount = Math.min(aboard, count);
      },
    };
  }

  private show(mesh: Mesh, order: number): void {
    mesh.renderOrder = order;
    this.view.scene.add(plain(mesh));
  }
}

/** Its joints are moved by the graphics card, so three.js cannot know where it is. */
function plain(mesh: Mesh): Mesh {
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
