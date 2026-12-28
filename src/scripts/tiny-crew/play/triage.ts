/**
 * The shed on the quay. One of the crew takes a ticket past three doors; at each of them somebody else checks
 * it against one team's rule. A bay whose rule matches lights up, and the ticket stops before it. Its door
 * stays shut: the crew recommends, a person assigns. Two bays lit means that they stop and ask.
 */
import { Vector2, Vector3, type DataTexture, type Object3D } from 'three';
import type { Name } from '../layouts';
import { PORTAL, SHED, TRACK } from '../site';
import { TEAMS } from '../tickets';
import type { Assets } from './assets';
import { DUTY, IDLE, Worker, type Job } from './crew';
import type { Arm } from './hand';
import { Machines } from './machines';
import { clamp, mix, smooth, Spring, toward } from './math';
import { shares, type Gauge } from './paint';
import { own, Place, type Found } from './place';

const AHEAD = Math.PI / 2;
/** The wagon stops a little to the right of a door's middle, with whoever pushes it this far behind. */
const STOP = 0.16;
const BEHIND = 0.95;
/** The bar it is pushed by, as its crew sees it: beside its middle, up, and away. */
const BAR = new Vector3(0.09, 0.236, 0.262);
/** Where the others wait beside their doors, and where they stand to read a ticket. */
const POST = { x: 0.58, z: 0.6, heading: -0.45 };
const READ = 0.83;
/** Half the way between two of them who read the same ticket. */
const PAIR = 0.41;
/** The lid of the crate, and the lines on it, in its own units. */
const LID = 0.219;

export type Phase =
  /** The next ticket isn't here yet. */
  | 'fetching'
  | 'checking'
  /** All three rules have been checked: one team, or a question. */
  | 'settled';

const [a, b] = [new Vector3(), new Vector3()];
const p = new Vector2();

export class Triage extends Place {
  phase: Phase = 'fetching';
  /** What each team's rule says about this ticket; null while nobody has looked. */
  readonly said: (boolean | null)[] = [null, null, null];
  /** Something above changed. */
  onChange: () => void = () => undefined;
  private wagon: Object3D;
  private crate: Object3D;
  private driver: Worker;
  private checkers: Worker[];
  /** The bays' light: how much there is, and how much there should be. */
  private lit = [0, 0, 0];
  private wanted = [0, 0, 0];
  private share: DataTexture;
  private seen = '';
  private round?: Job;
  private matches: number[] = [];
  /** Nobody starts before there is somebody to see it. */
  private open = false;
  private sway = new Spring();
  private rattle = new Spring();
  private was = 0;
  private held = false;

  constructor(
    canvas: HTMLCanvasElement,
    name: Name,
    assets: Assets,
    keep = false,
  ) {
    super(canvas, name, assets, keep);
    const { site, light, view, crew } = this;
    const { hands: size } = site.layout;
    const cart = new Machines(view, light, this.joints, assets.own);
    const [wagon, crate] = cart.assemble(['wagon', 'crate'], true);
    this.wagon = wagon!.named['wagon']!;
    this.crate = crate!.named['crate']!;
    own(this.wagon);
    own(this.crate);
    this.wagon.scale.setScalar(size);
    this.crate.position.y = 0.1;
    this.wagon.add(this.crate);
    view.world.add(this.wagon);

    const { hands, show } = this.machines.hands([size, size, size, size], 4);
    show(hands.length);
    const [driver, ...checkers] = hands.map((hand) => new Worker(crew, hand));
    this.driver = driver!;
    this.checkers = checkers;
    for (const { hand } of this.people) view.world.add(hand.root);

    this.share = shares();
    const { uniforms } = light;
    uniforms.uShare.value = this.share;
    uniforms.uGlow.value.w = 0;
    const { flood, bays } = site;
    if (flood) {
      uniforms.uFloodAt.value.copy(flood.at);
      uniforms.uFloodTo.value.subVectors(flood.to, flood.at).normalize();
      uniforms.uFlood.value = flood.power;
    }
    bays.forEach(({ from, to }, k) => {
      uniforms.uWords.value[k]!.set(from + 0.05, to - 0.05, SHED.sill, SHED.head); // prettier-ignore
      uniforms.uRows.value[k]!.set(-0.05, 0);
    });
    this.begin();
  }

  get people(): Worker[] {
    return [this.driver, ...this.checkers];
  }

  /** Where the wagon is out of sight: in the building, or beyond the picture's edge. */
  private get home(): number {
    const { house, lens } = this.site;
    return house === undefined ? lens.point(-40, 0, TRACK).x - 0.3 : house - 1;
  }
  private stop(bay: number): number {
    return this.site.bays[bay]!.middle + STOP;
  }

  /** Between a bay and the one on its left. */
  private between(bay: number): number {
    return this.site.bays[bay]!.from + STOP;
  }

  // Time

  begin(): void {
    const { crew, driver, checkers, site } = this;
    crew.drop(this.round);
    crew.hurry = 1;
    this.lit.fill(0);
    this.wanted.fill(0);
    this.sway.set(0);
    this.rattle.set(0);
    this.held = true;
    for (const worker of this.people) {
      worker.stop();
      worker.fold();
    }
    driver.hand.put(this.home - BEHIND, TRACK, AHEAD);
    checkers.forEach(({ hand }, k) => {
      hand.put(site.bays[k]!.middle + POST.x, POST.z, POST.heading + [0.1, -0.35, 0.3][k]!); // prettier-ignore
    });
    this.was = this.wagonAt;
    this.clear();
    this.phase = 'fetching';
    this.round = undefined;
    if (this.open && this.matches.length) this.start(this.fresh());
    this.tick(0);
  }

  /** There is somebody to see it. */
  welcome(): void {
    if (this.open) return;
    this.open = true;
    if (this.matches.length) this.start(this.fresh());
  }

  /** Another ticket, whatever they are doing: it is taken away, and the new one comes. */
  serve(matches: number[]): void {
    this.matches = matches;
    if (this.open) this.start(this.fresh());
  }

  /** The same ticket with something added: the two teams it was between check it again. */
  amend(matches: number[], asked: number[]): void {
    this.matches = matches;
    this.start(this.anew(asked));
  }

  /** Straight to the answer to another ticket. */
  show(matches: number[]): void {
    this.matches = matches;
    this.round = undefined;
    this.begin();
    this.skip();
  }

  skip(): void {
    this.open = true;
    if (!this.round) this.start(this.fresh());
    for (let k = 0; k < 3000 && this.phase !== 'settled'; k++) this.tick(1 / 30); // prettier-ignore
    for (let k = 0; k < 60; k++) this.tick(1 / 30);
  }

  private start(round: Job): void {
    const { crew } = this;
    crew.drop(this.round);
    for (const worker of this.people) {
      worker.stop();
      if (worker !== this.driver) worker.fold();
    }
    this.round = crew.run(round);
  }

  private clear(): void {
    this.said.fill(null);
    this.wanted.fill(0);
    this.onChange();
  }

  private enter(phase: Phase): void {
    this.phase = phase;
    this.onChange();
  }

  private get wagonAt(): number {
    return this.driver.hand.place.x + BEHIND;
  }

  override tick(dt: number): void {
    super.tick(dt);
    this.follow();
  }

  protected act(): void {
    const { crew, driver, checkers, lit, wanted } = this;
    for (let k = 0; k < 3; k++) lit[k] = toward(lit[k]!, wanted[k]!, crew.dt * (wanted[k]! > lit[k]! ? 0.95 : 1.7)); // prettier-ignore
    checkers.forEach((worker, k) => {
      if (worker.free) worker.do(this.tend(worker, k), IDLE);
    });
    if (driver.free && !this.round) driver.do(this.rest(), IDLE);
  }

  /** The wagon goes where whoever holds it goes, and what is on it feels every start and every joint. */
  private follow(): void {
    const { crew, wagon, crate, driver, sway } = this;
    const x = this.wagonAt;
    const speed = driver.hand.speed;
    if (this.held) {
      const { bays } = this.site;
      for (const { middle } of bays)
        for (const gap of [middle - 0.47, middle + 0.47])
          for (const wheel of [-0.224, 0.224])
            if ((this.was + wheel - gap) * (x + wheel - gap) < 0) {
              this.rattle.v += 0.05 * Math.min(Math.abs(speed), 1.6);
              sway.v += 0.1 * Math.sign(speed);
            }
      wagon.position.set(x, 0.006, TRACK);
    }
    const push = crew.dt > 0 ? clamp((speed - this.last) / crew.dt, -4, 4) : 0;
    this.last = speed;
    this.was = x;
    sway.step(push * 0.009, 3.4, 0.22, crew.dt);
    this.rattle.step(0, 6, 0.3, crew.dt);
    wagon.position.y = 0.006 + Math.abs(this.rattle.x);
    crate.rotation.z = sway.x;
    crate.position.y = 0.1 + Math.abs(sway.x) * 0.12;
  }
  private last = 0;

  // Scripts

  /** Brings the ticket that is due, past all doors. */
  private *fresh(): Job {
    const { crew, driver } = this;
    const { matches } = this;
    this.clear();
    this.enter('fetching');
    if (this.wagonAt > this.home + 0.1) {
      driver.do(this.grip(), DUTY, 'Taking this one back.');
      yield* crew.until(() => driver.free);
      driver.busy = DUTY;
      yield* this.roll(this.home, 3.8);
    }
    driver.do(this.grip(), DUTY, 'Fetching the next ticket.');
    yield* crew.wait(0.3);
    this.enter('checking');
    for (const k of [0, 1, 2]) {
      driver.line = `Taking it to ${TEAMS[k]!.name}.`;
      const checker = this.checkers[k]!;
      const x = this.stop(k);
      checker.do(this.check(checker, k, matches.includes(k), x), DUTY);
      driver.watch((out) => this.lid(out, 0, 0));
      yield* this.roll(x);
      driver.line = `Holding it still for ${TEAMS[k]!.name}.`;
      driver.watch((out) => out.copy(checker.hand.eye));
      yield* crew.until(() => this.said[k] !== null);
      yield* crew.wait(0.12);
    }
    yield* this.settle();
  }

  /** One team, or two of them and a question, unless that has been answered already. */
  private *settle(answered = false): Job {
    const { crew, driver, checkers, matches } = this;
    const [first, second] = matches as [number, number?];
    const between = second !== undefined;
    const x = between ? this.between(second) : this.stop(first);
    driver.line = between ? 'Two rules match. Taking it between them.' : `Taking it back to ${TEAMS[first]!.name}.`; // prettier-ignore
    driver.watch((out) => this.lid(out, 0, 0));
    if (Math.abs(this.wagonAt - x) > 0.05) yield* this.roll(x);
    matches.forEach((k, i) => {
      const worker = checkers[k]!;
      const line = between ? `It matches the rule for ${TEAMS[k]!.name}, too.` : `It matches our rule. A person decides.`; // prettier-ignore
      const at = x + (between ? (i ? PAIR : -PAIR) : 0.04);
      worker.do(this.claim(worker, at, between ? (i ? -1 : 1) : 1), DUTY, line);
    });
    this.letGo();
    driver.line = !between ? 'Waiting here. The door stays shut.' : answered ? 'Still two matches. A person decides.' : 'Stopped. We need your answer.'; // prettier-ignore
    driver.follow = (out) => out.copy(this.visitor);
    yield* crew.wait(0.3);
    this.enter('settled');
    crew.hurry = 1;
    // Everybody looks up from what they do.
    if (between) for (const worker of this.people) worker.notice(2.6, 0);
    driver.do(this.rest(), IDLE);
    for (;;) yield;
  }

  /** Both read the ticket again, where it stands. */
  private *anew(asked: number[]): Job {
    const { crew, checkers, matches, driver } = this;
    for (const k of asked) this.said[k] = null;
    this.enter('checking');
    driver.do(this.grip(), DUTY, 'Something was added to it.');
    const middle = this.between(asked[1]!);
    if (Math.abs(this.wagonAt - middle) > 0.05) yield* this.roll(middle);
    asked.forEach((k, i) => {
      const worker = checkers[k]!;
      const at = middle + (i ? PAIR : -PAIR);
      worker.do(this.recheck(worker, k, matches.includes(k), at, i * 0.5), DUTY, 'Reading what you added.'); // prettier-ignore
    });
    yield* crew.until(() => asked.every((k) => this.said[k] !== null));
    yield* crew.wait(0.3);
    yield* this.settle(true);
  }

  /** Pushes or pulls the wagon to a place: slow to start, slow to stop. */
  private *roll(to: number, most = 2.7): Job {
    const { hand } = this.driver;
    hand.grunt = 3;
    yield* this.crew.until(() => this.held, 1);
    for (;;) {
      const far = to - this.wagonAt;
      if (Math.abs(far) < 0.015 && Math.abs(hand.speed) < 0.06) break;
      const brake = Math.sqrt(2 * hand.grunt * Math.abs(far)) * 0.88;
      hand.drive = Math.sign(far) * Math.min(most, brake);
      hand.pull = -0.35 * clamp(hand.drive - hand.speed, -1, 1);
      yield;
    }
    hand.drive = hand.pull = 0;
  }

  /** Both hands on the bar. */
  private *grip(): Job {
    const { hand } = this.driver;
    if (!this.held) {
      this.driver.watch((out) => this.wagon.localToWorld(out.set(-0.2, 0.2, 0))); // prettier-ignore
      yield* this.driver.turn(AHEAD);
      hand.put(hand.place.x, TRACK, AHEAD);
    }
    for (const arm of hand.arms) arm.move(a.set(arm.side * BAR.x, BAR.y, BAR.z), 1.95, 0.03); // prettier-ignore
    yield* this.crew.until(() => hand.arms.every((arm) => arm.there), 0.7);
    this.held = true;
    hand.jolt(0.2);
  }

  private letGo(): void {
    this.held = false;
    this.driver.fold();
  }

  /** A place on the crate's lid: left and right, away from the reader and towards them. */
  private lid(out: Vector3, x: number, z: number): Vector3 {
    return this.crate.localToWorld(out.set(x, LID, z));
  }

  /** Rolls up to the ticket, runs a lamp over it, taps it, and says yes or no. */
  private *check(worker: Worker, k: number, match: boolean, x: number): Job {
    const { crew, site } = this;
    const { name } = TEAMS[k]!;
    worker.line = `Next one is mine. I check it for ${name}.`;
    worker.watch((out) => this.lid(out, 0, 0));
    yield* worker.drive(x + 0.04, READ, 0, 1.6);
    yield* crew.until(() => Math.abs(this.wagonAt - x) < 0.4);
    yield* this.read(worker, name);
    this.answer(worker, k, match);
    yield* this.sign(worker, match);
    if (match) {
      // A look at the windows that came on.
      worker.watch(a.set(site.bays[k]!.middle, 1.9, 0));
      yield* crew.wait(0.35);
    }
    yield* this.back(worker, k);
  }

  private *recheck(
    worker: Worker,
    k: number,
    match: boolean,
    x: number,
    after: number,
  ): Job {
    const { crew } = this;
    yield* crew.wait(after);
    worker.fold();
    worker.watch((out) => this.lid(out, 0, 0));
    yield* worker.drive(x, READ, 0, 1.4);
    yield* this.read(worker, TEAMS[k]!.name);
    this.answer(worker, k, match);
    yield* this.sign(worker, match);
    if (!match) yield* this.back(worker, k);
  }

  private answer(worker: Worker, k: number, match: boolean): void {
    this.said[k] = match;
    this.wanted[k] = match ? 1 : 0;
    worker.line = match ? 'This one matches our rule.' : `No match for ${TEAMS[k]!.name}.`; // prettier-ignore
    this.onChange();
  }

  /** Line by line, with a cup on the crate. */
  private *read(worker: Worker, name: string): Job {
    const { crew } = this;
    worker.line = `Checking it against the rule for ${name}.`;
    const arm = crew.chance.pick(worker.hand.arms);
    let t = 0;
    worker.follow = (out) => {
      const line = Math.min(Math.floor(t * 3), 2);
      this.lid(out, mix(0.09, -0.09, clamp(t * 3 - line)), 0.05 - line * 0.045);
    };
    const each = crew.ramp(0.95, (at) => (t = at));
    yield* crew.all(each, this.tap(worker, arm));
  }

  private *tap(worker: Worker, arm: Arm): Job {
    const { crew } = this;
    yield* crew.wait(0.25);
    this.lid(b, arm.side * -0.1, -0.06);
    yield* worker.reach(arm, b, 2.7, 0.07);
    worker.hand.jolt(0.12);
    arm.fold();
  }

  /** Nods, or shakes its lamp. */
  private *sign(worker: Worker, yes: boolean): Job {
    const { crew, visitor } = this;
    const from = worker.hand.eye;
    let k = 0;
    // Towards the reader, so that they can see it.
    const front = visitor.clone().sub(from).setY(0).normalize();
    worker.follow = (out) => {
      out.copy(from).addScaledVector(front, 1);
      if (yes) out.y += -0.12 + 0.62 * k;
      else out.x += 0.75 * k;
    };
    if (yes) worker.hand.jolt(0.5);
    yield* crew.ramp(yes ? 0.7 : 0.95, (t) => {
      k = Math.sin(t * Math.PI * (yes ? 3 : 4)) * (1 - 0.35 * t);
    });
  }

  private *back(worker: Worker, k: number): Job {
    worker.busy = IDLE;
    const at = this.site.bays[k]!.middle + POST.x;
    worker.watch((out) => out.copy(this.visitor));
    yield* worker.drive(at, POST.z, POST.heading, 1.4);
  }

  /** Stays by the ticket with a cup on it, and looks to the visitor for a decision. */
  private *claim(worker: Worker, x: number, side: 1 | -1): Job {
    const { crew } = this;
    const { chance } = crew;
    const { hand } = worker;
    const arm = side > 0 ? hand.right : hand.left;
    const { line } = worker;
    worker.watch((out) => this.lid(out, 0, 0));
    yield* worker.drive(x, READ, 0, 1.4);
    const at = (out: Vector3) => this.lid(out, clamp((hand.place.x - this.wagon.position.x) / this.wagon.scale.x + arm.side * 0.06, -0.12, 0.12), -0.07); // prettier-ignore
    at(b);
    yield* worker.reach(arm, b, 2.6, 0.06);
    hand.jolt(0.15);
    worker.line = line;
    worker.busy = IDLE; // It may look at the pointer now
    for (;;) {
      worker.watch((out) => out.copy(this.visitor));
      yield* crew.wait(chance.between(2.4, 5));
      // Down at the ticket once more, with a tap on it.
      worker.watch((out) => this.lid(out, chance.between(-0.02, 0.02), 0));
      yield* crew.wait(0.6);
      if (chance.next() < 0.55) {
        at(b);
        b.y += 0.07;
        yield* worker.reach(arm, b, 2.6, 0.01);
        b.y -= 0.07;
        yield* worker.reach(arm, b, 2.6, 0);
        hand.jolt(0.12);
      }
      yield* crew.wait(chance.between(0.4, 1));
    }
  }

  // Small jobs

  /** Whoever pushes the wagon looks after it. */
  private *rest(): Job {
    const { crew, driver, wagon } = this;
    const { chance } = crew;
    const { hand } = driver;
    const waiting = driver.line;
    for (;;) {
      driver.line = waiting;
      driver.watch((out) => out.copy(this.visitor));
      yield* crew.wait(chance.between(2.2, 4.4));
      const arm: Arm = chance.pick(hand.arms);
      if (chance.next() < 0.5) {
        driver.line = 'Checking a wheel.';
        const at = new Vector3(-0.112, 0.03, arm.side * -0.1);
        driver.watch((out) => wagon.localToWorld(out.copy(at)));
        yield* crew.wait(0.45);
        // Not quite down to it: the bar is in the way.
        arm.move(b.set(arm.side * 0.13, 0.12, 0.27), 2.5, 0.02);
        yield* crew.wait(0.6);
        hand.jolt(0.16);
        yield* crew.wait(0.3);
      } else {
        driver.line = 'Making sure it stands still.';
        driver.watch((out) => this.lid(out, -0.1, 0));
        arm.move(b.set(arm.side * BAR.x, BAR.y, BAR.z), 1.95, 0.03);
        yield* crew.wait(0.7);
        hand.jolt(0.25);
        this.sway.v += 0.05;
        yield* crew.wait(0.4);
      }
      arm.fold();
      yield* crew.wait(0.5);
    }
  }

  /** What somebody does beside their door until a ticket comes. */
  private *tend(worker: Worker, k: number): Job {
    const { crew, site } = this;
    const { chance } = crew;
    const { hand } = worker;
    const { middle } = site.bays[k]!;
    const { name } = TEAMS[k]!;
    const post = middle + POST.x;
    for (;;) {
      const near = Math.abs(this.wagonAt - middle) < 1.6;
      const what = chance.next();
      if (what < 0.36) {
        worker.line = `Looking after the door of ${name}.`;
        // The post beside the door gets a wipe.
        const arm = chance.pick(hand.arms);
        const spot = new Vector3(middle + 0.79, chance.between(0.42, 0.72), 0.03); // prettier-ignore
        worker.watch(spot);
        yield* worker.drive(post, POST.z, Math.PI);
        yield* worker.reach(arm, spot, AHEAD, 0.05);
        yield* crew.ramp(chance.between(1.2, 2), (t) => {
          a.copy(spot).setY(spot.y + 0.11 * Math.sin(t * 13));
          arm.track(hand.inside(a, b), AHEAD);
        });
        arm.fold();
        yield* crew.wait(0.4);
        yield* worker.turn(POST.heading);
      } else if (what < 0.6 && !near) {
        worker.line = 'Checking that the turntable is clear.';
        worker.watch(new Vector3(middle + 0.3, 0, TRACK));
        yield* worker.drive(middle + 0.42, 0.72, -0.2, 0.8);
        worker.watch(new Vector3(middle - 0.3, 0, TRACK));
        yield* crew.wait(1.1);
        const arm = chance.pick(hand.arms);
        arm.move(a.set(arm.side * 0.12, 0.05, 0.27), 2.8, 0.05);
        yield* crew.wait(0.75);
        hand.jolt(0.14);
        arm.fold();
        yield* worker.drive(post, POST.z, POST.heading, 0.9);
      } else if (what < 0.8) {
        worker.line = `Ready for the next ticket at ${name}.`;
        worker.watch((out) => this.lid(out, 0, 0));
        yield* worker.turn(chance.between(-0.9, 0.2));
        yield* crew.wait(chance.between(1.4, 2.6));
      } else {
        worker.line = `Ready for the next ticket at ${name}.`;
        worker.watch((out) => out.copy(this.visitor));
        const arm = chance.pick(hand.arms);
        arm.move(a.set(arm.side * 0.15, 0.42, 0.2), 1.2);
        yield* crew.wait(0.8);
        arm.fold();
        yield* crew.wait(chance.between(1, 2.2));
      }
      yield* crew.wait(chance.between(0.4, 1.3));
    }
  }

  // The visitor

  protected thing(x: number, y: number): Found | null {
    const { crate, view, site } = this;
    crate.localToWorld(a.set(0, 0.11, 0));
    if (this.near(x, y, a, 0.36) < 1) return { kind: 'crate' };
    const bay = site.bays.findIndex(({ middle }) => {
      view.page(a.set(middle - 0.75, SHED.door, 0), p);
      const [left, top] = [p.x, p.y];
      view.page(a.set(middle + 0.75, 0, 0), p);
      return x > left && x < p.x && y > top && y < p.y;
    });
    return bay < 0 ? null : { kind: 'door', bay };
  }

  protected override gauge(found: Found): Gauge | undefined {
    return found.kind === 'crate' ? (this.crate.userData['gauge'] as Gauge) : super.gauge(found); // prettier-ignore
  }

  protected tell(found: Found, at: Vector3): string | null {
    if (found.kind === 'crate') {
      this.lid(at, 0, 0).y += 0.12;
      return 'An example ticket.';
    }
    if (found.kind !== 'door') return null;
    at.set(this.site.bays[found.bay]!.middle, SHED.door * 0.62, 0);
    return 'This door stays shut. Only a person assigns a ticket.';
  }

  override get speakers(): Found[] {
    return [...super.speakers, { kind: 'crate' }, { kind: 'door', bay: 1 }];
  }

  // The picture

  protected dress(): void {
    const { site, light, extras, lit } = this;
    const { uRows } = light.uniforms;
    site.bays.forEach(({ middle }, k) => {
      const glow = lit[k]!;
      uRows.value[k]!.y = glow;
      // The line over the door, into the haze.
      const pulse = glow * (0.85 + 0.15 * Math.sin(this.time * 2.2 + k));
      if (glow > 0.5) extras.halo(a.set(middle, SHED.canopy - 0.03, 0.48), 1.15, 0.17, 0.2 * pulse, 0.085 * pulse, 0.012 * pulse); // prettier-ignore
    });
    this.shade();
    // The one place that is lit from inside: whoever comes out of the building.
    const { house } = site;
    if (house !== undefined) extras.halo(a.set(house - 0.25, PORTAL.top * 0.6, TRACK), 0.7, 0.8, 0.05, 0.026, 0.009); // prettier-ignore
  }

  /** Lights a bay room by room, and what it shines on with it. */
  private shade(): void {
    const { lit, share, site } = this;
    const state = lit.map((x) => Math.round(x * 80)).join();
    if (state === this.seen) return;
    this.seen = state;
    const { lens, bays, em, layout } = site;
    const { plate } = layout;
    const { data, width } = share.image as { data: Uint8Array; width: number };
    const px = (x: number, z: number) => lens.page(a.set(x, 0, z))[0];
    const walls = [bays[1]!.from, bays[2]!.from].map((x) => px(x, 0));
    const rooms = bays.map(({ middle }) => px(middle - ROOMS * WIDTH * em * 0.5, 0)); // prettier-ignore
    const room = WIDTH * layout.size;
    for (let k = 0; k < width; k++) {
      const x = plate.x + ((k + 0.5) / width) * plate.width;
      const bay = walls.filter((edge) => x > edge).length;
      const at = clamp(Math.floor((x - rooms[bay]!) / room), 0, ROOMS - 1);
      data[k] = 255 * smooth(0, 0.22, lit[bay]! * 1.2 - ORDER[at]! * 0.16);
      // Below the windows it is one soft light.
      const [one, two] = walls.map((edge) => smooth(-13, 13, x - edge)) as [number, number]; // prettier-ignore
      data[width + k] = 255 * mix(mix(lit[0]!, lit[1]!, one), lit[2]!, two); // prettier-ignore
    }
    share.needsUpdate = true;
  }
}

/** Rooms to a bay, how wide they are in ems, and the order in which somebody turns their lights on. */
const ROOMS = 6;
const WIDTH = 0.1374;
const ORDER = [2, 0, 4, 1, 5, 3];
