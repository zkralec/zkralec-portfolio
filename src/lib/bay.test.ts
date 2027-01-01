import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bay } from './bay.ts';

test('the shore runs from Cape Charles round to Cape Henry and stays inside its box', () => {
  const [start, end] = bay.mouth;
  assert.match(bay.path, new RegExp(`^M${start.join(' ')}l`));
  const [coast, ...islands] = bay.path.split(/z?M/).slice(1);
  let [x, y] = coast.split('l')[0].split(' ').map(Number);
  let [low, high, top, bottom] = [x, x, y, y];
  const steps = coast.split('l')[1].match(/-?\d+/g)?.map(Number) ?? [];
  for (let i = 0; i < steps.length; i += 2) {
    x += steps[i];
    y += steps[i + 1];
    [low, high] = [Math.min(low, x), Math.max(high, x)];
    [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
  }
  assert.deepEqual([x, y], end);
  assert.ok(low >= 0 && high <= bay.width && top >= 0 && bottom <= bay.height);
  assert.ok(islands.length > 10, `${islands.length} islands`);
});

test('the path is short enough to put in the page', () => {
  assert.ok(bay.path.length < 16_000, `${bay.path.length} characters`);
});
