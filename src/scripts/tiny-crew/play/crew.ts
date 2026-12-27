/**
 * The crew's time and its people. Whatever anybody does is a small script that runs one step per frame: it
 * waits, drives, reaches and looks, and it can be dropped at any moment for something more important.
 */
import { Vector3 } from 'three';
import type { Arm, Hand } from './hand';
import { Chance, clamp, wrap } from './math';

export type Job = Generator<void, void, void>;

export class Crew {
  /** Seconds of crew time in this frame, and altogether. */
  dt = 0;
  time = 0;
  /** How fast they work: the visitor's wish, and how much of a hurry they are in. */
  pace = 1;
  hurry = 1;
  readonly chance = new Chance(Math.ceil(Math.random() * 1e6));
  private jobs = new Set<Job>();

  run(job: Job): Job {
    this.jobs.add(job);
    return job;
  }

  drop(job?: Job): void {
    if (job && this.jobs.delete(job)) job.return();
  }

  runs(job?: Job): boolean {
    return !!job && this.jobs.has(job);
  }

  clear(): void {
    for (const job of this.jobs) this.drop(job);
  }

  tick(dt: number): void {
    this.dt = dt * this.pace * this.hurry;
    this.time += this.dt;
    for (const job of [...this.jobs])
      if (this.jobs.has(job) && job.next().done) this.jobs.delete(job);
  }

  *wait(seconds: number): Job {
    for (let t = 0; t < seconds; t += this.dt) yield;
  }

  /** Runs something from 0 to 1 over so many seconds. */
  *ramp(seconds: number, set: (t: number) => void): Job {
    for (let t = 0; t < seconds; t += this.dt) {
      set(t / seconds);
      yield;
    }
    set(1);
  }

  *until(test: () => boolean, most = Infinity): Job {
    for (let t = 0; t < most && !test(); t += this.dt) yield;
  }

  /** Side by side, until the last one is done. */
  *all(...jobs: Job[]): Job {
    let left = jobs;
    try {
      while ((left = left.filter((job) => !job.next().done)).length) yield;
    } finally {
      for (const job of left) job.return();
    }
  }
}

/** How much a job matters: a more important one may take somebody away from a less important one. */
export const IDLE = 0;
export const DUTY = 2;

export class Worker {
  /** What it is doing, in one short line. */
  line = '';
  /** What its job wants it to look at: a place, or something that moves. */
  readonly gaze = new Vector3();
  follow: ((out: Vector3) => void) | null = null;
  busy = IDLE;
  /** Everybody on the same quay: they keep clear of each other. */
  mates: readonly Worker[] = [];
  /** Where it is going along the quay, so that the others keep clear. */
  bound = 0;
  /** Looks at the visitor's pointer for so long, and does not do so again for a while. */
  glance = 0;
  private calm = 0;
  private job?: Job;
  private wander = new Vector3();
  private next = 0;

  constructor(
    readonly crew: Crew,
    readonly hand: Hand,
    /** Whoever could be in its way. */
  ) {}

  do(job: Job, busy: number, line = ''): void {
    this.crew.drop(this.job);
    this.busy = busy;
    if (line) this.line = line;
    this.job = this.crew.run(job);
  }

  get free(): boolean {
    return !this.crew.runs(this.job);
  }

  stop(): void {
    this.crew.drop(this.job);
    this.job = undefined;
    this.busy = IDLE;
    const { hand } = this;
    hand.drive = hand.steer = hand.pull = 0;
  }

  /** The visitor did something nearby. */
  notice(seconds: number, again = 3): void {
    if (this.calm > 0 || this.busy === DUTY) return;
    this.glance = seconds;
    this.calm = seconds + again;
  }

  tick(pointer: Vector3 | null): void {
    const { hand, crew } = this;
    const { dt } = crew;
    this.calm -= dt;
    this.glance -= dt;
    this.next -= dt;
    if (this.next < 0) {
      // Its lamp is never quite still.
      const { chance } = crew;
      this.next = chance.between(0.5, 1.9);
      this.wander.set(chance.between(-1, 1), chance.between(-1, 1), chance.between(-1, 1)).multiplyScalar(0.05); // prettier-ignore
      const arm = chance.pick(hand.arms);
      if (arm.idle && chance.next() < 0.6) arm.shift(chance.between(-0.01, 0.05), chance.between(-0.03, 0.09), chance.between(-0.05, 0.06)); // prettier-ignore
    }
    if (this.glance > 0 && pointer) {
      hand.look.copy(pointer);
      hand.alert = 2.6;
    } else {
      this.follow?.(this.gaze);
      hand.look.copy(this.gaze).add(this.wander);
      hand.alert = this.busy === DUTY ? 2.2 : 1.3;
    }
    hand.tick(dt);
  }

  // Scripts

  *turn(face: number): Job {
    const { hand } = this;
    for (;;) {
      const off = wrap(face - hand.heading);
      if (Math.abs(off) < 0.025 && Math.abs(hand.spin) < 0.15) break;
      hand.steer = clamp(off * 6.5, -3.2, 3.2);
      yield;
    }
    hand.steer = 0;
  }

  /** Drives somewhere like anything on tracks: turns first, then goes, and slows down in time. */
  *drive(x: number, z: number, face?: number, speed = 1.3): Job {
    const { hand } = this;
    this.bound = x;
    hand.grunt = this.busy === DUTY ? 3.2 : 1.7;
    for (;;) {
      const dx = x - hand.place.x;
      const dz = z - hand.place.z;
      const far = Math.hypot(dx, dz);
      if (far < 0.035) break;
      let want = Math.atan2(dx, dz);
      let way = 1;
      // A short way back is quicker in reverse.
      if (far < 0.7 && Math.abs(wrap(want - hand.heading)) > 1.75) {
        want = wrap(want + Math.PI);
        way = -1;
      }
      const off = wrap(want - hand.heading);
      if (far < 0.1 && Math.abs(off) > 0.5) break;
      const brake = Math.sqrt(2 * hand.grunt * far) * 0.86;
      hand.steer = clamp(off * 7, -3.4, 3.4);
      hand.drive = Math.abs(off) > 0.4 || this.blocked(Math.sign(dx)) ? 0 : way * Math.min(speed, brake) * Math.cos(off); // prettier-ignore
      yield;
    }
    hand.drive = 0;
    if (face !== undefined) yield* this.turn(face);
    hand.steer = 0;
  }

  /** Somebody stands right ahead. */
  private blocked(way: number): boolean {
    const { place } = this.hand;
    return this.mates.some(({ hand }) => {
      const gap = (hand.place.x - place.x) * way;
      return hand !== this.hand && gap > 0 && gap < 0.72 && Math.abs(hand.place.z - place.z) < 0.5; // prettier-ignore
    });
  }

  /** Looks at one place, or along with something. */
  watch(at: Vector3 | ((out: Vector3) => void)): void {
    if (typeof at === 'function') this.follow = at;
    else {
      this.follow = null;
      this.gaze.copy(at);
    }
  }

  /** Moves a cup to a place in the world. */
  *reach(arm: Arm, to: Vector3, pitch: number, lift = 0.05): Job {
    arm.move(this.hand.inside(to), pitch, lift);
    yield* this.crew.until(() => arm.there, 1.6);
  }

  fold(): void {
    for (const arm of this.hand.arms) arm.fold();
  }
}
