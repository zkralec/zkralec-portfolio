/**
 * The crew on one of the headline's quays. Places here are in the coordinates of its row (see site.ts), so
 * every quay is worked the same way. They keep the same order along the headline, so that nobody ever has to pass anybody.
 * There is always some small job; when a letter is down, the two nearest drop theirs and stand it up again.
 */
import { Vector3, type Object3D } from 'three';
import type { Quay, Site } from '../site';
import { DUTY, IDLE, type Crew, type Job, type Worker } from './crew';
import type { Extras } from './extras';
import type { Arm } from './hand';
import type { Letter } from './letters';
import { clamp, mix, smooth } from './math';

/** How far from the letters they drive: over the small bridge where a letter hangs through the quay. */
export const LANE = 0.58;
export const BRIDGE = 0.03;
/** Room that each of them needs. */
const ROOM = 0.8;
const BACK = Math.PI;
const ease = (t: number) => smooth(0, 1, t);
const [a, b, m] = [new Vector3(), new Vector3(), new Vector3()];
const add = (p: Vector3, x: number, y: number, z: number) =>
  p.clone().add(a.set(x, y, z));

/** Places at a letter's foot with a window in reach, as parts of its width. */
const PANES: Record<string, number[]> = {
  S: [0.3, 0.62],
  a: [0.24, 0.76],
  w: [0.26, 0.7],
  h: [0.2, 0.8],
  e: [0.35, 0.62],
  n: [0.2, 0.8],
  t: [0.42],
  o: [0.3, 0.7],
  r: [0.24],
  k: [0.2],
};

interface Rope {
  worker: Worker;
  arm: Arm;
  letter: Letter;
  hold: 0 | 1;
  out: number;
}

export class Yard {
  /** Everybody there is, from left to right, and how many of them are at work. */
  active: Worker[] = [];
  onLand: (at: Vector3, strength: number, width: number) => void = () => undefined; // prettier-ignore
  /** The full stop stands: one more thing to look after. */
  complete = false;
  private ropes: Rope[] = [];
  private jobs: Job[] = [];

  /** The leftmost and rightmost place to be. */
  readonly ends: [number, number];

  constructor(
    private crew: Crew,
    private site: Site,
    private quay: Quay,
    readonly row: Object3D,
    private letters: Letter[],
    /** The headline ends here, with its full stop. */
    private last: boolean,
  ) {
    const { layout, lens, stop } = site;
    const edge = lens.camera.position.x + (layout.width - layout.axis[0]) / layout.unit; // prettier-ignore
    this.ends = [
      letters[0]!.placed.at.x,
      layout.terraces ? edge - 0.42 : stop.x + 1.3,
    ];
  }

  /** Starts the shift with these people, one for every place. */
  begin(places: number[], staff: Worker[]): void {
    const { crew, site, row } = this;
    for (const job of this.jobs) crew.drop(job);
    this.jobs = [];
    this.ropes = [];
    this.complete = false;
    this.active = staff;
    staff.forEach((worker, k) => {
      const x = places[k]!;
      worker.stop();
      worker.mates = staff;
      worker.bound = x;
      worker.fold();
      row.add(worker.hand.root);
      // The last one waits by the free place at the end of the line.
      const last = this.last && k === places.length - 1;
      worker.hand.put(x, last ? site.stop.z + 0.1 : LANE - 0.06, last ? -BACK / 2 : BACK); // prettier-ignore
      worker.watch(this.at(x - (last ? 0.7 : 0), last ? 0.05 : 0.6, 0));
    });
  }

  /** A place of this row, in the scene. */
  private at(x: number, y: number, z: number, out = new Vector3()): Vector3 {
    return this.row.localToWorld(out.set(x, y, z));
  }

  /** How high the ground is: they drive over the slot on a small bridge. */
  level(x: number): number {
    const { gap } = this.quay;
    if (!gap) return 0;
    const [from, to] = gap;
    return BRIDGE * smooth(from - 0.42, from - 0.12, x) * (1 - smooth(to + 0.12, to + 0.42, x)); // prettier-ignore
  }

  /** Whoever stands at the end of the headline, unless there is something more important. */
  helper(): Worker | undefined {
    const last = this.active.at(-1);
    return last && last.busy < DUTY ? last : undefined;
  }

  tick(): void {
    const { crew } = this;
    this.jobs = this.jobs.filter((job) => crew.runs(job));
    // The dark ones first, and of those the nearest: they walk no farther than they have to.
    const broken = this.letters.filter((letter) => !letter.minded && !letter.grabbed && (letter.standing ? letter.wanted < 1 : letter.tilt >= 0.12 || letter.down)); // prettier-ignore
    if (broken.length > 1) {
      const { active } = this;
      const cost = ({ home, wanted }: Letter) => 3 * wanted + Math.min(...active.map(({ hand, busy }) => busy < DUTY ? Math.abs(hand.place.x - home.x) : 99)); // prettier-ignore
      broken.sort((p, q) => cost(p) - cost(q));
    }
    for (const letter of broken) {
      const team = this.team(letter);
      if (!team.length) continue;
      const job = crew.run(this.fix(letter, team));
      this.jobs.push(job);
      for (const worker of team) worker.do(this.lend(job), DUTY);
    }
    for (const worker of this.active)
      if (worker.free) worker.do(this.idle(worker), IDLE);
  }

  private *lend(job: Job): Job {
    while (this.crew.runs(job)) yield;
  }

  // Repairs

  /** The one on either side of a letter, or the two nearest if they are all on one side. */
  private team(letter: Letter): Worker[] {
    const { active } = this;
    const x = letter.home.x;
    const right = active.findIndex(({ hand }) => hand.place.x > x);
    const first = right < 0 ? active.length - 2 : Math.max(0, right - 1);
    return active.slice(Math.max(0, first), first + 2).filter(({ busy }) => busy < DUTY); // prettier-ignore
  }

  /** Where two of them stand to pull at it: never on the bridge. */
  private posts(letter: Letter): [number, number] {
    const { placed, width } = letter;
    const middle = placed.at.x + width / 2;
    const half = Math.max(0.37, width * 0.3);
    const { gap } = this.quay;
    if (gap && middle > gap[0] - 0.3 && middle < gap[1] + 0.3)
      return [gap[0] - 0.33, gap[1] + 0.33];
    return [middle - half, middle + half];
  }

  private *fix(letter: Letter, team: Worker[]): Job {
    const { crew, row, quay } = this;
    const { body, placed } = letter;
    const name = `“${placed.char}”`;
    const say = (line: string) => team.forEach((worker) => (worker.line = line)); // prettier-ignore
    const posts = this.posts(letter);
    const pair = team.length > 1;
    const spot = (k: number) => pair ? posts[k]! : posts.reduce((x, y) => Math.abs(x - team[0]!.hand.place.x) < Math.abs(y - team[0]!.hand.place.x) ? x : y); // prettier-ignore
    letter.minded = true;
    let mine: Rope[] = [];
    const letGo = () => {
      this.ropes = this.ropes.filter((rope) => !mine.includes(rope));
      mine = [];
      for (const { hand } of team) hand.pull = 0;
    };
    try {
      for (;;) {
        for (const worker of team) {
          worker.watch((out) => {
            row.localToWorld(out.copy(body.at).setY(Math.max(body.at.y, 0.3)));
          });
          worker.fold();
        }
        say(`On the way to the ${name}.`);
        yield* crew.wait(0.22);
        yield* crew.all(...team.map((worker, k) => worker.drive(spot(k), LANE + 0.06, BACK, 3.4))); // prettier-ignore
        if (letter.grabbed) say(`Waiting for you to let go of the ${name}.`);
        yield* crew.until(() => !letter.grabbed && (body.asleep || letter.standing)); // prettier-ignore
        if (letter.standing) break; // It only rocked.
        if (letter.tilt < 0.03 && letter.astray < 0.05) {
          yield;
          continue;
        }

        say(`Taking hold of the ${name}.`);
        for (const { hand } of team)
          for (const arm of hand.arms) arm.move(a.set(arm.side * 0.095, 0.6, 0.2), 0.95, 0.03); // prettier-ignore
        yield* crew.wait(0.5);
        const hold = (k: number, { side }: Arm) => (pair ? k : side > 0 ? 0 : 1) as 0 | 1; // prettier-ignore
        mine = team.flatMap((worker, k) => worker.hand.arms.map((arm) => ({ worker, arm, letter, hold: hold(k, arm), out: 0 }))); // prettier-ignore
        this.ropes.push(...mine);
        if (letter.grabbed || !body.asleep) {
          letGo();
          continue;
        }
        yield* crew.ramp(0.36, (t) => mine.forEach((rope) => (rope.out = 1 - (1 - t) ** 2))); // prettier-ignore
        yield* crew.wait(0.18);
        const lost = () => !body.held || letter.grabbed;
        if (!letter.grabbed && body.asleep) letter.take();
        say(`Pulling the ${name} upright.`);
        const long = clamp(letter.from.angle / 1.5, 0.5, 1) * (pair ? 1 : 1.35);
        let up = 0;
        for (const [to, seconds, rest] of [
          [0.31, 1.05, 0.34],
          [0.62, 0.95, 0.3],
          [0.87, 0.85, 0.04],
        ] as const) {
          if (lost()) break;
          const start = up;
          for (let t = 0; t < 1 && !lost(); t += crew.dt / (seconds * long)) {
            up = mix(start, to, ease(t));
            letter.lift(up);
            const strain = Math.sin(Math.min(t * 1.25, 1) * Math.PI);
            for (const { hand } of team) {
              hand.pull = strain;
              for (const arm of hand.arms) arm.track(a.set(arm.side * 0.095, 0.6 - 0.1 * strain, 0.2 - 0.11 * strain), 0.95); // prettier-ignore
            }
            yield;
          }
          // They take a new grip; it sinks back a little.
          const top = up;
          for (let t = 0; t < 1 && !lost(); t += crew.dt / rest) {
            up = top - 0.014 * ease(t);
            letter.lift(up);
            yield;
          }
        }
        if (lost()) {
          // Somebody knocked it out of their hands. A look at the visitor, and once more.
          letGo();
          for (const worker of team) {
            worker.hand.jolt(1.5);
            worker.glance = 0.8;
            worker.fold();
          }
          say(`Lost the ${name}. Once more.`);
          yield* crew.wait(0.7);
          continue;
        }
        // The last part it falls by itself.
        const start = up;
        for (let t = 0; t < 1; t += crew.dt / 0.4) {
          letter.lift(mix(start, 1, t * t));
          yield;
        }
        letter.lift(1);
        this.onLand(this.at(letter.home.x, 0, 0, a), 0.75, letter.width * quay.grow); // prettier-ignore
        letGo();
        for (const { hand } of team) hand.jolt(0.8);
        for (let t = 0; t < 1 && !lost(); t += crew.dt / 0.75) {
          letter.lift(
            1,
            0.024 * Math.exp(-3.6 * t) * Math.abs(Math.sin(t * 9.5)),
          );
          yield;
        }
        if (lost()) continue;
        letter.seat();

        say(`Lights back on in the ${name}.`);
        for (const worker of team) worker.fold();
        letter.wanted = 1;
        let t = 0;
        for (const worker of team) worker.watch((out) => this.at(letter.home.x, mix(0.3, letter.tall, ease(t)), 0, out)); // prettier-ignore
        for (; t < 1; t += crew.dt / 1.7) yield;
        yield* crew.wait(0.3);
        break;
      }
      if (letter.standing) letter.wanted = 1;
    } finally {
      letGo();
      letter.minded = false;
      if (body.held) {
        body.held = false;
        body.wake();
      }
    }
  }

  // Small jobs

  /** The stretch that is somebody's own for now. */
  private range(worker: Worker): [number, number] {
    const { active, ends } = this;
    const k = active.indexOf(worker);
    const edge = (other: Worker | undefined, way: 1 | -1, end: number) =>
      other ? (way > 0 ? Math.max(other.bound, other.hand.place.x) + ROOM : Math.min(other.bound, other.hand.place.x) - ROOM) : end; // prettier-ignore
    return [edge(active[k - 1], 1, ends[0]), edge(active[k + 1], -1, ends[1])];
  }

  private *idle(worker: Worker): Job {
    const { crew, site } = this;
    const { chance } = crew;
    const { hand } = worker;
    for (;;) {
      const [low, high] = this.range(worker);
      const near = ({ x }: { x: number }) => x > low && x < high;
      const panes = this.letters
        .filter((letter) => letter.standing && letter.power > 0.9)
        .flatMap((letter) => (PANES[letter.placed.char] ?? []).map((k) => ({ letter, x: letter.placed.at.x + k * letter.width }))) // prettier-ignore
        .filter(near)
        .sort((p, q) => Math.abs(p.x - hand.place.x) - Math.abs(q.x - hand.place.x)); // prettier-ignore
      const pane = panes[Math.floor(chance.next() ** 1.6 * Math.min(panes.length, 6))]; // prettier-ignore
      const what = chance.next();
      const end = this.last && near({ x: site.stop.x + 0.75 }) && worker === this.active.at(-1); // prettier-ignore
      if (end && what < 0.35) yield* this.tendStop(worker);
      else if (pane && what < 0.68) yield* this.polish(worker, pane);
      else if (pane && what < 0.86) yield* this.tighten(worker, pane);
      else yield* this.survey(worker);
      yield* crew.wait(chance.between(0.3, 1.1));
    }
  }

  private *polish(
    worker: Worker,
    { letter, x }: { letter: Letter; x: number },
  ): Job {
    const { crew } = this;
    const { chance } = crew;
    const { hand } = worker;
    worker.line = `Off to clean a window of the “${letter.placed.char}”.`;
    worker.watch(this.at(x, 0.5, 0));
    yield* worker.drive(x, LANE - 0.06, BACK);
    worker.line = `Cleaning a window of the “${letter.placed.char}”.`;
    const arm = chance.pick(hand.arms);
    const pane = new Vector3(x - arm.side * 0.1, chance.between(0.5, 0.66), 0.012); // prettier-ignore
    const there = this.at(pane.x, pane.y, pane.z);
    worker.watch(there);
    yield* worker.reach(arm, there, BACK / 2, 0.08);
    const wide = chance.between(0.05, 0.085);
    const rounds = chance.between(2, 3.4);
    let t = 0;
    while (t < rounds && letter.standing) {
      t += crew.dt * 1.15;
      const angle = t * Math.PI * 2;
      this.at(pane.x + Math.sin(angle) * wide, pane.y + (Math.cos(angle) - 1) * wide * 0.8, pane.z, a); // prettier-ignore
      arm.track(hand.inside(a, b), BACK / 2);
      yield;
    }
    // Leans back and has a look at it.
    arm.fold();
    yield* crew.wait(0.7);
    if (chance.next() < 0.4) {
      worker.watch(this.at(x, 1.4, 0));
      yield* crew.wait(0.9);
    }
  }

  private *tighten(
    worker: Worker,
    { letter, x }: { letter: Letter; x: number },
  ): Job {
    const { crew } = this;
    const { hand } = worker;
    worker.line = `Off to the foot of the “${letter.placed.char}”.`;
    worker.watch(this.at(x, 0.05, 0));
    yield* worker.drive(x, LANE, BACK);
    worker.line = `Tightening a bolt under the “${letter.placed.char}”.`;
    const arm = crew.chance.pick(hand.arms);
    const bolt = this.at(x - arm.side * 0.08, 0.03, 0.07);
    worker.watch(bolt);
    yield* worker.reach(arm, bolt, 2.75, 0.06);
    for (let turn = 0; turn < 3; turn++) {
      yield* crew.ramp(0.42, (t) => {
        hand.shake = 0.5 * Math.sin(t * Math.PI);
        a.copy(bolt).setY(bolt.y - 0.012 * Math.sin(t * Math.PI));
        arm.track(hand.inside(a, b), 2.75);
      });
      yield* crew.wait(0.22);
    }
    // Leans on the wall: it holds.
    yield* worker.reach(arm, this.at(x - arm.side * 0.08, 0.42, 0.01, a), BACK / 2, 0.04); // prettier-ignore
    hand.jolt(0.35);
    yield* crew.wait(0.45);
    arm.fold();
  }

  /** Steps back for a look at a whole letter, pointing at what it sees, and knocks on the wall. */
  private *survey(worker: Worker): Job {
    const { crew } = this;
    const { chance } = crew;
    const { hand } = worker;
    const letter = this.letters.reduce((p, q) => Math.abs(p.home.x - hand.place.x) < Math.abs(q.home.x - hand.place.x) ? p : q); // prettier-ignore
    worker.line = `Looking over the front of the “${letter.placed.char}”.`;
    const { x } = letter.placed.at;
    const arm = chance.pick(hand.arms);
    worker.watch(this.at(hand.place.x, 1, 0, a));
    yield* worker.turn(BACK + chance.between(-0.12, 0.12));
    yield* worker.drive(hand.place.x, LANE + 0.17, undefined, 0.5);
    for (const [k, y] of [
      [0.25, 0.5],
      [0.3, 1.9],
      [0.8, 1.4],
    ] as const) {
      const at = this.at(x + k * letter.width, Math.min(y, letter.tall), 0);
      worker.watch(at);
      // It leans back to look up, and its arm goes along.
      hand.pull = smooth(0.6, 1.9, y) * 0.8;
      const away = hand.inside(at, a);
      arm.move(b.set(arm.side * 0.12 + clamp(away.x * 0.12, -0.08, 0.08), 0.4 + 0.12 * smooth(0.4, 1.9, y), 0.26), 1.5 - 0.5 * smooth(0.4, 1.9, y), 0.02); // prettier-ignore
      yield* crew.wait(chance.between(0.6, 1));
    }
    hand.pull = 0;
    const wall = this.at(hand.place.x - arm.side * 0.09, 0.44, 0.012);
    worker.watch(wall);
    yield* worker.drive(hand.place.x, LANE - 0.06, BACK, 0.6);
    for (let k = 0; k < 2; k++) {
      yield* worker.reach(arm, wall, BACK / 2, 0.03);
      hand.jolt(0.16);
      arm.move(hand.inside(add(wall, 0, 0, 0.09)), BACK / 2, 0);
      yield* crew.wait(0.24);
    }
    arm.fold();
  }

  /** The free place at the end of the line, and later the full stop that stands there. */
  private *tendStop(worker: Worker): Job {
    const { crew, site } = this;
    const { hand } = worker;
    const { stop } = site;
    const { complete } = this;
    worker.line = complete ? 'Cleaning the full stop.' : 'Getting the spot for the full stop ready.'; // prettier-ignore
    worker.watch(new Vector3(stop.x, complete ? 0.25 : 0.03, stop.z));
    const x = stop.x + 0.74;
    if (hand.place.z > stop.z + 0.3) yield* worker.drive(x, 0.46, undefined, 1.4); // prettier-ignore
    yield* worker.drive(x, stop.z + 0.1, -BACK / 2);
    for (const arm of hand.arms) {
      const at = complete ? new Vector3(stop.x + 0.275, 0.24, stop.z - arm.side * -0.1) : new Vector3(stop.x + 0.27, 0.12, stop.z + arm.side * 0.24); // prettier-ignore
      worker.watch(at);
      yield* worker.reach(arm, at, complete ? BACK / 2 : 2.5);
      yield* crew.wait(0.35);
      arm.fold();
      yield* crew.wait(0.2);
    }
  }

  /** The lines between the crew and a letter. */
  draw(extras: Extras, coat: number): void {
    for (const { worker, arm, letter, hold, out } of this.ropes) {
      if (out <= 0) continue;
      arm.wrist.localToWorld(a.set(0, 0.06, 0));
      letter.hold(hold, b);
      b.x += arm.side * (worker.hand.scale * -0.03);
      // Taut, and never through the letter's foot.
      m.lerpVectors(a, b, 0.5);
      m.y += 0.03;
      extras.line({
        from: a,
        to: b,
        by: m,
        // Never thinner than a phone can show.
        radius: Math.max(0.0105, 0.8 / this.site.layout.unit) * this.quay.grow,
        coat,
        out,
        end: 0.02 * this.quay.grow,
      });
    }
  }
}
