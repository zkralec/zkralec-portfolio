import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTS, CYCLES, PARK, PEEL, STOPS, moment } from './timeline.ts';

const HEIGHT = 99.35;
const steps = 20_000;
const at = (k: number) => moment(k / steps, HEIGHT);

test('the plate never jumps, whichever way the page scrolls', () => {
  let last = at(0);
  for (let k = 1; k <= steps; k++) {
    const now = at(k);
    assert.ok(
      Math.abs(now.plate - last.plate) < 0.2,
      `plate jumps at ${k / steps}`,
    );
    last = now;
  }
});

test('the print only ever grows on the way down, and is whole at the end of printing', () => {
  let grown = 0;
  for (let k = 0; k <= steps; k++) {
    const now = at(k);
    assert.ok(now.grown >= grown - 1e-9);
    grown = now.grown;
  }
  assert.equal(at(0).grown, 0);
  assert.equal(moment(ACTS.print, HEIGHT).grown, HEIGHT);
});

test('the light is on only while the plate holds still on a layer', () => {
  for (let k = 0; k < steps; k++) {
    const [now, next] = [at(k), at(k + 1)];
    if (now.flash > 0.05 && next.flash > 0.05)
      assert.ok(Math.abs(next.plate - now.plate) < 1e-9);
    // The newest layer is on the vat's floor while it cures.
    if (now.flash > 0.05) assert.ok(now.plate - now.grown >= -1e-9);
  }
});

test('the plate starts and ends parked, and peels by the same lift every dip', () => {
  assert.equal(at(0).plate, PARK);
  assert.equal(at(steps).plate, PARK);
  const step = HEIGHT / CYCLES;
  const dip = (ACTS.print - ACTS.approach) / CYCLES;
  for (let c = 1; c < CYCLES; c++) {
    const top = moment(ACTS.approach + c * dip, HEIGHT);
    assert.ok(Math.abs(top.plate - (c * step + PEEL)) < 1e-6);
  }
});

test('the same scroll position always gives the same moment', () => {
  for (const p of [0.1, 0.33, 0.5, 0.7, 0.9])
    assert.deepEqual(moment(p, HEIGHT), moment(p, HEIGHT));
});

test('supports break only after the plate has risen, the lily turns only after they are gone', () => {
  for (let k = 0; k <= steps; k++) {
    const now = at(k);
    if (now.breakaway > 0) assert.equal(now.plate, PARK);
    if (now.turn > 0) assert.equal(now.breakaway, 1);
    if (now.cure > 0) assert.equal(now.turn, 1);
  }
});

test('the stops for stepping run from the empty machine to the finished lily', () => {
  assert.equal(STOPS[0], 0);
  assert.equal(STOPS.at(-1), 1);
  for (let k = 1; k < STOPS.length; k++) assert.ok(STOPS[k]! > STOPS[k - 1]!);
  // Each stop inside the print shows a layer curing.
  for (const p of STOPS.slice(1, 9)) assert.ok(moment(p, HEIGHT).flash > 0.9);
});
