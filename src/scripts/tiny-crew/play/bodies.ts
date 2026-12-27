/**
 * Weight. Stiff bodies that fall, land on their corners, rub, and lean on each other: just enough physics
 * for a dozen letters on a quay. Contacts are solved with impulses, four small steps to a frame.
 */
import { Quaternion, Vector3 } from 'three';

/** Slow enough that the letters seem several storeys tall. */
export const GRAVITY = 6.2;
const RUB = 0.62;
const STEP = 1 / 240;
const TURNS = 10;
const MOST = 160;

const [t0, t1, t2] = [new Vector3(), new Vector3(), new Vector3()];
const spin = new Quaternion();

export class Body {
  readonly at = new Vector3();
  readonly turn = new Quaternion();
  readonly v = new Vector3();
  readonly w = new Vector3();
  /** Part of the set until something moves it. */
  fixed = true;
  /** Carried by the crew: it moves, but nothing moves it. */
  held = false;
  /** How long it has hardly moved. */
  still = 0;
  /** A rope to a point of the body, with only so much strength. */
  tow: { from: Vector3; to: Vector3; strength: number } | null = null;
  readonly corners: Vector3[];
  /** 1 / inertia, in the world. */
  readonly ease = new Float64Array(9);
  readonly soft: number;

  constructor(
    /** Corners from the centre of mass, the box around them, the mass, and the inertia about each axis. */
    readonly outline: Vector3[],
    readonly low: Vector3,
    readonly high: Vector3,
    readonly mass: number,
    readonly inertia: Vector3,
  ) {
    this.corners = outline.map((p) => p.clone());
    this.soft = 1 / mass;
  }

  get free(): boolean {
    return !this.fixed && !this.held;
  }
  get asleep(): boolean {
    return this.still > 0.4;
  }

  wake(): void {
    this.fixed = false;
    this.still = 0;
  }

  /** Works out where its corners are and how it resists turning, for the way it lies now. */
  settle(): void {
    const { turn, at, outline, corners, ease, inertia, mass } = this;
    outline.forEach((p, k) => corners[k]!.copy(p).applyQuaternion(turn).add(at)); // prettier-ignore
    const axes = [t0.set(1, 0, 0), t1.set(0, 1, 0), t2.set(0, 0, 1)];
    const by = [inertia.x, inertia.y, inertia.z];
    ease.fill(0);
    axes.forEach((axis, k) => {
      axis.applyQuaternion(turn);
      const n = [axis.x, axis.y, axis.z];
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 3; j++)
          ease[i * 3 + j]! += (n[i]! * n[j]!) / (by[k]! * mass);
    });
  }

  /** A blow at a point of the world. */
  hit(at: Vector3, impulse: Vector3): void {
    this.v.addScaledVector(impulse, this.soft);
    this.twist(t0.subVectors(at, this.at).cross(impulse));
  }

  twist(by: Vector3): void {
    const { ease: e, w } = this;
    w.x += e[0]! * by.x + e[1]! * by.y + e[2]! * by.z;
    w.y += e[3]! * by.x + e[4]! * by.y + e[5]! * by.z;
    w.z += e[6]! * by.x + e[7]! * by.y + e[8]! * by.z;
  }

  /** The speed of a point that moves with it. */
  speedAt(at: Vector3, out: Vector3): Vector3 {
    return out.subVectors(at, this.at).cross(this.w).negate().add(this.v);
  }
}

interface Contact {
  a: Body;
  b: Body | null;
  at: Vector3;
  n: Vector3;
  deep: number;
  bounce: number;
  /** Pushes so far: along the normal and along the two directions it rubs in. */
  push: number;
  rub: [number, number];
  t: [Vector3, Vector3];
  mass: [number, number, number];
  slip: number;
}

export interface Ground {
  /** Ends here, towards the reader: nothing may fall over the edge. */
  guard: number;
  /** And here, away from them, at a wall. */
  behind: number;
}

export class World {
  bodies: Body[] = [];
  /** Something landed: how fast, and where. */
  onThud: (body: Body, at: Vector3, speed: number) => void = () => undefined;
  private contacts: Contact[] = Array.from({ length: MOST }, () => ({
    a: null as unknown as Body,
    b: null,
    at: new Vector3(),
    n: new Vector3(),
    deep: 0,
    bounce: 0,
    push: 0,
    rub: [0, 0],
    t: [new Vector3(), new Vector3()],
    mass: [0, 0, 0],
    slip: 0,
  }));
  private count = 0;
  private left = 0;

  constructor(private ground: Ground) {}

  tick(dt: number): void {
    this.left = Math.min(this.left + dt, 0.05);
    while (this.left >= STEP) {
      this.left -= STEP;
      if (this.bodies.some((body) => body.free && !body.asleep)) this.step();
    }
  }

  private step(): void {
    const { bodies } = this;
    for (const body of bodies) {
      if (!body.free) continue;
      if (body.asleep && !body.tow) continue;
      body.v.y -= GRAVITY * STEP;
      if (body.tow) this.tow(body, body.tow);
      const loss = Math.exp(-STEP * 0.35);
      body.w.multiplyScalar(loss);
      body.v.multiplyScalar(Math.exp(-STEP * 0.08));
    }
    this.count = 0;
    for (const body of bodies) if (body.free && !(body.asleep && !body.tow)) this.land(body); // prettier-ignore
    for (let i = 0; i < bodies.length; i++)
      for (let j = i + 1; j < bodies.length; j++) {
        const [a, b] = [bodies[i]!, bodies[j]!];
        if (!a.free && !b.free) continue;
        this.touch(a, b);
        this.touch(b, a);
      }
    this.solve();
    for (const body of bodies) {
      if (!body.free) continue;
      if (body.asleep && !body.tow) continue;
      body.at.addScaledVector(body.v, STEP);
      const { w, turn } = body;
      const rate = w.length();
      if (rate > 1e-7) turn.premultiply(spin.setFromAxisAngle(t0.copy(w).multiplyScalar(1 / rate), rate * STEP)).normalize(); // prettier-ignore
      body.settle();
      const quiet = body.v.lengthSq() + w.lengthSq() < 0.0045 && !body.tow;
      body.still = quiet ? body.still + STEP : 0;
      if (body.asleep) {
        body.v.set(0, 0, 0);
        w.set(0, 0, 0);
      }
    }
  }

  private tow(
    body: Body,
    { from, to, strength }: NonNullable<Body['tow']>,
  ): void {
    const at = t1.copy(from).applyQuaternion(body.turn).add(body.at);
    const speed = body.speedAt(at, t2);
    const pull = new Vector3().subVectors(to, at).multiplyScalar(26).addScaledVector(speed, -5.5); // prettier-ignore
    const most = strength * GRAVITY;
    if (pull.length() > most) pull.setLength(most);
    body.hit(at, pull.multiplyScalar(body.mass * STEP));
    body.w.multiplyScalar(Math.exp(-STEP * 2.2));
  }

  private meet(
    a: Body,
    b: Body | null,
    at: Vector3,
    n: Vector3,
    deep: number,
    slip = RUB,
  ): void {
    if (this.count >= MOST) return;
    const c = this.contacts[this.count++]!;
    c.a = a;
    c.b = b;
    c.at.copy(at);
    c.n.copy(n);
    c.deep = deep;
    c.push = 0;
    c.rub[0] = c.rub[1] = 0;
    c.slip = slip;
    const speed = this.gap(c, n);
    c.bounce = speed < -0.7 ? -speed * 0.09 : 0;
    if (speed < -0.55 && !b) this.onThud(a, at, -speed);
    // A hard enough knock loosens a letter that was standing firm.
    if (b?.fixed && speed < -0.75) b.wake();
    if (a.fixed && speed < -0.75) a.wake();
    c.t[0].set(Math.abs(n.x) > 0.7 ? 0 : 1, 0, Math.abs(n.x) > 0.7 ? 1 : 0);
    c.t[0].addScaledVector(n, -c.t[0].dot(n)).normalize();
    c.t[1].crossVectors(n, c.t[0]);
    c.mass = [this.weight(c, n), this.weight(c, c.t[0]), this.weight(c, c.t[1])]; // prettier-ignore
  }

  /** How fast the two sides move apart along a direction. */
  private gap({ a, b, at }: Contact, n: Vector3): number {
    const one = a.free ? a.speedAt(at, t0).dot(n) : 0;
    return one - (b?.free ? b.speedAt(at, t0).dot(n) : 0);
  }

  private weight({ a, b, at }: Contact, n: Vector3): number {
    let sum = 0;
    for (const body of [a, b]) {
      if (!body?.free) continue;
      const r = t0.subVectors(at, body.at).cross(n);
      const e = body.ease;
      sum += body.soft + r.x * (e[0]! * r.x + e[1]! * r.y + e[2]! * r.z) + r.y * (e[3]! * r.x + e[4]! * r.y + e[5]! * r.z) + r.z * (e[6]! * r.x + e[7]! * r.y + e[8]! * r.z); // prettier-ignore
    }
    return sum > 0 ? 1 / sum : 0;
  }

  private land(body: Body): void {
    const up = new Vector3(0, 1, 0);
    const away = new Vector3(0, 0, -1);
    const out = new Vector3(0, 0, 1);
    const { guard, behind } = this.ground;
    for (const p of body.corners) {
      if (p.y < 0.003) this.meet(body, null, p, up, -p.y);
      if (p.z > guard) this.meet(body, null, p, away, (p.z - guard) * 0.4, 0);
      if (p.z < behind) this.meet(body, null, p, out, behind - p.z, 0.4);
    }
  }

  /** Corners of `a` inside the box of `b`. */
  private touch(a: Body, b: Body): void {
    if (a.at.distanceToSquared(b.at) > 16) return;
    const back = spin.copy(b.turn).invert();
    const p = new Vector3();
    const n = new Vector3();
    for (const corner of a.corners) {
      p.subVectors(corner, b.at).applyQuaternion(back);
      const { low, high } = b;
      const gaps = [p.x - low.x, high.x - p.x, p.y - low.y, high.y - p.y, p.z - low.z, high.z - p.z]; // prettier-ignore
      const least = Math.min(...gaps);
      if (least <= 0) continue;
      const side = gaps.indexOf(least);
      n.set(0, 0, 0).setComponent(side >> 1, side % 2 ? 1 : -1).applyQuaternion(b.turn); // prettier-ignore
      this.meet(a, b, corner, n, least, 0.4);
    }
  }

  private solve(): void {
    const { contacts, count } = this;
    for (let turn = 0; turn < TURNS; turn++)
      for (let k = 0; k < count; k++) {
        const c = contacts[k]!;
        const bias = Math.min(Math.max(c.deep - 0.004, 0) * 26, 1.2);
        const wish = -(this.gap(c, c.n) - Math.max(bias, c.bounce)) * c.mass[0];
        const push = Math.max(c.push + wish, 0);
        this.apply(c, c.n, push - c.push);
        c.push = push;
        const most = push * c.slip;
        for (const i of [0, 1] as const) {
          const was = c.rub[i];
          const next = Math.min(Math.max(was - this.gap(c, c.t[i]) * c.mass[i + 1]!, -most), most); // prettier-ignore
          this.apply(c, c.t[i], next - was);
          c.rub[i] = next;
        }
      }
  }

  private apply({ a, b, at }: Contact, n: Vector3, amount: number): void {
    if (amount === 0) return;
    if (a.free) a.hit(at, t1.copy(n).multiplyScalar(amount));
    if (b?.free) b.hit(at, t1.copy(n).multiplyScalar(-amount));
  }
}
