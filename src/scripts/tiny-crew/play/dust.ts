/** Dust that something heavy throws up when it lands. */
import { Vector3 } from 'three';
import type { Extras } from './extras';
import { smooth, type Chance } from './math';

interface Puff {
  at: Vector3;
  v: Vector3;
  age: number;
  life: number;
  size: number;
}

export class Dust {
  private puffs: Puff[] = [];

  constructor(private chance: Chance) {}

  /** Along a line on the ground, away from it on both sides. */
  burst(from: Vector3, to: Vector3, strength: number): void {
    const { chance, puffs } = this;
    const count = Math.round(5 + 11 * Math.min(strength, 1.4));
    for (let k = 0; k < count && puffs.length < 60; k++) {
      const at = from.clone().lerp(to, chance.next());
      const side = chance.next() < 0.6 ? 1 : -1;
      at.y += 0.03 + chance.next() * 0.05;
      puffs.push({
        at,
        v: new Vector3(chance.between(-0.5, 0.5), chance.between(0.05, 0.35), side * chance.between(0.15, 0.7)).multiplyScalar(0.5 + 0.6 * strength), // prettier-ignore
        age: 0,
        life: chance.between(0.8, 1.9),
        size: chance.between(0.16, 0.42) * (0.7 + 0.4 * strength),
      });
    }
  }

  clear(): void {
    this.puffs = [];
  }

  tick(dt: number): void {
    for (const puff of this.puffs) {
      puff.age += dt;
      puff.v.multiplyScalar(Math.exp(-dt * 2.4));
      puff.at.addScaledVector(puff.v, dt);
    }
    this.puffs = this.puffs.filter(({ age, life }) => age < life);
  }

  draw(extras: Extras): void {
    for (const { at, age, life, size } of this.puffs) {
      const t = age / life;
      const k = smooth(0, 0.12, t) * (1 - t) ** 1.6 * 0.85;
      const wide = size * (0.7 + 1.5 * t);
      extras.halo(at, wide, wide * 0.72, 0.34 * k, 0.33 * k, 0.36 * k, 0.62 * k); // prettier-ignore
    }
  }
}
