/** The hero: the headline, the lock before it, and the crane that brings its full stop. */
import { Vector2, Vector3, type Object3D } from 'three';
import type { Name } from '../layouts';
import { DECK } from '../site';
import type { Assets } from './assets';
import { Crane } from './crane';
import { Worker } from './crew';
import { ASHORE, Headline } from './headline';
import type { Built } from './machines';
import { clamp } from './math';
import type { Gauge } from './paint';
import { own, type Found } from './place';
import { Show } from './show';

const [a, b] = [new Vector3(), new Vector3()];
const p = new Vector2();

export class Hero extends Headline {
  readonly show: Show;
  readonly crane: Crane;
  readonly inspector: Worker;
  private count: (count: number) => void;
  private room: Object3D;
  private leaves: [Object3D, Object3D];

  constructor(
    canvas: HTMLCanvasElement,
    name: Name,
    assets: Assets,
    keep = false,
  ) {
    super(canvas, name, assets, keep, ['plot']);
    const { site, view, crew, machines } = this;
    const { hands: size } = site.layout;
    const lock = site.layout.lock!;
    const S = lock.scale;
    const names = ['crane', 'spreader', 'hook', 'room', 'barge', 'leaf', 'leaf']; // prettier-ignore
    const [crane, spreader, hook, room, barge, leafA, leafB] = machines.assemble(names, true) as [Built, Built, Built, Built, Built, Built, Built]; // prettier-ignore
    const node = ({ named }: Built, name: string) => {
      own(named[name]!);
      return named[name]!;
    };
    const boat = node(barge, 'barge');
    boat.scale.setScalar(S);
    this.room = node(room, 'room');
    this.leaves = [node(leafA, 'leaf'), node(leafB, 'leaf')];
    const [from, meet, to] = site.lock!.gate;
    this.leaves.forEach((leaf, k) => {
      leaf.scale.set((k ? to - meet : meet - from) / 1.96, 1.05, 1.3);
      leaf.position.set(k ? meet : from, lock.wall, lock.gate.z);
    });
    const plot = node(this.parts[0]!, 'plot');
    plot.scale.setScalar(0.5 * site.em);
    plot.position.copy(site.stop);

    this.crane = new Crane(
      crane.named,
      spreader.named['spreader']!,
      hook.named['hook']!,
      [...crane.nodes, ...spreader.nodes, ...hook.nodes],
      lock.crane.size * S,
      S,
    );
    const { root, load } = this.crane;
    root.scale.setScalar(lock.crane.size);
    root.position.set(lock.crane.x, DECK, lock.crane.z);
    root.rotation.y = Math.PI / 2; // Its ladders to the sides
    boat.add(root);
    view.world.add(boat, this.room, ...this.leaves, plot, load, hook.named['hook']!); // prettier-ignore

    // The inspector is on the barge, everybody else ashore.
    const { hands, show } = machines.hands([0.86, ...Array.from({ length: ASHORE }, () => size)], 1); // prettier-ignore
    this.count = show;
    const [first, ...others] = hands.map((hand) => new Worker(crew, hand));
    this.inspector = first!;
    this.ashore = others;
    boat.add(this.inspector.hand.root);
    this.inspector.hand.place.y = DECK;

    this.show = new Show(crew, site, {
      crane: this.crane,
      barge: boat,
      bed: barge.named['bed']!,
      room: this.room,
      plot,
      leaves: this.leaves,
      inspector: this.inspector,
      visitor: this.visitor,
    });
    const front = this.yards.at(-1)!;
    this.show.helper = () => front.helper();
    this.show.onLand = (at, strength) => {
      if (at.y > -0.1) this.land(at, strength, 0.4, site.quays.at(-1)!);
    };
    this.begin();
  }

  get people(): Worker[] {
    return [this.inspector, ...this.staff];
  }

  begin(): void {
    this.count(1 + this.gather());
    this.show.begin();
    this.tick(0);
  }

  /** Straight to where they wait for the visitor, or to the end. */
  skip(to: 'waiting' | 'done' = 'waiting'): void {
    const { show } = this;
    if (to === 'done') show.approve();
    for (let k = 0; k < 3000 && show.phase !== to; k++) this.tick(1 / 30);
    for (let k = 0; k < 24; k++) this.tick(1 / 30);
  }

  protected override act(): void {
    this.yards.at(-1)!.complete = this.show.phase === 'done';
    this.show.tick();
    super.act();
  }

  protected override thing(x: number, y: number): Found | null {
    const { crane, room } = this;
    room.localToWorld(a.set(0, 0.13, 0));
    if (this.near(x, y, a, 0.17 * room.scale.x) < 1) return { kind: 'room' };
    // The crane: its tower, and its boom.
    const size = crane.scale;
    crane.root.localToWorld(a.set(0, 0.05, 0));
    crane.root.localToWorld(b.set(0, 0.85, 0));
    if (this.along(x, y, a, b, 0.26 * size) || this.along(x, y, b, crane.tip, 0.1 * size)) return { kind: 'crane' }; // prettier-ignore
    return super.thing(x, y);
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

  protected override gauge(found: Found): Gauge | undefined {
    return found.kind === 'crane' ? this.crane.gauge : super.gauge(found);
  }

  protected tell({ kind }: Found, at: Vector3): string | null {
    const { crane, show, room } = this;
    if (kind === 'crane') {
      crane.root.localToWorld(at.set(0, 1.12, 0));
      return show.line;
    }
    if (kind !== 'room') return null;
    room.localToWorld(at.set(0, 0.3, 0));
    return show.phase === 'done' ? 'The full stop, in place.' : 'This room becomes the full stop.'; // prettier-ignore
  }

  override get speakers(): Found[] {
    const [inspector, ...others] = super.speakers;
    return [inspector!, { kind: 'crane' }, ...others];
  }

  protected override dress(): void {
    const { extras } = this;
    this.shine(this.room, this.show.glow);
    this.crane.draw(extras, this.coat);
    super.dress();
    // The gate's lamps glow into the haze.
    for (const leaf of this.leaves) {
      const { glow } = leaf.userData['gauge'] as Gauge;
      leaf.localToWorld(a.set(0.98, -0.02, 0.12));
      extras.halo(a, 1.75, 0.2, 0.2 * glow, 0.085 * glow, 0.012 * glow);
    }
  }
}
