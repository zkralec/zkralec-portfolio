/**
 * The crane: it turns, leans its boom and slides the inner section out until the tip is over the hook's
 * goal, never faster than a machine of its size could. What hangs from it is a weight on a rope, so it
 * starts late, swings a little and has to settle.
 */
import { Object3D, Quaternion, Vector3 } from 'three';
import type { Extras } from './extras';
import { clamp, Spring, wrap } from './math';
import type { Gauge } from './paint';

const UP = new Vector3(0, 1, 0);
const [a, b, c, d] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()]; // prettier-ignore
const q = new Quaternion();
const p = new Quaternion();

export class Crane {
  readonly root: Object3D;
  /** Hangs from the hook: the spreader, and what it holds. */
  readonly load = new Object3D();
  /** Where the spreader should be, in the world, and the way it should face. */
  readonly goal = new Vector3();
  facing = 0;
  /** How high the boom's tip stays over the spreader. */
  rise = 0.9;
  /** 0 to 1: how firmly somebody steadies the load, and the exact spot it is led to. */
  guided = 0;
  /** 1 when the load stands on something and the ropes are slack. */
  slack = 0;
  readonly gauge: Gauge = { glow: 1, left: 0, right: 0, marked: 0 };
  readonly tip = new Vector3();
  private turn = new Spring();
  private lean = new Spring(0.5);
  private out = new Spring(1.6);
  private rope = 0.6;
  private readonly at = new Vector3();
  private readonly v = new Vector3();
  private twist = new Spring();
  private tension = new Spring(0);

  constructor(
    private named: Record<string, Object3D>,
    spreader: Object3D,
    private hook: Object3D,
    readonly nodes: Object3D[],
    readonly scale: number,
    /** The size of what hangs from it. */
    readonly size: number,
  ) {
    this.root = named['crane']!;
    this.load.add(spreader);
    spreader.scale.setScalar(size);
    hook.scale.setScalar(size);
    for (const node of nodes) node.userData['gauge'] = this.gauge;
  }

  /** Puts everything where it wants to be, at once. */
  settle(): void {
    this.reach(0, true);
    this.at.copy(this.goal);
    this.v.set(0, 0, 0);
    this.twist.set(this.facing);
    this.rope = this.tip.y - this.goal.y;
    this.hang(0);
  }

  tick(dt: number): void {
    this.reach(dt);
    this.swing(dt);
    this.hang(dt);
  }

  /** How far the spreader is from where it should be. */
  get off(): number {
    return this.at.distanceTo(this.goal);
  }
  get calm(): boolean {
    return this.off < 0.03 && this.v.length() < 0.05;
  }
  get speed(): number {
    return this.v.length();
  }

  private reach(dt: number, now = false): void {
    const { root, named, goal } = this;
    const [turret, boom, stem] = [named['turret']!, named['boom']!, named['stem']!]; // prettier-ignore
    root.updateWorldMatrix(true, false);
    const local = root.worldToLocal(a.copy(goal)).sub(turret.position);
    const { short, long } = boom.userData as { short: number; long: number };
    const flat = Math.hypot(local.x, local.z);
    const up = local.y + this.rise / this.scale - boom.position.y;
    const length = clamp(Math.hypot(flat, up), short, long);
    const angle = Math.asin(clamp(flat / length, 0.05, 0.985));
    const heading = Math.atan2(local.x, local.z);
    if (now) {
      this.turn.set(heading);
      this.lean.set(angle);
      this.out.set(length);
    } else {
      // The slow, heavy axis is the turn; the boom is quicker, the inner section quickest.
      this.turn.x = heading + wrap(this.turn.x - heading);
      this.turn.step(heading, 0.62, 0.95, dt);
      this.lean.step(angle, 0.8, 1, dt);
      this.out.step(length, 0.95, 1, dt);
    }
    turret.rotation.y = this.turn.x;
    boom.rotation.x = this.lean.x;
    stem.position.y = clamp(this.out.x, short, long) - short;
    turret.updateWorldMatrix(false, true);
    named['tip']!.getWorldPosition(this.tip);
  }

  private swing(dt: number): void {
    const { at, v, tip, goal } = this;
    // The winch pays out rope until the load is as high as it should be.
    const rope = Math.max(tip.y - goal.y, 0.15);
    this.rope += clamp(rope - this.rope, -dt * 1.5, dt * 1.5);
    if (this.slack > 0.5) {
      v.set(0, 0, 0);
      at.copy(goal);
      return;
    }
    const steps = Math.max(1, Math.ceil(dt / 0.006));
    const h = dt / steps;
    for (let k = 0; k < steps; k++) {
      v.y -= 6 * h;
      // Air, and an operator who knows how to stop a swing; then the hands that lead it in.
      const loss = Math.exp(-h * (0.9 + 5 * this.guided));
      v.x *= loss;
      v.z *= loss;
      v.x += (goal.x - at.x) * h * (1.5 + 26 * this.guided);
      v.z += (goal.z - at.z) * h * (1.5 + 26 * this.guided);
      at.addScaledVector(v, h);
      const line = b.subVectors(at, tip);
      const length = line.length();
      if (length > this.rope || line.y > 0) {
        line.multiplyScalar(1 / length);
        at.copy(tip).addScaledVector(line, this.rope);
        const along = v.dot(line);
        if (along > 0) v.addScaledVector(line, -along);
      }
    }
  }

  private hang(dt: number): void {
    const { load, hook, at, tip, size } = this;
    const line = c.subVectors(tip, at);
    const taut = 1 - this.slack;
    this.tension.step(taut, 3, 0.6, dt);
    q.setFromUnitVectors(UP, line.normalize());
    p.identity().slerp(q, 0.75 * taut);
    this.twist.x = this.facing + wrap(this.twist.x - this.facing);
    this.twist.step(this.facing, 0.45, 0.8, dt);
    load.position.copy(at);
    load.quaternion.copy(p).multiply(q.setFromAxisAngle(UP, this.twist.x));
    // The block rides above the spreader; with slack ropes it sinks a little and leans.
    hook.position.copy(at).addScaledVector(line, (0.24 - 0.035 * this.slack) * size); // prettier-ignore
    hook.quaternion.copy(load.quaternion);
  }

  /** Its ropes and the ram that carries the boom. `coat` names what they are made of. */
  draw(extras: Extras, coat: Record<string, number>): void {
    const { named, hook, load, tip, size, scale } = this;
    const [tyre, graphite, chrome] = [coat['tyre']!, coat['graphite']!, coat['chrome']!]; // prettier-ignore
    const winch = named['winch']!.getWorldPosition(new Vector3());
    const right = a
      .set(1, 0, 0)
      .transformDirection(named['turret']!.matrixWorld);
    const eye = hook.localToWorld(new Vector3(0, -0.068, 0));
    for (const side of [-1, 1]) {
      const x = side * 0.017 * size;
      const top = tip.clone().addScaledVector(right, x);
      extras.line({
        from: top,
        to: hook.position.clone().addScaledVector(right, x),
        radius: 0.0042 * size,
        coat: tyre,
        sag: this.slack * 0.02,
      });
      extras.line({ from: winch.clone().addScaledVector(right, x), to: top, radius: 0.003 * size, coat: tyre }); // prettier-ignore
      for (const end of [-1, 1])
        extras.line({
          from: eye,
          to: load.localToWorld(d.set(side * 0.11, 0.015, end * 0.08).multiplyScalar(size)).clone(), // prettier-ignore
          radius: 0.003 * size,
          coat: tyre,
          sag: this.slack * 0.02,
        });
    }
    const low = named['ramA']!.getWorldPosition(new Vector3());
    const high = named['ramB']!.getWorldPosition(new Vector3());
    extras.line({ from: low, to: low.clone().lerp(high, 0.62), radius: 0.021 * scale, coat: graphite }); // prettier-ignore
    extras.line({ from: low, to: high, radius: 0.012 * scale, coat: chrome });
  }
}
