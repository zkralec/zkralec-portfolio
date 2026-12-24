import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FLIGHT,
  poseOf,
  REST,
  versions,
  type VersionName,
} from './hero-depth.ts';

const names = Object.keys(versions) as VersionName[];
const still = {
  progress: 0,
  lean: [0, 0] as [number, number],
  clock: 0,
  alive: 0,
};
const steps = Array.from({ length: 101 }, (_, i) => i / 100);

test('every version starts as the poster', () => {
  for (const name of names) assert.deepEqual(poseOf(name, still), REST, name);
});

test('scrolling only ever goes further, and back the same way', () => {
  const far = (name: VersionName, progress: number) => {
    const { fly, pitch, unroll } = poseOf(name, { ...still, progress });
    return fly + pitch + unroll;
  };
  for (const name of names) {
    for (const [i, progress] of steps.entries())
      if (i)
        assert.ok(
          far(name, progress) >= far(name, steps[i - 1]),
          `${name} at ${progress}`,
        );
    assert.ok(far(name, 1) > 0.4, name);
    // Overscroll at either end changes nothing.
    assert.equal(far(name, -0.2), far(name, 0));
    assert.equal(far(name, 1.3), far(name, 1));
  }
});

test('the flight stops short of the innermost ring', () => {
  assert.ok(FLIGHT < 1);
  assert.equal(poseOf('fly', { ...still, progress: 1 }).fly, FLIGHT);
});

test('only Tilt answers to the pointer, and only by a little', () => {
  for (const name of names) {
    const pose = poseOf(name, { ...still, lean: [1, -1] });
    if (name === 'tilt') {
      assert.ok(pose.yaw > 0 && pose.yaw < 0.2);
      assert.ok(pose.pitch < 0 && pose.pitch > -0.2);
    } else assert.deepEqual(pose, REST, name);
  }
});
