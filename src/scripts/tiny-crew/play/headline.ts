/** A set with a headline: buildings that can be knocked over, and the crew ashore that stands them up again. */
import { Quaternion, Vector3, type Object3D } from 'three';
import type { Name } from '../layouts';
import { MAST, type Quay } from '../site';
import type { Assets } from './assets';
import type { Worker } from './crew';
import { Letters } from './letters';
import type { Built } from './machines';
import { Place, type Found } from './place';
import { plank, type Block } from './plank';
import { BRIDGE, LANE, Yard } from './yard';

/** Everybody ashore at most. */
export const ASHORE = 5;
/** Where they start, along their row from its first to its last place: few of them, or more. */
const PLACES = {
  one: [[[0.21, 1]], [[0.06, 0.36, 0.52, 0.76, 1]]],
  terraces: [[[0.8], [0.3, 1]], [[0.3, 0.84], [0.1, 0.52, 1]]],
} satisfies Record<string, [few: number[][], more: number[][]]>; // prettier-ignore
const [a, b, c, d] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()]; // prettier-ignore
const back = new Quaternion();

export abstract class Headline extends Place {
  readonly letters: Letters;
  /** One for every quay that the crew can get to. */
  readonly yards: Yard[];
  /** Whoever works ashore, at work or not. */
  protected ashore: Worker[] = [];
  /** Things that belong to the set and are drawn together with the crew's small bridge. */
  protected parts: Built[];

  constructor(
    canvas: HTMLCanvasElement,
    name: Name,
    assets: Assets,
    keep: boolean,
    parts: string[] = [],
  ) {
    super(canvas, name, assets, keep);
    const { site, view, light, crew } = this;
    this.letters = new Letters(site, view, light, this.joints, assets.own);
    const gap = site.quays.find((quay) => quay.open && quay.gap);
    this.parts = this.machines.assemble([...parts, bridge(gap, assets.crew.palette)]); // prettier-ignore
    this.yards = this.letters.rows.flatMap(({ node, letters, world }, k) => {
      const quay = site.quays[k]!;
      if (!quay.open) return [];
      const yard = new Yard(crew, site, quay, node, letters, quay === site.quays.at(-1)); // prettier-ignore
      const land = (at: Vector3, strength: number, width: number) => this.land(at, strength, width, quay); // prettier-ignore
      yard.onLand = land;
      world.onThud = (body, at, speed) => {
        const letter = letters.find((letter) => letter.body === body);
        if (letter && speed > 0.7) land(node.localToWorld(d.copy(at)), Math.min(speed * 0.45, 1.3), letter.width * 0.8 * quay.grow); // prettier-ignore
      };
      if (quay === gap) node.add(this.parts.at(-1)!.named['bridge']!);
      return [yard];
    });
  }

  /** Everybody ashore. */
  get staff(): Worker[] {
    return this.yards.flatMap(({ active }) => active);
  }

  /** The headline as it was, and everybody in their places. Returns how many they are. */
  protected gather(): number {
    const { site, yards, ashore } = this;
    const places = PLACES[yards.length > 1 ? 'terraces' : 'one'][this.more ? 1 : 0]!; // prettier-ignore
    this.letters.reset();
    this.dust.clear();
    let from = 0;
    yards.forEach((yard, k) => {
      const [first, end] = yard.ends;
      const last = k === yards.length - 1 ? site.stop.x + 0.74 : end;
      const xs = places[k]!.map((t) => first + t * (last - first));
      yard.begin(xs, ashore.slice(from, (from += xs.length)));
    });
    return from;
  }

  override tick(dt: number): void {
    super.tick(dt);
    this.letters.tick(dt); // Things fall as fast as they fall, whatever the pace
  }

  protected act(): void {
    for (const yard of this.yards) {
      yard.tick();
      for (const { hand } of yard.active)
        hand.place.y = yard.level(hand.place.x);
    }
  }

  /** Something heavy landed on a quay: dust, and whoever stands near feels it. */
  protected land(
    at: Vector3,
    strength: number,
    width: number,
    { y }: Quay,
  ): void {
    a.set(at.x - width / 2, y, at.z);
    b.set(at.x + width / 2, y, at.z);
    this.dust.burst(a, b, strength);
    for (const { hand } of this.staff) {
      const far = hand.root.getWorldPosition(c).distanceTo(at);
      if (far < 4) hand.jolt(strength * (1 - far / 4) * 1.4);
    }
  }

  protected thing(x: number, y: number): Found | null {
    const { lens, quays } = this.site;
    const eye = lens.camera.position;
    const ray = lens.point(x, y, 0).sub(eye).normalize();
    let near = Infinity;
    let found: Found | null = null;
    for (const letter of this.letters.list) {
      const { body, placed } = letter;
      const { origin, grow } = quays[placed.line]!;
      back.copy(body.turn).invert();
      const start = b.subVectors(eye, origin).divideScalar(grow);
      const o = c.subVectors(start, body.at).applyQuaternion(back);
      const v = d.copy(ray).applyQuaternion(back);
      let from = 0;
      let to = Infinity;
      for (const k of ['x', 'y', 'z'] as const) {
        const t0 = (letter.low[k] - o[k]) / (v[k] || 1e-9);
        const t1 = (letter.high[k] - o[k]) / (v[k] || 1e-9);
        from = Math.max(from, Math.min(t0, t1));
        to = Math.min(to, Math.max(t0, t1));
      }
      if (from < to && from * grow < near) {
        near = from * grow;
        found = { kind: 'letter', letter, at: start.clone().addScaledVector(ray, from) }; // prettier-ignore
      }
    }
    return found;
  }

  /** The finished room: its own light, and the floodlight that follows it as a stage light does an actor. */
  protected shine(room: Object3D, glow: number): void {
    const { uniforms } = this.light;
    room.localToWorld(a.set(0, 0.12, 0.03));
    uniforms.uGlow.value.set(a.x, a.y, a.z, 1.1 * glow);
    uniforms.uRoom.value.copy(room.matrixWorld).invert();
    uniforms.uFloodAt.value.copy(a).add(MAST);
    uniforms.uFloodTo.value.subVectors(a, uniforms.uFloodAt.value).normalize();
    this.extras.halo(a, 1.15, 0.85, 0.2 * glow, 0.105 * glow, 0.035 * glow);
  }

  protected dress(): void {
    for (const yard of this.yards) yard.draw(this.extras, this.coat['chrome']!);
  }
}

/** The crew's own way over the slot in a quay: a steel plate on two beams. */
function bridge(quay: Quay | undefined, palette: string[]) {
  const blocks: Block[] = [];
  if (quay?.gap) {
    const [from, to] = quay.gap;
    const [x0, x1] = [from - 0.13, to + 0.13];
    const [z0, z1] = [LANE - 0.27, LANE + 0.27];
    blocks.push([x0, 0.002, z0, x1, BRIDGE, z1, 'deck']);
    for (const z of [z0, z1 - 0.022]) blocks.push([x0, 0.002, z, x1, 0.056, z + 0.022, 'graphite']); // prettier-ignore
    for (const z of [z0 + 0.06, z1 - 0.12]) blocks.push([from - 0.02, -0.07, z, to + 0.02, 0.002, z + 0.06, 'graphite', 0.35]); // prettier-ignore
    for (const x of [x0, x1 - 0.05]) blocks.push([x, 0.003, z0 - 0.003, x + 0.05, 0.059, z1 + 0.003, 'paint']); // prettier-ignore
  }
  return plank('bridge', palette, blocks);
}
