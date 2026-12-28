/**
 * The approval, from the room coming down on the barge to the full stop lighting up. The crane, the
 * inspector, the lock and whoever helps at the headline each have a script of their own. What they wait for
 * from each other, and from the visitor, is written down here.
 */
import { Quaternion, Vector3, type Object3D } from 'three';
import type { Site } from '../site';
import type { Crane } from './crane';
import { DUTY, type Crew, type Job, type Worker } from './crew';
import { mix, smooth, Spring, toward } from './math';
import type { Gauge } from './paint';

export type Phase = 'checking' | 'waiting' | 'moving' | 'done';

export interface Cast {
  crane: Crane;
  barge: Object3D;
  /** Where the room stands on the barge. */
  bed: Object3D;
  room: Object3D;
  plot: Object3D;
  leaves: [Object3D, Object3D];
  inspector: Worker;
  /** Where the visitor is: their pointer, or their eyes. */
  visitor: Vector3;
}

const UP = new Vector3(0, 1, 0);
const DEG = Math.PI / 180;
/** The spreader rides this far over the room's floor, in the room's own units. */
const GRIP = 0.28;
/** How high the room hangs when the page opens, and how high the spreader waits. */
const START = 0.34;
const LIFT = 0.92;
/** The room is turned a little on the barge, so that two of its sides show. */
const YAW = 17 * DEG;
const ease = (t: number) => smooth(0, 1, t);
const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
const q = new Quaternion();

export class Show {
  phase: Phase = 'checking';
  approved = false;
  onPhase: (phase: Phase) => void = () => undefined;
  /** What the crane is doing, in one short line. */
  line = '';
  /** Whoever is free to help at the end of the headline, when the time comes. */
  helper: () => Worker | undefined = () => undefined;
  onLand: (at: Vector3, strength: number) => void = () => undefined;
  /** How bright the room is. */
  glow = 0.8;
  private landed = false;
  private placed = false;
  private homeward = false;
  /** The gate, the barge's way to the quay, the crane's way to the plot: 0 to 1. */
  private open = 0;
  private trip = 0;
  private way = 0;
  /** How high the spreader is over its grip. */
  private over = START;
  private holder: 'bed' | 'crane' | 'plot' = 'crane';
  private slip = new Vector3();
  private size: number;
  private amber = 0.7;
  private dip = new Spring();
  private roll = new Spring();
  private nod = new Spring();
  private jobs: Job[] = [];
  private flicker = 0;

  constructor(
    private crew: Crew,
    private site: Site,
    private cast: Cast,
  ) {
    this.size = site.layout.lock!.scale;
  }

  /** The size of the room as the headline's full stop. */
  get stopSize(): number {
    return 0.5 * this.site.em;
  }

  /** From the start, with the room still on its hook. */
  begin(): void {
    const { crew, cast } = this;
    for (const job of this.jobs) crew.drop(job);
    this.phase = 'checking';
    this.approved = this.landed = this.placed = this.homeward = false;
    this.open = this.trip = this.way = 0;
    this.over = START;
    this.size = this.site.layout.lock!.scale;
    this.glow = 0.8;
    this.amber = 0.7;
    crew.hurry = 1;
    for (const spring of [this.dip, this.roll, this.nod]) spring.set(0);
    const { crane, inspector } = cast;
    crane.slack = crane.guided = 0;
    this.holder = 'crane';
    this.float(0);
    this.aim();
    crane.settle();
    this.slip.set(0, 0, 0);
    this.carry(1);
    inspector.stop();
    inspector.fold();
    inspector.hand.put(0.94, 0, -90 * DEG);
    this.jobs = [crew.run(this.craneJob()), crew.run(this.lockJob())];
    inspector.do(this.inspectJob(), DUTY);
    this.enter('checking');
  }

  /** The visitor says so. Too early? Then they finish quickly. */
  approve(): void {
    if (this.approved) return;
    this.approved = true;
    if (this.phase === 'checking') this.crew.hurry = 1.9;
  }

  private enter(phase: Phase): void {
    this.phase = phase;
    this.onPhase(phase);
  }

  tick(): void {
    const { dt, time } = this.crew;
    this.float(dt);
    const { leaves, crane, plot } = this.cast;
    // The line on the gate: lit while something waits there, brighter once it waits for the visitor.
    const wanted = this.approved ? (this.homeward && this.open === 0 ? 0.25 : 0) : this.phase === 'waiting' ? 1.12 + 0.12 * Math.sin(time * 2.2) : 0.62; // prettier-ignore
    this.amber = toward(this.amber, wanted, dt * 2.6);
    const { gate } = this.site.lock!;
    const slide = this.open * (gate[1] - gate[0] - 0.04);
    leaves[0].position.x = gate[0] - slide;
    leaves[1].position.x = gate[1] + slide;
    for (const leaf of leaves) {
      gaugeOf(leaf).glow = this.amber;
      // It sinks a little before it slides, so that the banks hide all of it.
      leaf.position.y =
        this.site.layout.lock!.wall - 0.3 * smooth(0, 0.3, this.open);
    }
    gaugeOf(plot).glow = this.placed ? 0 : 0.5 + 0.7 * smooth(0.5, 1, this.way);
    this.aim();
    crane.tick(dt);
    this.carry(dt);
  }

  // Machines

  private float(dt: number): void {
    const { barge } = this.cast;
    const { berth } = this.site.lock!;
    const { barge: way } = this.site.layout.lock!;
    const { time } = this.crew;
    // Straight through the gate first, then along the quay.
    const across = smooth(0.28, 1, this.trip);
    const ahead = smooth(0, 0.72, this.trip);
    this.dip.step(0, 0.62, 0.28, dt);
    this.roll.step(0, 0.55, 0.22, dt);
    this.nod.step(0, 0.7, 0.25, dt);
    const [x, z] = way.quay;
    barge.position.set(
      mix(berth.x, x, across),
      berth.y + this.dip.x + 0.006 * Math.sin(time * 0.8),
      mix(berth.z, z, ahead),
    );
    barge.rotation.set(
      this.nod.x + 0.003 * Math.sin(time * 0.61),
      mix(way.turn * DEG, 0, smooth(0.1, 0.9, this.trip)),
      this.roll.x + 0.0035 * Math.sin(time * 0.53 + 1),
      'YXZ',
    );
    barge.updateMatrixWorld(true);
  }

  /** Something heavy came down on the barge, or left it. */
  private weigh(amount: number): void {
    this.dip.v -= amount * 0.16;
    this.roll.v -= amount * 0.06;
    this.nod.v += amount * 0.03;
  }

  private aim(): void {
    const { crane, bed, barge } = this.cast;
    const { layout, stop } = this.site;
    const grip = GRIP * this.size;
    bed.getWorldPosition(a);
    a.y += GRIP * layout.lock!.scale;
    b.copy(stop).setY(0.02 + grip);
    crane.goal.lerpVectors(a, b, this.way);
    crane.goal.y += this.over;
    crane.facing = mix(barge.rotation.y + YAW, 0, smooth(0.1, 0.8, this.way));
    crane.rise = mix(0.8, 0.62, this.way);
  }

  /** Where the room is, which depends on who has it. */
  private carry(dt: number): void {
    const { room, crane, bed, barge } = this.cast;
    const { stop } = this.site;
    if (this.holder === 'crane') {
      crane.load.updateMatrixWorld();
      crane.load.localToWorld(a.set(0, -GRIP * this.size, 0));
      q.copy(crane.load.quaternion);
      this.size = toward(this.size, this.way > 0 ? this.stopSize : this.site.layout.lock!.scale, dt * 0.12); // prettier-ignore
    } else if (this.holder === 'bed') {
      bed.getWorldPosition(a);
      q.setFromAxisAngle(UP, YAW).premultiply(barge.quaternion);
    } else {
      a.copy(stop).setY(0.02);
      q.identity();
      this.size = toward(this.size, this.stopSize, dt * 0.2);
    }
    this.slip.multiplyScalar(Math.exp(-dt * 11));
    room.position.copy(a).add(this.slip);
    room.quaternion.slerp(q, 1 - Math.exp(-dt * (this.holder === 'crane' ? 60 : 12))); // prettier-ignore
    room.scale.setScalar(this.size);
    this.flicker = Math.max(0, this.flicker - dt);
    const { chance } = this.crew;
    const wanted = this.holder === 'plot' && this.placed ? 1.35 : this.holder === 'crane' && this.approved ? 0.34 : 0.8; // prettier-ignore
    this.glow = this.flicker > 0 ? (chance.next() < 0.35 ? 0.1 : 1.1) : toward(this.glow, wanted, dt * 1.6); // prettier-ignore
    gaugeOf(room).glow = this.glow;
    room.updateMatrixWorld(true);
  }

  private hold(who: 'bed' | 'crane' | 'plot'): void {
    const { room } = this.cast;
    c.copy(room.position);
    this.holder = who;
    this.slip.set(0, 0, 0);
    this.carry(0);
    this.slip.subVectors(c, room.position);
    room.position.copy(c);
  }

  // Scripts

  private raise(seconds: number, to: number): Job {
    const from = this.over;
    return this.crew.ramp(seconds, (t) => {
      this.over = mix(from, to, ease(t));
    });
  }

  private *craneJob(): Job {
    const { crew } = this;
    const { crane } = this.cast;
    this.line = 'Setting the room down on the barge.';
    yield* crew.wait(0.8);
    yield* this.raise(2, 0);
    yield* crew.until(() => crane.off < 0.05, 0.8);
    this.hold('bed');
    this.weigh(1);
    crane.slack = 1;
    this.onLand(this.cast.room.position, 0.35);
    yield* crew.wait(0.45);
    crane.slack = 0;
    this.landed = true;
    yield* this.raise(1.6, LIFT);
    this.line = 'Keeping still while the room is checked.';
    while (!this.approved) {
      if (this.phase === 'waiting')
        this.line = 'Ready to lift, once you approve.';
      yield* this.trim(() => this.approved);
    }
    yield* crew.until(() => this.phase === 'waiting' || this.phase === 'moving'); // prettier-ignore

    this.line = 'Taking hold of the room.';
    yield* crew.wait(0.35);
    yield* this.raise(1.25, 0);
    yield* crew.until(() => crane.off < 0.06, 0.6);
    yield* crew.wait(0.2);
    this.hold('crane');
    this.weigh(-0.7);
    yield* this.raise(0.8, 0.26);
    yield* crew.until(() => this.trip > 0.8);
    this.line = 'Lifting the full stop into place.';
    yield* this.raise(0.95, 0.95);
    this.weigh(-0.3);
    yield* crew.ramp(2, (t) => {
      this.way = ease(t);
      this.over = mix(0.95, 0.62, ease(t));
    });
    yield* crew.until(() => crane.calm, 0.5);
    this.line = 'Setting it down, gently.';
    yield* crew.all(
      this.raise(1.6, 0),
      crew.ramp(0.7, (t) => {
        crane.guided = t;
      }),
    );
    yield* crew.until(() => crane.off < 0.03, 0.5);
    this.hold('plot');
    crane.slack = 1;
    this.onLand(this.site.stop, 0.5);
    yield* crew.wait(0.3);
    this.flicker = 0.32;
    this.placed = true;
    crane.slack = crane.guided = 0;
    this.enter('done');
    crew.hurry = 1;
    yield* this.raise(1.2, 0.7);
    this.line = 'Heading back for the next one.';
    const from = this.over;
    yield* crew.ramp(2.8, (t) => {
      this.way = 1 - ease(t);
      this.over = mix(from, LIFT, ease(t));
    });
    this.homeward = true;
    this.line = 'Ready for the next job.';
    for (;;) yield* this.trim(() => false);
  }

  /** While it waits, an operator keeps an eye on the ropes. */
  private *trim(stop: () => boolean): Job {
    const { crew } = this;
    const { chance } = crew;
    yield* crew.until(stop, chance.between(1.6, 4.2));
    if (stop()) return;
    const to = LIFT + chance.between(-0.16, 0.1);
    yield* this.raise(chance.between(0.9, 1.6), to);
  }

  private *lockJob(): Job {
    const { crew } = this;
    yield* crew.until(() => this.approved && this.phase !== 'checking');
    this.enter('moving');
    const helper = this.helper();
    helper?.do(this.guide(helper), DUTY);
    yield* crew.wait(0.3);
    yield* crew.all(
      crew.ramp(2.3, (t) => {
        this.open = ease(t);
      }),
      this.sail(0.7, 4.7, 0, 1),
    );
    yield* crew.until(() => this.homeward);
    yield* this.sail(0.2, 7, 1, 0);
    yield* crew.ramp(2.6, (t) => {
      this.open = 1 - ease(t);
    });
  }

  private *sail(after: number, seconds: number, from: number, to: number): Job {
    yield* this.crew.wait(after);
    yield* this.crew.ramp(seconds, (t) => {
      this.trip = mix(from, to, t);
    });
    this.roll.v += 0.02;
  }

  private *inspectJob(): Job {
    const { crew } = this;
    const { chance } = crew;
    const { inspector, room, bed } = this.cast;
    const { hand } = inspector;
    const on = (x: number, y: number, z: number) => room.localToWorld(new Vector3(x, y, z)); // prettier-ignore
    const watch = (x: number, y: number, z: number) => {
      inspector.follow = (out) => room.localToWorld(out.set(x, y, z));
    };
    const visitor = () => {
      inspector.follow = (out) => out.copy(this.cast.visitor);
    };
    inspector.line = 'Watching the room come down.';
    watch(0.1, 0.02, 0.1);
    yield* crew.until(() => this.landed);

    inspector.line = 'Checking the room.';
    yield* crew.all(inspector.drive(0.81, 0, -90 * DEG, 0.4), this.sweep([[0.16, 0.24, 0.15], [0.16, 0.24, -0.15], [0.16, 0.03, 0.02]], 0.55)); // prettier-ignore
    watch(0.16, 0.2, 0.1);
    yield* inspector.reach(hand.right, on(0.168, 0.19, 0.09), Math.PI / 2);
    yield* crew.wait(0.3);
    watch(0.16, 0.2, -0.1);
    yield* inspector.reach(hand.left, on(0.168, 0.19, -0.07), Math.PI / 2);
    yield* crew.wait(0.35);
    inspector.fold();
    yield* crew.wait(0.5);

    inspector.line = 'Checking it again, to be sure.';
    watch(0.17, 0.02, 0.12);
    yield* crew.wait(0.5);
    yield* inspector.reach(hand.right, on(0.2, 0.05, 0.1), 2.2);
    yield* crew.wait(0.45);
    inspector.fold();
    yield* this.sweep([[0.16, 0.03, 0.12], [0.16, 0.24, 0.1]], 0.4); // prettier-ignore
    visitor();
    yield* inspector.turn(-24 * DEG);
    hand.jolt(0.5);
    this.enter('waiting');
    crew.hurry = 1;

    inspector.line = 'Waiting for you to approve it.';
    while (!this.approved) {
      visitor();
      yield* crew.until(() => this.approved, chance.between(3.2, 6));
      if (this.approved) break;
      const what = chance.next();
      if (what < 0.4) {
        // One more look at the room, and back.
        watch(0.16, chance.between(0.03, 0.22), chance.between(-0.1, 0.12));
        yield* crew.until(() => this.approved, chance.between(0.9, 1.5));
      } else if (what < 0.7) {
        yield* inspector.turn(chance.between(-44, -6) * DEG);
      } else {
        // Flexes a wrist.
        const arm = chance.pick(hand.arms);
        arm.move(a.set(arm.side * 0.15, 0.4, 0.2), 1.2);
        yield* crew.until(() => this.approved, 0.7);
        arm.fold();
      }
    }

    inspector.line = 'Approved. Off to the quay.';
    hand.jolt(0.9);
    visitor();
    yield* crew.wait(0.7);
    watch(0, 0.12, 0);
    yield* inspector.turn(-120 * DEG);
    yield* crew.until(() => this.trip > 0.95);
    inspector.line = 'Watching it go up.';
    yield* inspector.turn(-165 * DEG);
    yield* crew.until(() => this.placed);
    inspector.line = 'Approved, and in its place.';
    hand.jolt(0.9);
    yield* crew.wait(2.2);

    // Until the next one comes: the empty bed, the way ahead, the visitor.
    for (;;) {
      inspector.line = 'Ready for the next room.';
      yield* inspector.turn(chance.between(-100, -70) * DEG);
      inspector.follow = (out) => bed.localToWorld(out.set(chance.between(-0.1, 0.1) * 0.2, 0, 0)); // prettier-ignore
      yield* crew.wait(chance.between(1.4, 2.6));
      visitor();
      yield* inspector.turn(chance.between(-40, -10) * DEG);
      yield* crew.wait(chance.between(3, 6));
    }
  }

  /** Runs the inspector's lamp along some points of the room. */
  private *sweep(points: [number, number, number][], each: number): Job {
    const { inspector, room } = this.cast;
    for (const point of points) {
      inspector.follow = (out) => room.localToWorld(out.set(...point));
      yield* this.crew.wait(each);
    }
  }

  /** What somebody on the quay does while the room comes down on the last free place of the line. */
  *guide(worker: Worker): Job {
    const { crew, site } = this;
    const { stop, em } = site;
    const { room } = this.cast;
    const { hand } = worker;
    const half = 0.158 * this.stopSize;
    const x = stop.x + half + 0.46;
    worker.line = 'Clearing the spot for the full stop.';
    worker.follow = (out) => out.copy(stop).setY(0.05);
    if (hand.place.z > stop.z + 0.2 || Math.abs(hand.place.x - x) > 0.3)
      yield* worker.drive(x, 0.46, undefined, 2);
    yield* worker.drive(x, stop.z + 0.06 * em * 0.3, -90 * DEG);
    worker.follow = (out) => out.copy(room.position);
    yield* crew.until(() => this.way > 0.86 || this.placed);
    worker.line = 'Guiding it down.';
    const touch = (y: number, z: number) => hand.inside(room.localToWorld(a.set(0.166, y, z)), b); // prettier-ignore
    while (!this.placed) {
      hand.left.track(touch(0.12, -0.075), Math.PI / 2);
      hand.right.track(touch(0.12, 0.085), Math.PI / 2);
      for (const arm of hand.arms) arm.goal.y = Math.min(arm.goal.y, 0.6);
      yield;
    }
    yield* crew.wait(0.5);
    worker.fold();
    hand.jolt(0.8);
    worker.line = 'It sits. Job done.';
    yield* crew.wait(1.6);
  }
}

function gaugeOf(node: Object3D): Gauge {
  return node.userData['gauge'] as Gauge;
}
