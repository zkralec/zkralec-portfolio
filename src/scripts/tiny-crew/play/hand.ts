/**
 * A deckhand: tracks, two arms with suction cups, and a work lamp on a mast. Nothing here is a recorded
 * movement. Scripts say where to go, what to touch and what to look at; tracks, joints and lamp get there
 * with the weight and the limits they have, so a new order can come at any moment.
 */
import { Object3D, Quaternion, Vector3 } from 'three';
import { clamp, mix, smooth, Spring, Spring3, toward, wrap } from './math';
import type { Gauge } from './paint';

const UP = new Vector3(0, 1, 0);
const RIGHT = new Vector3(1, 0, 0);
const AHEAD = new Vector3(0, 0, 1);
const [scratch, other] = [new Vector3(), new Vector3()];
const turnBy = new Quaternion();

/** From the wrist to the rim of its cup, in the robot's own units. */
const CUP = 0.062;

export class Arm {
  /** Where the cup is and where it should be, in the robot's space; its angle from straight up. */
  readonly cup: Spring3;
  readonly goal: Vector3;
  pitch: Spring;
  aim: number;
  /** How briskly it moves: swings a second. */
  speed = 1.5;
  readonly rest: Vector3;
  /** Folded, with nothing to do. */
  idle = true;
  private from = new Vector3();
  private lift = 0;
  private way = 1;
  private at = new Vector3();

  constructor(
    readonly side: -1 | 1,
    private turret: Object3D,
    private upper: Object3D,
    private fore: Object3D,
    readonly wrist: Object3D,
  ) {
    this.rest = new Vector3(side * 0.13, 0.27, 0.2);
    this.cup = new Spring3(this.rest.clone());
    this.goal = this.rest.clone();
    this.pitch = new Spring(2.3);
    this.aim = 2.3;
  }

  /** Moves to a point in an arc that clears what is in between. */
  move(to: Vector3, pitch = this.aim, lift = 0.05): void {
    this.idle = false;
    if (this.way >= 1 && this.goal.distanceToSquared(to) < 1e-8) {
      this.aim = pitch;
      return;
    }
    this.from.copy(this.cup.x);
    this.lift = lift;
    this.way = 0;
    this.goal.copy(to);
    this.aim = pitch;
  }

  /** Follows a point that moves by itself. */
  track(to: Vector3, pitch = this.aim): void {
    this.idle = false;
    this.goal.copy(to);
    this.aim = pitch;
  }

  fold(): void {
    this.move(this.rest, 2.3, 0.02);
    this.idle = true;
  }

  /** Nobody holds an arm quite still: it shifts to another way of resting. */
  shift(x: number, y: number, z: number): void {
    this.move(scratch.copy(this.rest).add(other.set(x * this.side, y, z)), 2.3 - z * 3, 0.01); // prettier-ignore
    this.idle = true;
  }

  /** Within a hair of where it should be. */
  get there(): boolean {
    return this.way >= 1 && this.cup.x.distanceToSquared(this.goal) < 0.0002;
  }

  tick(dt: number): void {
    const { at, goal, from } = this;
    this.way = Math.min(1, this.way + dt * this.speed * 1.15);
    const t = smooth(0, 1, this.way);
    at.lerpVectors(from, goal, this.way < 1 ? t : 1);
    at.y += Math.sin(t * Math.PI) * this.lift * (this.way < 1 ? 1 : 0);
    this.cup.step(at, this.speed * 2.1, 0.82, dt);
    this.pitch.step(this.aim, this.speed * 1.7, 0.85, dt);
    this.bend();
  }

  /** Bends the arm so that its cup is where the spring has it. */
  private bend(): void {
    const { turret, upper, fore, wrist, cup } = this;
    const pitch = this.pitch.x;
    const x = cup.x.x - turret.position.x;
    const z0 = cup.x.z - turret.position.z;
    const flat = Math.max(Math.hypot(x, z0), 0.04);
    turret.rotation.y = Math.atan2(x, Math.max(z0, -0.02));
    const z = flat - upper.position.z - CUP * Math.sin(pitch);
    const y = cup.x.y - turret.position.y - upper.position.y - CUP * Math.cos(pitch); // prettier-ignore
    const a = upper.userData['length'] as number;
    const b = fore.userData['length'] as number;
    const d = clamp(Math.hypot(z, y), 0.09, (a + b) * 0.998);
    const along = Math.atan2(z, y);
    const shoulder = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1)); // prettier-ignore
    const elbow = Math.PI - Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1)); // prettier-ignore
    upper.rotation.x = along - shoulder;
    fore.rotation.x = elbow;
    wrist.rotation.x = pitch - (along - shoulder) - elbow;
  }
}

export class Hand {
  readonly root: Object3D;
  readonly nodes: Object3D[];
  readonly left: Arm;
  readonly right: Arm;
  /** On its ground: place, heading (0 faces the reader, half a turn the headline), and speeds. */
  readonly place = new Vector3();
  heading = 0;
  speed = 0;
  spin = 0;
  /** How hard it can pull away and brake. */
  grunt = 1.7;
  /** What the tracks are asked for. */
  drive = 0;
  steer = 0;
  /** What the lamp looks at, in the world, and how bright it is. */
  readonly look = new Vector3();
  lamp = new Spring(1);
  shine = 1;
  /** Swings a second for the lamp: quick when something happens. */
  alert = 1.5;
  readonly gauge: Gauge = { glow: 1, left: 0, right: 0, marked: 0 };
  readonly eye = new Vector3();
  readonly beam = new Vector3(0, 0, 1);
  private pan: Object3D;
  private tilt: Object3D;
  private panned = new Spring();
  private tilted = new Spring(0.35);
  private nod = new Spring();
  private lean = new Spring();
  /** Pushes on the body from outside, such as a line that pulls. */
  pull = 0;
  shake = 0;

  constructor(
    named: Record<string, Object3D>,
    order: string[],
    readonly scale: number,
  ) {
    const node = (name: string) => named[name]!;
    this.root = node('hand');
    this.root.scale.setScalar(scale);
    this.nodes = order.map(node);
    const arm = (side: -1 | 1, name: string) => new Arm(side, node(`turret${name}`), node(`upper${name}`), node(`fore${name}`), node(`wrist${name}`)); // prettier-ignore
    // The model was built facing the other way in Blender: its left is the reader's right.
    this.left = arm(-1, 'L');
    this.right = arm(1, 'R');
    this.pan = node('pan');
    this.tilt = node('tilt');
    for (const joint of this.nodes) joint.userData['gauge'] = this.gauge;
  }

  get arms(): [Arm, Arm] {
    return [this.left, this.right];
  }

  /** A point of the world, in the robot's own space. */
  inside(at: Vector3, out = new Vector3()): Vector3 {
    return this.root.worldToLocal(out.copy(at));
  }

  put(x: number, z: number, heading: number): void {
    this.place.set(x, this.place.y, z);
    this.heading = heading;
    this.speed = this.spin = this.drive = this.steer = 0;
    this.pose();
  }

  tick(dt: number): void {
    // Tracks: they gather speed and lose it, and the body leans into both.
    const was = this.speed;
    this.speed = toward(this.speed, this.drive, dt * this.grunt);
    this.spin = toward(this.spin, this.steer, dt * 9);
    this.heading = wrap(this.heading + this.spin * dt);
    this.place.x += Math.sin(this.heading) * this.speed * dt;
    this.place.z += Math.cos(this.heading) * this.speed * dt;
    const size = this.scale * 0.029;
    const wide = 0.165 * this.scale;
    this.gauge.left = (((this.gauge.left + ((this.speed - this.spin * wide) * dt) / size) % 1) + 1) % 1; // prettier-ignore
    this.gauge.right = (((this.gauge.right + ((this.speed + this.spin * wide) * dt) / size) % 1) + 1) % 1; // prettier-ignore
    const push = dt > 0 ? (this.speed - was) / dt : 0;
    this.nod.step(clamp(-push * 0.035, -0.05, 0.05) - this.pull * 0.07, 2.6, 0.32, dt); // prettier-ignore
    this.lean.step(clamp(this.spin * this.speed * 0.03, -0.03, 0.03), 2.4, 0.4, dt); // prettier-ignore
    this.shake = Math.max(0, this.shake - dt * 2.2);
    for (const arm of this.arms) arm.tick(dt);
    this.pose();
    this.watch(dt);
    this.lamp.step(this.shine, 3, 1, dt);
    this.gauge.glow = this.lamp.x;
  }

  /** Knocks the body, as a thud nearby does. */
  jolt(strength: number): void {
    this.nod.v += strength * 0.6;
    this.lean.v += strength * 0.35 * (this.place.x % 1 > 0.5 ? 1 : -1);
  }

  private pose(): void {
    const { root, place, heading } = this;
    const tremble = this.shake * 0.012 * Math.sin(this.shake * 60);
    root.position.copy(place);
    root.quaternion
      .setFromAxisAngle(UP, heading)
      .multiply(turnBy.setFromAxisAngle(RIGHT, this.nod.x + tremble))
      .multiply(turnBy.setFromAxisAngle(AHEAD, this.lean.x));
  }

  /** Turns the lamp towards what it looks at. */
  private watch(dt: number): void {
    const { root, pan, tilt } = this;
    root.updateWorldMatrix(true, false);
    const at = this.inside(this.look, scratch).sub(pan.position);
    at.y -= tilt.position.y;
    const flat = Math.hypot(at.x, at.z);
    // Never the long way round, and never quite through its own mast.
    const goal = clamp(Math.atan2(at.x, at.z), -2.7, 2.7);
    this.panned.step(goal, this.alert, 0.72, dt);
    this.tilted.step(clamp(Math.atan2(-at.y, flat), -1.1, 1.15), this.alert * 1.1, 0.75, dt); // prettier-ignore
    pan.rotation.y = this.panned.x;
    tilt.rotation.x = this.tilted.x;
    const [c, s] = [Math.cos(this.tilted.x), Math.sin(this.tilted.x)];
    this.beam
      .set(Math.sin(this.panned.x) * c, -s, Math.cos(this.panned.x) * c)
      .transformDirection(root.matrixWorld);
    this.eye.copy(pan.position).setY(pan.position.y + tilt.position.y);
    root.localToWorld(this.eye).addScaledVector(this.beam, 0.02 * this.scale);
  }

  /** Where the hose from the body to a forearm starts, bends and ends. */
  hose(side: 'L' | 'R', from: Vector3, by: Vector3, to: Vector3): void {
    const x = side === 'L' ? -1 : 1;
    const { root } = this;
    root.localToWorld(from.set(x * 0.06, 0.19, -0.05));
    const inlet = this.nodes.find(({ name }) => name === `inlet${side}`)!;
    inlet.getWorldPosition(to);
    by.lerpVectors(from, to, mix(0.35, 0.5, 0.5));
    root.localToWorld(other.set(x * 0.07, 0.42, -0.12));
    by.lerp(other, 0.55);
  }
}
