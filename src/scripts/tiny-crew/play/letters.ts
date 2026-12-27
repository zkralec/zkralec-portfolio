/**
 * The headline as buildings that can be knocked over. A letter that stands is part of the picture. Pushed,
 * it falls with its own weight and its lights fail; the crew stands it up again and floor by floor they
 * come back on.
 */
import { DataTexture, Mesh, Object3D, Quaternion, Vector3 } from 'three';
import type { Placed, Site } from '../site';
import { Body, World } from './bodies';
import { clamp, mix, smooth, toward } from './math';
import type { Pack } from './pack';
import { merge, shares, type Gauge, type Joints, type Light } from './paint';
import type { View } from './view';

/** How deep the buildings are, in ems. */
export const DEEP = 0.23;
const straight = new Quaternion();
const [s0, s1, s2] = [new Vector3(), new Vector3(), new Vector3()];
const spare = new Quaternion();

export class Letter {
  readonly node = new Object3D();
  readonly body: Body;
  /** Where its centre of mass is when it stands in its place. */
  readonly home = new Vector3();
  /** 1 with all lights on. */
  power = 1;
  wanted = 1;
  /** How far it is from its picture, 0 to 1. */
  moved = 0;
  /** Its width, height of its strokes and the corners a line can hold on to, from its centre of mass. */
  readonly width: number;
  readonly tall: number;
  readonly holds: [Vector3, Vector3];
  readonly gauge: Gauge;
  /** The box around all of it, from its centre of mass: what the visitor can take hold of. */
  readonly low = new Vector3(Infinity, Infinity, Infinity);
  readonly high = new Vector3(-Infinity, -Infinity, -Infinity);
  /** Somebody of the crew is looking after it, or the visitor has it. */
  minded = false;
  grabbed = false;
  /** Seconds until its lights come back by themselves. */
  private dark = 0;
  private middle: Vector3;

  constructor(
    readonly placed: Placed,
    extras: Record<string, number | number[]>,
    /** What its row's coordinates mean in the scene: the letter lives in them, and so does its weight. */
    readonly row: Object3D,
    /** On a quay where nobody could stand it up again: it cannot fall. */
    readonly far: boolean,
  ) {
    const { em, at } = placed;
    const flat = extras['corners'] as number[];
    const [mx, my] = extras['middle'] as [number, number];
    const [sx, sy] = extras['square'] as [number, number];
    const area = extras['area'] as number;
    this.width = (extras['advance'] as number) * em;
    this.middle = new Vector3(mx, my, -DEEP / 2).multiplyScalar(em);
    this.home.copy(at).add(this.middle);
    const outline: Vector3[] = [];
    const points: [number, number][] = [];
    for (let k = 0; k < flat.length; k += 2) points.push([flat[k]!, flat[k + 1]!]); // prettier-ignore
    const tall = Math.max(...points.map(([, y]) => y));
    this.tall = tall * em;
    for (const [x, y] of points)
      for (const z of [0, -DEEP]) {
        s0.set(x, y, z).multiplyScalar(em).sub(this.middle);
        this.low.min(s0);
        this.high.max(s0);
      }
    // What hangs below the line is in its slot; there the letter stands on the slot's rims.
    const standing = points.filter(([, y]) => y > -0.03);
    if (standing.length < points.length) standing.push([0.04, 0], [0.34, 0]);
    // Halfway along its long edges too, or two letters could lie crosswise through each other.
    const between = standing.flatMap(([x, y], k): [number, number][] => {
      const [x1, y1] = standing[(k + 1) % standing.length]!;
      return Math.hypot(x1 - x, y1 - y) > 0.16 ? [[(x + x1) / 2, (y + y1) / 2]] : []; // prettier-ignore
    });
    for (const [x, y] of [...standing, ...between])
      for (const z of [0, -DEEP / 2, -DEEP])
        outline.push(new Vector3(x, y, z).multiplyScalar(em).sub(this.middle));
    const low = new Vector3(Infinity, Infinity, Infinity);
    const high = low.clone().negate();
    outline.forEach((p) => {
      low.min(p);
      high.max(p);
    });
    // The boxes that other letters bump into are a little smaller than the letters.
    const spare = new Vector3(0.05, 0.02, 0.03);
    this.body = new Body(
      outline,
      low.clone().add(spare),
      high.clone().sub(spare),
      area * em * em * 0.4,
      new Vector3(sy + DEEP ** 2 / 12, sx + DEEP ** 2 / 12, sx + sy).multiplyScalar(em * em), // prettier-ignore
    );
    // Lines go to the two upper corners, or as near to them as there is something to hold.
    const corner = (way: number) => points.reduce((p, q) => way * 1.3 * p[0] + 0.8 * p[1] > way * 1.3 * q[0] + 0.8 * q[1] ? p : q); // prettier-ignore
    this.holds = [corner(-1), corner(1)].map(([x, y], k) => new Vector3(x + (k ? -0.025 : 0.025), y - 0.025, 0).multiplyScalar(em).sub(this.middle)) as [Vector3, Vector3]; // prettier-ignore
    this.node.scale.setScalar(em);
    // The shader finds a letter's rooms by where it stood in the picture.
    this.gauge = { glow: 1, left: 0, right: placed.foot.x, marked: placed.foot.y }; // prettier-ignore
    this.node.userData['gauge'] = this.gauge;
    this.reset();
  }

  reset(): void {
    this.seat();
    this.power = this.wanted = 1;
    this.minded = this.grabbed = false;
  }

  /** Back in its place, and part of the picture again. */
  seat(): void {
    const { body } = this;
    body.at.copy(this.home);
    body.turn.identity();
    body.v.set(0, 0, 0);
    body.w.set(0, 0, 0);
    body.fixed = true;
    body.held = false;
    body.tow = null;
    body.still = 0;
    body.settle();
    this.moved = 0;
    this.follow();
  }

  /** The crew has it: from here on it goes where they move it. */
  readonly from = { at: new Vector3(), turn: new Quaternion(), angle: 0 };
  take(): void {
    const { body, from } = this;
    body.wake();
    body.held = true;
    body.v.set(0, 0, 0);
    body.w.set(0, 0, 0);
    from.at.copy(body.at);
    from.turn.copy(body.turn);
    from.angle = this.tilt;
  }

  /** From where they took it (0) to where it belongs (1), always on the ground; `rock` leans it back. */
  lift(t: number, rock = 0): void {
    const { body, from, home } = this;
    body.turn.copy(from.turn).slerp(straight, t);
    if (rock) body.turn.premultiply(spare.setFromAxisAngle(s0.set(1, 0, 0), -rock)); // prettier-ignore
    // It turns about its heel, which slides into place meanwhile.
    const heel = s0.set(0, -this.middle.y, -(DEEP / 2) * this.placed.em);
    s1.copy(heel).applyQuaternion(from.turn).add(from.at);
    s1.lerp(s2.addVectors(home, heel), smooth(0.2, 1, t));
    body.at.copy(s1).sub(heel.applyQuaternion(body.turn));
    body.at.y = -this.drop(body.turn);
    body.settle();
  }

  /** The angle it leans at, and how far it is from its place. */
  get tilt(): number {
    return this.body.turn.angleTo(straight);
  }
  get astray(): number {
    return this.body.at.distanceTo(this.home);
  }
  /** Lies or leans somewhere and has come to rest. */
  get down(): boolean {
    const { body } = this;
    return body.free && body.asleep && (this.tilt > 0.03 || this.astray > 0.05); // prettier-ignore
  }
  get standing(): boolean {
    return this.body.fixed;
  }

  /** A push at a point of its row, into the picture: enough to topple it, turned by where it lands. */
  shove(at: Vector3, strength = 1): void {
    const { body } = this;
    body.held = false;
    body.wake();
    if (this.tilt > 0.5) {
      // It already lies there: it jumps a little.
      body.v.add(s0.set((body.at.x - at.x) * 0.5, 1.1 * strength, -0.5));
      body.w.add(s0.set(-0.5, 0.3, 0.4).multiplyScalar(strength));
      return;
    }
    const off = clamp((at.x - body.at.x) / this.width, -0.5, 0.5);
    const high = clamp((at.y - body.at.y) / this.tall, -0.5, 0.5);
    // Tips over its back edge: every point moves as if it were hinged there.
    const spin = s0.set(-(1.02 + 0.3 * high) * strength, -off * 0.55, off * 0.3); // prettier-ignore
    const arm = s1.set(0, body.at.y, (DEEP / 2) * this.placed.em);
    body.w.copy(spin);
    body.v.crossVectors(spin, arm);
  }

  /** For a letter that cannot fall: its lights go out for a moment. */
  blink(): void {
    this.wanted = 0;
    this.dark = 1.1;
  }

  follow(): void {
    const { node, body } = this;
    node.quaternion.copy(body.turn);
    node.position.copy(this.middle).negate().applyQuaternion(body.turn).add(body.at); // prettier-ignore
  }

  tick(dt: number): void {
    const { body, gauge } = this;
    if (body.free && body.asleep && this.tilt < 0.03 && this.astray < 0.05) {
      // It rocked and stayed: back in its place, to the hair.
      body.turn.slerp(straight, 1 - Math.exp(-dt * 9));
      body.at.lerp(this.home, 1 - Math.exp(-dt * 9));
      body.settle();
      if (this.tilt < 0.0008 && this.astray < 0.0012) this.seat();
    }
    if (this.dark > 0 && (this.dark -= dt) <= 0) this.wanted = 1;
    // The mains do not survive a fall.
    if (!body.fixed && this.tilt > 0.24) this.wanted = 0;
    this.follow();
    this.moved = clamp(this.tilt * 14 + this.astray * 9);
    this.power = toward(this.power, this.wanted, dt * (this.wanted > this.power ? 0.62 : 1.9)); // prettier-ignore
    gauge.glow = this.power;
    gauge.left = this.moved;
  }

  /** Where a line holds on to it, in the scene. */
  hold(which: 0 | 1, out: Vector3): Vector3 {
    out.copy(this.holds[which]).applyQuaternion(this.body.turn).add(this.body.at); // prettier-ignore
    return this.row.localToWorld(out);
  }

  /** The lowest its foot reaches when it is turned this way, measured from its centre. */
  drop(turn: Quaternion): number {
    let low = 0;
    for (const p of this.body.outline) low = Math.min(low, s2.copy(p).applyQuaternion(turn).y); // prettier-ignore
    return low;
  }
}

export class Letters {
  readonly list: Letter[];
  /** Each line's own coordinates, and its share of gravity. */
  readonly rows: { node: Object3D; world: World; letters: Letter[] }[];
  private share: DataTexture;
  private seen = '';

  constructor(
    private site: Site,
    view: View,
    light: Light,
    joints: Joints,
    pack: Pack,
  ) {
    const models = site.letters.map(({ char }) => pack.model(char)[0]!);
    this.rows = site.quays.map(({ origin, grow, behind }) => {
      const node = new Object3D();
      node.position.copy(origin);
      node.scale.setScalar(grow);
      node.updateMatrixWorld();
      view.world.add(node);
      return { node, world: new World({ guard: 0.24, behind }), letters: [] };
    });
    this.list = site.letters.map((placed, k) => {
      const row = this.rows[placed.line]!;
      const letter = new Letter(placed, models[k]!.extras, row.node, !site.quays[placed.line]!.open); // prettier-ignore
      row.node.add(letter.node);
      row.letters.push(letter);
      row.world.bodies.push(letter.body);
      return letter;
    });
    const first = joints.follow(this.list.map(({ node }) => node));
    const geometry = merge(models);
    const mesh = new Mesh(geometry, light.letters(first));
    mesh.frustumCulled = false;
    mesh.renderOrder = 1.5;
    view.scene.add(mesh);
    const dark = new Mesh(geometry, light.caster('letters', first));
    dark.frustumCulled = false;
    view.casters.add(dark);
    this.share = shares();
    light.uniforms.uShare.value = this.share;
    this.light = light;
    this.words = this.group();
    this.tick(0);
  }

  private light: Light;
  /** Letters that form a word: each word is one rectangle of light. */
  private words: Letter[][];

  private group(): Letter[][] {
    const words: Letter[][] = [];
    let last: Letter | undefined;
    for (const letter of this.list) {
      const { placed } = letter;
      const gap = last ? placed.at.x - last.placed.at.x - last.width : 0;
      if (!last || last.placed.line !== placed.line || gap > 0.1 * placed.em) words.push([]); // prettier-ignore
      words.at(-1)!.push(letter);
      last = letter;
    }
    return words;
  }

  reset(): void {
    this.list.forEach((letter) => letter.reset());
  }

  get quiet(): boolean {
    return this.list.every(({ body, power, wanted }) => (body.fixed || body.asleep) && power === wanted); // prettier-ignore
  }

  tick(dt: number): void {
    for (const { world } of this.rows) world.tick(dt);
    for (const letter of this.list) letter.tick(dt);
    const { uWords, uRows } = this.light.uniforms;
    this.words.forEach((word, k) => {
      const { foot, size, em } = word[0]!.placed;
      const end = word.at(-1)!;
      const right = end.placed.foot.x + (end.width * size) / em;
      const lit = word.reduce((sum, { power, moved, width }) => sum + power * (1 - moved) * width, 0) / word.reduce((sum, { width }) => sum + width, 0); // prettier-ignore
      uWords.value[k]!.set(foot.x, right, foot.y, foot.y + 0.61 * size);
      uRows.value[k]!.set(foot.z - 0.03, lit);
    });
    this.shade();
  }

  /** Where letters are missing or dark, the set shows its picture without them. */
  private shade(): void {
    const state = this.list.map(({ moved, power }) => Math.round(moved * 60) * 100 + Math.round(power * 60)).join(); // prettier-ignore
    if (state === this.seen) return;
    this.seen = state;
    const { plate, baselines } = this.site.layout;
    const { data, width } = this.share.image as { data: Uint8Array; width: number }; // prettier-ignore
    data.fill(255);
    for (const letter of this.list) {
      const gone = 1 - (1 - smooth(0, 0.6, letter.moved)) * letter.power;
      if (gone < 0.004) continue;
      const { placed } = letter;
      const row = baselines.length > 1 && placed.line === 0 ? 0 : 1;
      const [from, to] = this.reach(letter);
      for (let k = 0; k < width; k++) {
        const x = plate.x + ((k + 0.5) / width) * plate.width;
        const inside = smooth(from - 9, from + 3, x) * (1 - smooth(to - 3, to + 9, x)); // prettier-ignore
        const at = row * width + k;
        data[at] = Math.min(data[at]!, Math.round(255 * mix(1, 1 - gone, inside))); // prettier-ignore
      }
    }
    this.share.needsUpdate = true;
  }

  /** From where to where on the page a letter is seen in its place, with the flank that shows. */
  private reach({ placed, width }: Letter): [number, number] {
    const { lens } = this.site;
    const { foot, size, em } = placed;
    const back = foot.z - DEEP * size;
    const right = foot.x + (width * size) / em;
    const xs = [foot.x, right].flatMap((x) => [foot.z, back].map((z) => lens.page(s0.set(x, foot.y, z))[0])); // prettier-ignore
    return [Math.min(...xs), Math.max(...xs)];
  }
}
