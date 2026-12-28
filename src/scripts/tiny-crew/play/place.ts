/** A part of the harbour and its crew: what all sets have in common. Knows nothing of the page around it. */
import { Mesh, Vector2, Vector3 } from 'three';
import { layouts, type Name } from '../layouts';
import { survey, WIDE, type Site } from '../site';
import type { Assets } from './assets';
import { Crew, type Worker } from './crew';
import { Dust } from './dust';
import { Extras } from './extras';
import { harbour, sea } from './ground';
import type { Letter } from './letters';
import { Machines } from './machines';
import { Joints, LAMPS, Light, type Gauge } from './paint';
import { View, type Window } from './view';

/** Whom or what the pointer is on. `at` is where on the letter, in its row's own coordinates. */
export type Found =
  | { kind: 'worker'; worker: Worker }
  | { kind: 'crane' }
  | { kind: 'letter'; letter: Letter; at: Vector3 }
  | { kind: 'room' }
  | { kind: 'crate' }
  | { kind: 'door'; bay: number };
export interface Said {
  text: string;
  x: number;
  y: number;
}

const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
const p = new Vector2();

/** Where the edge of the reader's own bank starts to hide the water. */
function brink({ layout, lens }: Site): number | undefined {
  const { bank, water } = layout;
  if (!bank) return undefined;
  const { y, z } = lens.camera.position;
  return z + ((bank.z - z) * (y - water)) / (y - bank.y);
}

export abstract class Place {
  readonly site: Site;
  readonly view: View;
  readonly light: Light;
  readonly crew = new Crew();
  /** The visitor's pointer in the design's pixels, and how long ago it moved. */
  readonly pointer = { x: 0, y: 0, still: Infinity };
  /** Where the visitor is: their pointer, or their eyes. */
  readonly visitor = new Vector3();
  time = 0;
  /** A larger crew, the next time they start. */
  more = false;
  protected joints = new Joints(170);
  protected machines: Machines;
  protected extras: Extras;
  protected dust: Dust;
  /** The number of every coat of paint. */
  protected coat: Record<string, number>;
  private marked?: Gauge;

  constructor(
    canvas: HTMLCanvasElement,
    name: Name,
    protected assets: Assets,
    keep = false,
  ) {
    const { crew, base, bare } = assets;
    const site = survey(layouts[name]);
    this.site = site;
    const light = new Light(crew.palette);
    this.light = light;
    light.uniforms.uBase.value = base;
    light.uniforms.uBare.value = bare;
    light.uniforms.uJoints.value = this.joints.texture;
    this.coat = Object.fromEntries(crew.palette.map((name, k) => [name, k]));
    this.view = new View(canvas, site, light, site.layout.shade, keep);
    this.machines = new Machines(this.view, light, this.joints, crew);

    const set = new Mesh(harbour(site), light.set());
    set.renderOrder = 2;
    const water = new Mesh(sea(site), light.water());
    const { left, right } = site.lock ?? { left: -WIDE, right: WIDE };
    light.shore(water.material, left, right, site.quays.at(-1)!.front, brink(site)); // prettier-ignore
    water.renderOrder = 4;
    this.view.scene.add(set, water);
    this.extras = new Extras(this.view, light);
    this.dust = new Dust(this.crew.chance);
  }

  /** Everybody at work. */
  abstract get people(): Worker[];
  /** From the start. */
  abstract begin(): void;
  /** Straight to where everything rests, for readers who prefer no motion. */
  abstract skip(): void;
  /** What happens in this frame besides everybody's own movements. */
  protected abstract act(dt: number): void;
  /** What there is to draw besides machines and people. */
  protected abstract dress(): void;
  /** What else is at a place of the page. */
  protected abstract thing(x: number, y: number): Found | null;
  /** What it is, and where to say so in the scene. */
  protected abstract tell(found: Found, at: Vector3): string | null;

  frame(window: Window, ratio: number): void {
    this.view.frame(window, ratio);
  }

  tick(dt: number): void {
    const { crew, pointer, site, visitor } = this;
    const { lens } = site;
    this.time += dt;
    pointer.still += dt;
    if (pointer.still < 5) visitor.copy(lens.point(pointer.x, pointer.y, 7));
    else visitor.copy(lens.camera.position);
    crew.tick(dt);
    this.act(dt);
    for (const worker of this.people) {
      const { z } = worker.hand.eye;
      worker.tick(pointer.still < 60 ? lens.point(pointer.x, pointer.y, z + 0.7) : null); // prettier-ignore
    }
    this.dust.tick(dt);
  }

  // The visitor

  move(x: number, y: number): void {
    const { pointer, view } = this;
    const fresh = pointer.still > 3;
    pointer.x = x;
    pointer.y = y;
    pointer.still = 0;
    for (const worker of this.people) {
      view.page(worker.hand.eye, p);
      const far = Math.hypot(p.x - x, p.y - y);
      if (far < 120 || (fresh && far < 420)) worker.notice(far < 120 ? 1.6 : 1);
    }
  }

  /** Something of interest at a place of the page: everybody who isn't busy looks at it. */
  call(x: number, y: number): void {
    this.move(x, y);
    for (const worker of this.people) worker.notice(1.8, 0);
  }

  /** How far a place of the page is from something round in the scene: less than 1 is on it. */
  protected near(
    x: number,
    y: number,
    at: Vector3,
    radius: number,
    least = 14,
  ): number {
    this.view.page(at, p);
    return Math.hypot(p.x - x, p.y - y) / Math.max(radius * this.site.lens.scale(at.z), least); // prettier-ignore
  }

  /** What is at a place of the page. Robots come first: they are small. */
  find(x: number, y: number, touch = 0): Found | null {
    let best = 1;
    let found: Found | null = null;
    for (const worker of this.people) {
      const { root } = worker.hand;
      const size = root.getWorldScale(b).x;
      root.localToWorld(a.set(0, 0.26, 0.02));
      const far = this.near(x, y, a, 0.34 * size, 14 + touch);
      if (far < best) {
        best = far;
        found = { kind: 'worker', worker };
      }
    }
    return found ?? this.thing(x, y);
  }

  /** Marks what the pointer is on. */
  mark(found: Found | null): void {
    if (this.marked) this.marked.marked = 0;
    this.marked = found ? this.gauge(found) : undefined;
    if (this.marked) this.marked.marked = 1;
  }
  protected gauge(found: Found): Gauge | undefined {
    return found.kind === 'worker' ? found.worker.hand.gauge : undefined;
  }

  /** What somebody is doing, and where to say so on the page. */
  line(found: Found): Said | null {
    let text: string | null;
    if (found.kind === 'worker') {
      text = found.worker.line;
      found.worker.hand.root.localToWorld(a.set(0, 0.72, 0));
    } else text = this.tell(found, a);
    if (!text) return null;
    this.view.page(a, p);
    return { text, x: p.x, y: p.y };
  }

  /** Whoever and whatever can say something, for those who ask with the keyboard. */
  get speakers(): Found[] {
    return this.people.map((worker) => ({ kind: 'worker', worker }));
  }

  // The picture

  draw(): void {
    const { view, light, extras, coat, people } = this;
    const { uniforms } = light;
    view.world.updateMatrixWorld(true);
    this.joints.write();
    uniforms.uTime.value = this.time;
    this.dress();
    const { position: eye } = this.site.lens.camera;
    people.forEach(({ hand }, k) => {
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
      extras.halo(hand.eye, wide, wide, 0.75 * shine, 0.68 * shine, 0.55 * shine); // prettier-ignore
      if (k >= LAMPS) return;
      uniforms.uLampAt.value[k]!.set(hand.eye.x, hand.eye.y, hand.eye.z, 0.55 * size * hand.lamp.x); // prettier-ignore
      uniforms.uLampTo.value[k]!.set(hand.beam.x, hand.beam.y, hand.beam.z, 0.88); // prettier-ignore
    });
    for (let k = people.length; k < LAMPS; k++) uniforms.uLampAt.value[k]!.w = 0; // prettier-ignore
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

/** Gives a machine something to say about itself (see Gauge). */
export function own(node: { userData: Record<string, unknown> }): Gauge {
  const gauge: Gauge = { glow: 1, left: 0, right: 0, marked: 0 };
  node.userData['gauge'] = gauge;
  return gauge;
}
