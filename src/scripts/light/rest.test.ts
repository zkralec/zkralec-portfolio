import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearOf, type Box } from './rest.ts';

const screen: Box = { left: 0, right: 390, top: 0, bottom: 844 };
const line = (top: number, left = 20, right = 370): Box => ({
  left,
  right,
  top,
  bottom: top + 24,
});

test('a place that is already clear stays where it is', () => {
  const goal = { x: 200, y: 400 };
  assert.deepEqual(clearOf([line(100)], goal, screen, 8), goal);
});

test('the light moves off a line, no further than it has to', () => {
  const place = clearOf([line(100)], { x: 200, y: 110 }, screen, 8);
  assert.ok(place.y < 92 || place.y > 132, `y ${place.y}`);
  assert.ok(Math.hypot(place.x - 200, place.y - 110) < 30);
});

test('it leaves a whole paragraph, whose lines are too close to rest between', () => {
  const lines = [100, 130, 160, 190, 220].map((top) => line(top));
  const place = clearOf(lines, { x: 60, y: 170 }, screen, 8);
  for (const box of lines)
    assert.ok(
      place.x < box.left - 8 ||
        place.x > box.right + 8 ||
        place.y < box.top - 8 ||
        place.y > box.bottom + 8,
    );
});

test('it stays on screen even when the nearest way out is off it', () => {
  const place = clearOf([line(4)], { x: 200, y: 6 }, screen, 8);
  assert.ok(place.y >= 0 && place.y <= 844 && place.x >= 0 && place.x <= 390);
});
