/** The last set: a headline on a still canal, finished, with its full stop in place and its crew at home. */
import { Vector3, type Object3D } from 'three';
import type { Name } from '../layouts';
import type { Assets } from './assets';
import { Worker } from './crew';
import { ASHORE, Headline } from './headline';
import { own, type Found } from './place';

/** The room is as bright as it gets once it stands in its place. */
const GLOW = 1.35;
const a = new Vector3();

export class Hello extends Headline {
  private room: Object3D;
  private count: (count: number) => void;

  constructor(
    canvas: HTMLCanvasElement,
    name: Name,
    assets: Assets,
    keep = false,
  ) {
    super(canvas, name, assets, keep, ['plot']);
    const { site, view, crew, machines } = this;
    const { hands: size } = site.layout;
    const plot = this.parts[0]!.named['plot']!;
    own(plot).glow = 0;
    const [built] = machines.assemble(['room'], true);
    this.room = built!.named['room']!;
    own(this.room).glow = GLOW;
    for (const node of [plot, this.room]) {
      node.scale.setScalar(0.5 * site.em);
      node.position.copy(site.stop);
    }
    this.room.position.y += 0.02;
    view.world.add(plot, this.room);
    const { hands, show } = machines.hands(Array.from({ length: ASHORE }, () => size), ASHORE); // prettier-ignore
    this.ashore = hands.map((hand) => new Worker(crew, hand));
    this.count = show;
    this.begin();
  }

  get people(): Worker[] {
    return this.staff;
  }

  begin(): void {
    this.count(this.gather());
    this.yards.at(-1)!.complete = true;
    this.tick(0);
  }

  skip(): void {
    for (let k = 0; k < 90; k++) this.tick(1 / 30);
  }

  protected override thing(x: number, y: number): Found | null {
    const { room } = this;
    room.localToWorld(a.set(0, 0.13, 0));
    if (this.near(x, y, a, 0.17 * room.scale.x) < 1) return { kind: 'room' };
    return super.thing(x, y);
  }

  protected tell({ kind }: Found, at: Vector3): string | null {
    if (kind !== 'room') return null;
    this.room.localToWorld(at.set(0, 0.3, 0));
    return 'The full stop, in place.';
  }

  override get speakers(): Found[] {
    return [...super.speakers, { kind: 'room' }];
  }

  protected override dress(): void {
    this.shine(this.room, GLOW);
    super.dress();
  }
}
