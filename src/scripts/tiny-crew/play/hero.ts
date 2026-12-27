/** The hero: the headline, the lock and the crew, alive. Knows nothing of the page around it. */
import { Mesh, Object3D, Quaternion, Vector2, Vector3 } from 'three';
import { layouts, type Name } from '../layouts';
import { DECK, survey, type Site } from '../site';
import type { Assets } from './assets';
import { Crane } from './crane';
import { Crew, Worker } from './crew';
import { Dust } from './dust';
import { Extras } from './extras';
import { harbour, sea } from './ground';
import { Letters, type Letter } from './letters';
import { Machines, type Built } from './machines';
import { clamp, smooth } from './math';
import { Joints, LAMPS, Light, type Gauge } from './paint';
import { plank, type Block } from './plank';
import { Show } from './show';
import { View, type Window } from './view';
import { LANE, Yard } from './yard';

/** Whom or what the pointer is on. `at` is where on it, in the scene. */
export type Found =
  | { kind: 'worker'; worker: Worker }
  | { kind: 'crane' }
  | { kind: 'letter'; letter: Letter; at: Vector3 }
  | { kind: 'room' };

/** Everybody on the quay at most, and the inspector on the barge. */
const QUAY = 5;
const BRIDGE = 0.03;
const [a, b, c, d] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()]; // prettier-ignore
const p = new Vector2();
const back = new Quaternion();

export class Hero {
  readonly site: Site;
  readonly view: View;
  readonly light: Light;
  readonly crew = new Crew();
  readonly show: Show;
  readonly yard: Yard;
  readonly letters: Letters;
  readonly crane: Crane;
  readonly inspector: Worker;
  /** The visitor's pointer in the design's pixels, and how long ago it moved. */
  readonly pointer = { x: 0, y: 0, still: Infinity };
  time = 0;
  /** How many are on the quay the next time they start. */
  count = 2;
  private quay: Worker[];
  private people: (count: number) => void;
  private barge: Object3D;
  private room: Object3D;
  private leaves: [Object3D, Object3D];
  private joints = new Joints(150);
  private extras: Extras;
  private dust: Dust;
  private coat: Record<string, number>;
  private marked?: Gauge;

  constructor(
    canvas: HTMLCanvasElement,
    name: Name,
    assets: Assets,
    phone = false,
    keep = false,
  ) {
    const site = survey(layouts[name]);
    this.site = site;
    const { layout } = site;
    const S = layout.scale;
    this.light = new Light(assets.crew.palette);
    const { light } = this;
    light.uniforms.uBase.value = assets.base;
    light.uniforms.uBare.value = assets.bare;
    light.uniforms.uJoints.value = this.joints.texture;
    this.coat = Object.fromEntries(assets.crew.palette.map((name, k) => [name, k])); // prettier-ignore
    this.view = new View(canvas, site, light, { map: phone ? [1024, 1024] : [2048, 1024], middle: [0.4, -0.4, 1.8], half: [8.2, 4.2] }, keep); // prettier-ignore
    const { view, crew } = this;

    const machines = new Machines(view, light, this.joints, assets.crew);
    const names = ['crane', 'spreader', 'hook', 'room', 'barge', 'leaf', 'leaf']; // prettier-ignore
    const [crane, spreader, hook, room, barge, leafA, leafB] = machines.assemble(names, true) as [Built, Built, Built, Built, Built, Built, Built]; // prettier-ignore
    const [plot] = machines.assemble(['plot', bridge(site, assets.crew.palette)]) as [Built]; // prettier-ignore
    const own = ({ named }: Built, name: string) => {
      const node = named[name]!;
      const gauge: Gauge = { glow: 1, left: 0, right: 0, marked: 0 };
      node.userData['gauge'] = gauge;
      return node;
    };

    this.barge = own(barge, 'barge');
    this.barge.scale.setScalar(S);
    this.room = own(room, 'room');
    this.leaves = [own(leafA, 'leaf'), own(leafB, 'leaf')];
    const [from, meet, to] = site.gate;
    this.leaves.forEach((leaf, k) => {
      leaf.scale.set((k ? to - meet : meet - from) / 1.96, 1.05, 1.3);
      leaf.position.set(k ? meet : from, layout.wall, layout.gate.z);
    });
    const stop = own(plot, 'plot');
    stop.scale.setScalar(0.5 * site.em);
    stop.position.copy(site.stop);

    this.crane = new Crane(
      crane.named,
      spreader.named['spreader']!,
      hook.named['hook']!,
      [...crane.nodes, ...spreader.nodes, ...hook.nodes],
      layout.crane.size * S,
      S,
    );
    const { root, load } = this.crane;
    root.scale.setScalar(layout.crane.size);
    root.position.set(layout.crane.x, DECK, layout.crane.z);
    root.rotation.y = Math.PI / 2; // Its ladders to the sides
    this.barge.add(root);
    view.world.add(this.barge, this.room, ...this.leaves, stop, load, hook.named['hook']!); // prettier-ignore

    const { hands, show } = machines.hands([0.86, ...Array.from({ length: QUAY }, () => layout.hands)], 1); // prettier-ignore
    this.people = show;
    const [first, ...others] = hands.map((hand, k) => new Worker(crew, hand, () => (k ? this.yard.active : []))); // prettier-ignore
    this.inspector = first!;
    this.quay = others;
    this.barge.add(this.inspector.hand.root);
    this.inspector.hand.place.y = DECK;
    view.world.add(...this.quay.map(({ hand }) => hand.root));

    this.letters = new Letters(site, view, light, this.joints, assets.letters);
    const set = new Mesh(harbour(site), light.set());
    set.renderOrder = 2;
    const water = new Mesh(sea(site), light.water());
    light.shore(
      water.material,
      site.left,
      site.right,
      site.quays.at(-1)!.front,
    );
    water.renderOrder = 4;
    view.scene.add(set, water);
    this.extras = new Extras(view, light);

    this.dust = new Dust(crew.chance);
    this.show = new Show(crew, site, {
      crane: this.crane,
      barge: this.barge,
      bed: barge.named['bed']!,
      room: this.room,
      plot: stop,
      leaves: this.leaves,
      inspector: this.inspector,
    });
    this.yard = new Yard(crew, site, this.letters, this.quay);
    this.show.helper = () => this.yard.helper();
    this.show.onLand = (at, strength) => {
      if (at.y > -0.1) this.land(at, strength, 0.4);
    };
    this.yard.onLand = (at, strength, width) => this.land(at, strength, width);
    this.letters.world.onThud = (body, at, speed) => {
      const letter = this.letters.list.find((letter) => letter.body === body);
      if (letter && speed > 0.7) this.land(at, Math.min(speed * 0.45, 1.3), letter.width * 0.8); // prettier-ignore
    };
    this.begin();
  }

  /** From the start. */
  begin(): void {
    const { site, yard, count } = this;
    const [first, last] = [site.letters[0]!.at.x, site.stop.x + 0.74];
    const between = count > 2 ? [0.06, 0.36, 0.52, 0.76] : [0.21];
    this.letters.reset();
    this.dust.clear();
    yard.begin([...between.map((k) => first + k * (last - first)), last]);
    this.people(1 + yard.active.length);
    this.show.begin();
    this.tick(0);
  }

  /** Straight to where they wait for the visitor, or to the end: for readers who prefer no motion. */
  skip(to: 'waiting' | 'done'): void {
    const { show } = this;
    if (to === 'done') show.approve();
    for (let k = 0; k < 3000 && show.phase !== to; k++) this.tick(1 / 30);
    for (let k = 0; k < 24; k++) this.tick(1 / 30);
  }

  frame(window: Window, ratio: number): void {
    this.view.frame(window, ratio);
  }

  // Time

  tick(dt: number): void {
    const { crew, show, yard, letters, pointer, site, inspector } = this;
    this.time += dt;
    pointer.still += dt;
    const { lens } = site;
    if (pointer.still < 5)
      show.visitor.copy(lens.point(pointer.x, pointer.y, 7)); // prettier-ignore
    else show.visitor.copy(lens.camera.position);
    yard.complete = show.phase === 'done';
    crew.tick(dt);
    show.tick();
    yard.tick();
    const near = (z: number) => pointer.still < 60 ? lens.point(pointer.x, pointer.y, z + 0.7) : null; // prettier-ignore
    inspector.tick(near(inspector.hand.eye.z));
    for (const worker of yard.active) {
      worker.hand.place.y = this.level(worker.hand.place.x);
      worker.tick(near(worker.hand.eye.z));
    }
    letters.tick(dt); // Things fall as fast as they fall, whatever the pace
    this.dust.tick(dt);
  }

  /** The quay, and the bridge over its slot. */
  private level(x: number): number {
    const slot = this.site.quays.at(-1)!.slot;
    if (!slot) return 0;
    const [from, to] = slot.near;
    return BRIDGE * smooth(from - 0.42, from - 0.12, x) * (1 - smooth(to + 0.12, to + 0.42, x)); // prettier-ignore
  }

  /** Something heavy landed: dust, and whoever stands near feels it. */
  private land(at: Vector3, strength: number, width: number): void {
    a.set(at.x - width / 2, 0, at.z);
    b.set(at.x + width / 2, 0, at.z);
    this.dust.burst(a, b, strength);
    for (const { hand } of this.yard.active) {
      const far = hand.place.distanceTo(at);
      if (far < 4) hand.jolt(strength * (1 - far / 4) * 1.4);
    }
  }

  // The visitor

  move(x: number, y: number): void {
    const { pointer, yard, view } = this;
    const fresh = pointer.still > 3;
    pointer.x = x;
    pointer.y = y;
    pointer.still = 0;
    for (const worker of yard.active) {
      view.page(worker.hand.eye, p);
      const far = Math.hypot(p.x - x, p.y - y);
      if (far < 120 || (fresh && far < 420)) worker.notice(far < 120 ? 1.6 : 1);
    }
  }

  /** What is at a place of the page. Machines come first: they are small. */
  find(x: number, y: number, touch = 0): Found | null {
    const { view, crane, yard, inspector } = this;
    const { lens } = this.site;
    const near = (at: Vector3, radius: number) => {
      view.page(at, p);
      return Math.hypot(p.x - x, p.y - y) / Math.max(radius * lens.scale(at.z), 14 + touch); // prettier-ignore
    };
    let best = 1;
    let found: Found | null = null;
    for (const worker of [inspector, ...yard.active]) {
      const { hand } = worker;
      const size = hand.root.getWorldScale(b).x;
      hand.root.localToWorld(a.set(0, 0.26, 0.02));
      const far = near(a, 0.34 * size);
      if (far < best) {
        best = far;
        found = { kind: 'worker', worker };
      }
    }
    if (found) return found;
    this.room.localToWorld(a.set(0, 0.13, 0));
    if (near(a, 0.17 * this.room.scale.x) < 1) return { kind: 'room' };
    // The crane: its tower, and its boom.
    const size = crane.scale;
    crane.root.localToWorld(a.set(0, 0.05, 0));
    crane.root.localToWorld(b.set(0, 0.85, 0));
    if (this.along(x, y, a, b, 0.26 * size) || this.along(x, y, b, crane.tip, 0.1 * size)) return { kind: 'crane' }; // prettier-ignore
    return this.letterAt(x, y);
  }

  /** Is this place of the page on a thick line between two points? */
  private along(
    x: number,
    y: number,
    from: Vector3,
    to: Vector3,
    radius: number,
  ): boolean {
    const { view, site } = this;
    view.page(from, p);
    const [x0, y0] = [p.x, p.y];
    view.page(to, p);
    const [dx, dy] = [p.x - x0, p.y - y0];
    const t = clamp(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy));
    const wide = radius * site.lens.scale(from.z + (to.z - from.z) * t);
    return Math.hypot(x0 + dx * t - x, y0 + dy * t - y) < wide;
  }

  private letterAt(x: number, y: number): Found | null {
    const { lens } = this.site;
    const eye = lens.camera.position;
    const ray = lens.point(x, y, 0).sub(eye).normalize();
    let near = Infinity;
    let found: Found | null = null;
    for (const letter of this.letters.list) {
      const { body } = letter;
      back.copy(body.turn).invert();
      const o = c.subVectors(eye, body.at).applyQuaternion(back);
      const v = d.copy(ray).applyQuaternion(back);
      let from = 0;
      let to = Infinity;
      for (const k of ['x', 'y', 'z'] as const) {
        const t0 = (letter.low[k] - o[k]) / (v[k] || 1e-9);
        const t1 = (letter.high[k] - o[k]) / (v[k] || 1e-9);
        from = Math.max(from, Math.min(t0, t1));
        to = Math.min(to, Math.max(t0, t1));
      }
      if (from < to && from < near) {
        near = from;
        found = { kind: 'letter', letter, at: eye.clone().addScaledVector(ray, from) }; // prettier-ignore
      }
    }
    return found;
  }

  /** Marks what the pointer is on. */
  mark(found: Found | null): void {
    if (this.marked) this.marked.marked = 0;
    this.marked = undefined;
    if (found?.kind === 'worker') this.marked = found.worker.hand.gauge;
    if (found?.kind === 'crane') this.marked = this.crane.gauge;
    if (this.marked) this.marked.marked = 1;
  }

  /** What somebody is doing, and where to say so on the page. */
  line(found: Found): { text: string; x: number; y: number } | null {
    const { view, crane, show } = this;
    let text: string;
    if (found.kind === 'worker') {
      text = found.worker.line;
      const { root } = found.worker.hand;
      root.localToWorld(a.set(0, 0.72, 0));
    } else if (found.kind === 'crane') {
      text = show.line;
      crane.root.localToWorld(a.set(0, 1.12, 0));
    } else if (found.kind === 'room') {
      text = show.phase === 'done' ? 'The full stop, in place.' : 'This room becomes the full stop.'; // prettier-ignore
      this.room.localToWorld(a.set(0, 0.3, 0));
    } else return null;
    view.page(a, p);
    return { text, x: p.x, y: p.y };
  }

  // The picture

  draw(): void {
    const { view, light, extras, coat, crane, room, yard } = this;
    const { uniforms } = light;
    view.world.updateMatrixWorld(true);
    this.joints.write();
    uniforms.uTime.value = this.time;
    room.localToWorld(a.set(0, 0.12, 0.03));
    uniforms.uGlow.value.set(a.x, a.y, a.z, 1.1 * this.show.glow);
    uniforms.uRoom.value.copy(room.matrixWorld).invert();
    // The floodlight follows the room, as a stage light follows an actor.
    uniforms.uFloodAt.value.copy(a).add(b.set(2.7, 3.7, 3.3));
    uniforms.uFloodTo.value.subVectors(a, uniforms.uFloodAt.value).normalize();
    const { glow } = this.show;
    extras.halo(a, 1.15, 0.85, 0.2 * glow, 0.105 * glow, 0.035 * glow);
    crane.draw(extras, coat);
    yard.draw(extras, coat['chrome']!);

    const { position: eye } = this.site.lens.camera;
    [this.inspector, ...yard.active].forEach(({ hand }, k) => {
      const { root } = hand;
      const size = root.getWorldScale(c).x;
      for (const side of ['L', 'R'] as const) {
        hand.hose(side, a, b, c);
        extras.line({ from: a, to: c, by: b, radius: 0.0062 * size, coat: coat['tyre']! }); // prettier-ignore
      }
      const m = root.matrixWorld.elements;
      extras.dark(m[12]!, m[13]!, m[14]!, 0.27 * size, 0.33 * size, Math.atan2(m[8]!, m[10]!), 0.72); // prettier-ignore
      // Its lamp. When it looks at the reader, it shines at them.
      const facing = Math.max(0, b.subVectors(eye, hand.eye).normalize().dot(hand.beam)) ** 5; // prettier-ignore
      const shine = hand.lamp.x * facing;
      const wide = (0.09 + 0.14 * facing) * size;
      extras.halo(
        hand.eye,
        wide,
        wide,
        0.75 * shine,
        0.68 * shine,
        0.55 * shine,
      );
      if (k >= LAMPS) return;
      uniforms.uLampAt.value[k]!.set(hand.eye.x, hand.eye.y, hand.eye.z, 0.55 * size * hand.lamp.x); // prettier-ignore
      uniforms.uLampTo.value[k]!.set(hand.beam.x, hand.beam.y, hand.beam.z, 0.88); // prettier-ignore
    });
    for (let k = 1 + yard.active.length; k < LAMPS; k++) uniforms.uLampAt.value[k]!.w = 0; // prettier-ignore
    // The gate's lamps glow into the haze.
    for (const leaf of this.leaves) {
      const { glow } = leaf.userData['gauge'] as Gauge;
      leaf.localToWorld(a.set(0.98, -0.02, 0.12));
      extras.halo(a, 1.75, 0.2, 0.2 * glow, 0.085 * glow, 0.012 * glow);
    }
    this.dust.draw(extras);
    extras.flush();
    view.render();
  }

  dispose(): void {
    this.crew.clear();
    this.view.dispose();
    this.joints.texture.dispose();
  }
}

/** The crew's own way over the slot in the quay: a steel plate on two beams. */
function bridge(site: Site, palette: string[]) {
  const slot = site.quays.at(-1)!.slot;
  const blocks: Block[] = [];
  if (slot) {
    const [x0, x1] = [slot.near[0] - 0.13, slot.near[1] + 0.13];
    const [z0, z1] = [LANE - 0.27, LANE + 0.27];
    blocks.push([x0, 0.002, z0, x1, BRIDGE, z1, 'deck']);
    for (const z of [z0, z1 - 0.022]) blocks.push([x0, 0.002, z, x1, 0.056, z + 0.022, 'graphite']); // prettier-ignore
    for (const z of [z0 + 0.06, z1 - 0.12]) blocks.push([slot.near[0] - 0.02, -0.07, z, slot.near[1] + 0.02, 0.002, z + 0.06, 'graphite', 0.35]); // prettier-ignore
    for (const x of [x0, x1 - 0.05]) blocks.push([x, 0.003, z0 - 0.003, x + 0.05, 0.059, z1 + 0.003, 'paint']); // prettier-ignore
  }
  return plank('bridge', palette, blocks);
}
