/// <reference lib="webworker" />
/**
 * Cotton paper: soft lumps and thousands of short fibers, 512 px square and seamless. Red and green hold
 * the slope, blue the height and alpha slow changes in tone. Drawn once, away from the page's thread.
 */
const SIZE = 512;

let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const wrap = (value: number) => ((value % SIZE) + SIZE) % SIZE;

function lumps(out: Float32Array, cell: number, amount: number) {
  const cells = SIZE / cell;
  const grid = Float32Array.from(
    { length: cells * cells },
    () => random() - 0.5,
  );
  const ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < SIZE; y++) {
    const row = Math.floor(y / cell);
    const below = ((row + 1) % cells) * cells;
    const fy = ease(y / cell - row);
    for (let x = 0; x < SIZE; x++) {
      const column = Math.floor(x / cell);
      const next = (column + 1) % cells;
      const fx = ease(x / cell - column);
      const top =
        grid[row * cells + column] * (1 - fx) + grid[row * cells + next] * fx;
      const bottom = grid[below + column] * (1 - fx) + grid[below + next] * fx;
      out[y * SIZE + x] += amount * (top * (1 - fy) + bottom * fy);
    }
  }
}

function fibers(out: Float32Array, count: number) {
  for (let i = 0; i < count; i++) {
    let [x, y, angle] = [random() * SIZE, random() * SIZE, random() * 6.283];
    const length = 8 + random() * 26;
    const weight = (random() - 0.35) * 0.35;
    const bend = (random() - 0.5) * 0.09;
    for (let k = 0; k < length; k++) {
      out[Math.floor(wrap(y)) * SIZE + Math.floor(wrap(x))] +=
        weight * Math.sin((k / length) * Math.PI);
      x += Math.cos(angle);
      y += Math.sin(angle);
      angle += bend;
    }
  }
}

const height = new Float32Array(SIZE * SIZE);
const tone = new Float32Array(SIZE * SIZE);
for (const [cell, amount] of [
  [2, 0.35],
  [4, 0.6],
  [8, 0.5],
])
  lumps(height, cell, amount);
for (const [cell, amount] of [
  [32, 0.6],
  [64, 0.6],
  [128, 0.5],
])
  lumps(tone, cell, amount);
fibers(height, 5200);

const pixels = new Uint8ClampedArray(SIZE * SIZE * 4);
const at = (x: number, y: number) => height[wrap(y) * SIZE + wrap(x)];
for (let y = 0; y < SIZE; y++)
  for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x;
    pixels[i * 4] = 128 + (at(x - 1, y) - at(x + 1, y)) * 90;
    pixels[i * 4 + 1] = 128 + (at(x, y - 1) - at(x, y + 1)) * 90;
    pixels[i * 4 + 2] = 128 + height[i] * 90;
    pixels[i * 4 + 3] = 128 + tone[i] * 150;
  }
postMessage(pixels, [pixels.buffer]);
